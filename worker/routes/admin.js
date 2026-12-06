import { Hono } from "hono";
import { z } from "zod";
import { ObjectId } from "mongodb";
import { withDb } from "../lib/db.js";
import { checkRateLimit, escapeHtml, sanitizeText } from "../lib/security.js";
import { getConfiguredWarehouseAddresses } from "../lib/warehouses.js";
import { sendConsistentNotification } from "../lib/mailer.js";
import { authenticateRequest, requireAdmin } from "../middleware/auth.js";

function computeDefaultRate(channel, weightKg) {
  if (channel === "sea") return 8;
  if (weightKg <= 5) return 18;
  if (weightKg <= 15) return 16;
  return 14;
}

function serializeAdminPackage(doc) {
  return {
    id: String(doc._id),
    trackingNo: doc.trackingNo,
    userId: doc.userId,
    suiteId: doc.suiteId,
    userName: doc.userName,
    userEmail: doc.userEmail,
    carrier: doc.carrier,
    domesticTracking: doc.domesticTracking,
    itemDescription: doc.itemDescription,
    quantity: doc.quantity || 1,
    declaredValueGbp: doc.declaredValueGbp ?? null,
    preferredChannel: doc.preferredChannel || "air",
    notes: doc.notes || "",
    deliveryAddress: doc.deliveryAddress || null,
    weightKg: doc.weightKg ?? null,
    dimensionsCm: doc.dimensionsCm || "",
    warehouseNotes: doc.warehouseNotes || "",
    hubLocation: doc.hubLocation || "",
    status: doc.status,
    lastLocation: doc.lastLocation || "",
    estimatedDelivery: doc.estimatedDelivery || "",
    invoice: doc.invoice || null,
    shippingRates: doc.shippingRates || null,
    timeline: doc.timeline || [],
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

const receiveSchema = z.object({
  weightKg: z.coerce.number().positive("Weight must be greater than 0 kg").max(50000),
  dimensionsCm: z.string().trim().max(60).optional().default(""),
  hubLocation: z.string().trim().max(120).optional().default(""),
  warehouseNotes: z.string().trim().max(400).optional().default(""),
});

const shippingRatesSchema = z.object({
  airRatePerKg: z.coerce.number().positive().max(5000),
  airExtraFee: z.coerce.number().min(0).max(50000).default(0),
  seaRatePerKg: z.coerce.number().positive().max(5000),
  seaExtraFee: z.coerce.number().min(0).max(50000).default(0),
  notes: z.string().trim().max(400).optional().default(""),
});

const shipOutInvoiceSchema = z.object({
  channel: z.enum(["air", "sea"]),
  weightKg: z.coerce.number().positive("Weight must be positive").max(50000),
  ratePerKg: z.coerce.number().positive("Rate must be positive").max(5000).optional(),
  ddpFee: z.coerce.number().min(0).max(50000).optional().default(0),
  extraFee: z.coerce.number().min(0).max(50000).optional().default(0),
  notes: z.string().trim().max(400).optional().default(""),
});

const rejectInvoiceSchema = z.object({
  reason: z.string().trim().min(3, "Please provide a clear rejection reason").max(300),
});

const trackingUpdateSchema = z.object({
  stage: z.enum([
    "shipped_out",
    "export_customs",
    "in_transit",
    "uk_arrived",
    "uk_customs",
    "out_for_delivery",
    "delivered",
  ]),
  title: z.string().trim().min(2, "Checkpoint title is required").max(120),
  location: z.string().trim().min(2, "Location is required").max(140),
  note: z.string().trim().max(400).optional().default(""),
  estimatedDelivery: z.string().trim().max(80).optional().default(""),
});

const warehouseSchema = z.object({
  recipientCn: z.string().trim().min(1).max(100),
  recipientEn: z.string().trim().min(1).max(100),
  phone: z.string().trim().min(5).max(40),
  addressCn: z.string().trim().min(5).max(500),
  addressEn: z.string().trim().min(5).max(500),
  postcode: z.string().trim().max(20).optional().default(""),
  markingCode: z.string().trim().min(2).max(80),
});

const adminMessageSchema = z.object({
  recipient: z.union([z.literal("all"), z.string().regex(/^[a-f\d]{24}$/i, "Select a customer from the list.")]),
  subject: z.string().trim().min(3).max(120).transform((value) => sanitizeText(value, 120).replace(/[\r\n]+/g, " ")),
  message: z.string().trim().min(2).max(5000),
});

const STAGE_LABELS = {
  shipped_out: "Package Shipped Out (China Warehouse)",
  export_customs: "China Export Customs Cleared",
  in_transit: "In International Transit (China → UK)",
  uk_arrived: "Arrived at UK Port / Airport",
  uk_customs: "UK HMRC Customs Cleared (DDP)",
  out_for_delivery: "Out for UK Doorstep Delivery",
  delivered: "Delivered to Doorstep",
};

const adminRoutes = new Hono();

// Admin middleware for every route here
adminRoutes.use("*", async (c, next) => {
  // Attach verified admin user on c.set
  return withDb(c.env, async (db) => {
    const user = await authenticateRequest(c, db);
    const err = requireAdmin(c, user);
    if (err) return err;
    c.set("adminUser", user);
    c.set("db", db);
    return next();
  });
});

adminRoutes.get("/overview", async (c) => {
  const db = c.get("db");
  const statusFilter = sanitizeText(c.req.query("status") || "", 40);
  const search = sanitizeText(c.req.query("q") || "", 80);

  const query = {};
  if (statusFilter && statusFilter !== "all") {
    query.status = statusFilter === "in_review"
      ? { $in: ["in_review", "incoming_logged"] }
      : statusFilter;
  }
  if (search) {
    const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const regex = new RegExp(escaped, "i");
    query.$or = [
      { trackingNo: regex },
      { domesticTracking: regex },
      { suiteId: regex },
      { userName: regex },
      { userEmail: regex },
    ];
  }

  const [packages, allForCounts, emailLogs, customerCount, completeProfileCount, revenueRows] = await Promise.all([
    db.collection("packages").find(query).sort({ updatedAt: -1 }).limit(150).toArray(),
    db.collection("packages").find({}, { projection: { status: 1 } }).toArray(),
    db.collection("emailLogs").find({}).sort({ createdAt: -1 }).limit(40).toArray(),
    db.collection("users").countDocuments({ role: { $ne: "admin" } }),
    db.collection("users").countDocuments({
      role: { $ne: "admin" },
      name: { $nin: ["", null] },
      phone: { $nin: ["", null] },
      "address.line1": { $nin: ["", null] },
      "address.city": { $nin: ["", null] },
      "address.postcode": { $nin: ["", null] },
      "address.country": { $regex: /^united kingdom$/i },
    }),
    db.collection("packages").aggregate([
      { $match: { "invoice.status": "approved" } },
      { $group: { _id: null, totalGbp: { $sum: "$invoice.totalGbp" }, invoices: { $sum: 1 } } },
    ]).toArray(),
  ]);

  const counts = {
    total: allForCounts.length,
    in_review: 0,
    incoming_logged: 0,
    received: 0,
    ship_out_requested: 0,
    pending_payment: 0,
    payment_submitted: 0,
    shipped_out: 0,
    in_transit: 0,
    delivered: 0,
  };
  for (const p of allForCounts) {
    if (p.status in counts) counts[p.status] += 1;
    else if (["export_customs", "uk_arrived", "uk_customs", "out_for_delivery"].includes(p.status)) {
      counts.in_transit += 1;
    }
  }

  return c.json({
    counts,
    customerStats: { total: customerCount, completeProfiles: completeProfileCount },
    revenue: { receivedGbp: Number(revenueRows[0]?.totalGbp || 0), paidInvoices: revenueRows[0]?.invoices || 0 },
    packages: packages.map(serializeAdminPackage),
    emailLogs: emailLogs.map((l) => ({
      id: String(l._id),
      trackingNo: l.trackingNo,
      suiteId: l.suiteId,
      userRecipient: l.userRecipient,
      adminRecipients: l.adminRecipients,
      subject: l.subject,
      headline: l.headline,
      statusLabel: l.statusLabel,
      provider: l.provider,
      status: l.status,
      error: l.error,
      createdAt: l.createdAt,
    })),
  });
});

adminRoutes.get("/warehouse", async (c) => {
  const db = c.get("db");
  const warehouses = await getConfiguredWarehouseAddresses(db, "CL-UK-0000");
  return c.json({ warehouse: warehouses.air });
});

adminRoutes.put("/warehouse", async (c) => {
  const db = c.get("db");
  let rawBody;
  try { rawBody = await c.req.json(); } catch { return c.json({ error: "Invalid JSON payload." }, 400); }
  const parsed = warehouseSchema.safeParse(rawBody);
  if (!parsed.success) return c.json({ error: parsed.error.issues?.[0]?.message || "Invalid warehouse details." }, 400);

  const address = Object.fromEntries(Object.entries(parsed.data).map(([key, value]) => [key, sanitizeText(value, 500)]));
  await db.collection("appSettings").updateOne(
    { _id: "china_warehouse" },
    { $set: { address, updatedAt: new Date() } },
    { upsert: true }
  );
  return c.json({ warehouse: (await getConfiguredWarehouseAddresses(db, "CL-UK-0000")).air });
});

adminRoutes.get("/customers", async (c) => {
  const db = c.get("db");
  const search = sanitizeText(c.req.query("q") || "", 80);
  const filter = { role: { $ne: "admin" }, email: { $type: "string" } };
  if (search) {
    const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const pattern = new RegExp(escaped, "i");
    filter.$or = [{ name: pattern }, { email: pattern }, { suiteId: pattern }];
  }
  const customers = await db.collection("users")
    .find(filter, { projection: { name: 1, email: 1, suiteId: 1 } })
    .sort({ name: 1, email: 1 })
    .limit(50)
    .toArray();
  return c.json({ customers: customers.map((user) => ({ id: String(user._id), name: user.name || "Customer", email: user.email, suiteId: user.suiteId || "" })) });
});

adminRoutes.post("/email", async (c) => {
  const db = c.get("db");
  const adminUser = c.get("adminUser");
  const rateLimit = await checkRateLimit(db, `admin-email:${adminUser._id}`, 10, 60 * 60 * 1000);
  if (!rateLimit.allowed) return c.json({ error: "Email sending limit reached. Please try again later." }, 429);
  let rawBody;
  try { rawBody = await c.req.json(); } catch { return c.json({ error: "Invalid JSON payload." }, 400); }
  const parsed = adminMessageSchema.safeParse(rawBody);
  if (!parsed.success) return c.json({ error: parsed.error.issues?.[0]?.message || "Invalid message." }, 400);
  if (!c.env?.RESEND_API_KEY || !c.env?.EMAIL_FROM) {
    return c.json({ error: "Email delivery is not configured." }, 503);
  }

  const { recipient, subject, message } = parsed.data;
  const users = db.collection("users");
  let recipients;
  if (recipient === "all") {
    recipients = await users.find({ role: { $ne: "admin" }, email: { $type: "string" } }, { projection: { email: 1, name: 1, suiteId: 1 } }).limit(251).toArray();
    if (recipients.length > 250) return c.json({ error: "This broadcast exceeds the 250-recipient limit. Contact support to send a larger campaign." }, 413);
  } else {
    const user = await users.findOne({ _id: new ObjectId(recipient), role: { $ne: "admin" } }, { projection: { email: 1, name: 1, suiteId: 1 } });
    if (!user) return c.json({ error: "Customer email was not found." }, 404);
    recipients = [user];
  }
  if (!recipients.length) return c.json({ error: "There are no customer email addresses to send to." }, 400);

  const appName = c.env.APP_NAME || "ClearLine Express";
  const html = `<div style="font-family:Arial,sans-serif;max-width:600px;margin:auto;color:#0b1320"><h2>${escapeHtml(subject)}</h2><p>${escapeHtml(message).replace(/\r?\n/g, "<br>")}</p><p style="color:#64748b;font-size:12px">${escapeHtml(appName)}</p></div>`;
  const results = [];
  for (let i = 0; i < recipients.length; i += 5) {
    const batch = recipients.slice(i, i + 5);
    results.push(...await Promise.all(batch.map(async (user) => {
      const to = String(user.email).trim().toLowerCase();
      let status = "sent";
      let error = null;
      try {
        const response = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: { Authorization: `Bearer ${c.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
          body: JSON.stringify({ from: c.env.EMAIL_FROM, to: [to], subject, html, text: message }),
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data?.message || `Resend HTTP ${response.status}`);
      } catch (err) {
        status = "failed";
        error = sanitizeText(err?.message || "Email delivery failed.", 300);
      }
      await db.collection("emailLogs").insertOne({
        packageId: "", trackingNo: "ADMIN MESSAGE", suiteId: user.suiteId || "", eventType: "admin_message",
        subject, headline: subject, statusLabel: "Admin message", userRecipient: to, adminRecipients: [],
        text: message, provider: "resend", status, error, createdAt: new Date(),
      });
      return { status, email: to };
    })));
  }
  return c.json({ sent: results.filter((result) => result.status === "sent").length, failed: results.filter((result) => result.status === "failed").length, total: results.length });
});

// Admin marks incoming package as RECEIVED at China warehouse
adminRoutes.post("/packages/:id/receive", async (c) => {
  const db = c.get("db");
  const adminUser = c.get("adminUser");
  let objectId;
  try {
    objectId = new ObjectId(c.req.param("id"));
  } catch {
    return c.json({ error: "Invalid package ID." }, 400);
  }

  let rawBody;
  try {
    rawBody = await c.req.json();
  } catch {
    return c.json({ error: "Invalid JSON payload." }, 400);
  }

  const parsed = receiveSchema.safeParse(rawBody);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues?.[0]?.message || "Invalid intake fields." }, 400);
  }

  const pkg = await db.collection("packages").findOne({ _id: objectId });
  if (!pkg) return c.json({ error: "Package not found." }, 404);
  if (!["in_review", "incoming_logged"].includes(pkg.status)) {
    return c.json({ error: "Only parcels in review can be marked Received." }, 400);
  }

  const { weightKg, dimensionsCm, hubLocation, warehouseNotes } = parsed.data;
  const resolvedHub =
    sanitizeText(hubLocation, 120) ||
    pkg.hubLocation ||
    "China Warehouse";
  const now = new Date();

  const timelineEntry = {
    id: crypto.randomUUID(),
    stage: "received",
    title: "Received at China Warehouse",
    location: resolvedHub,
    note: `Verified weight: ${weightKg} kg${dimensionsCm ? ` · Dim: ${dimensionsCm} cm` : ""}${warehouseNotes ? ` · ${warehouseNotes}` : ""}`,
    timestamp: now,
    updatedBy: adminUser.name,
  };

  await db.collection("packages").updateOne(
    { _id: objectId },
    {
      $set: {
        weightKg,
        dimensionsCm: sanitizeText(dimensionsCm, 60),
        warehouseNotes: sanitizeText(warehouseNotes, 400),
        hubLocation: resolvedHub,
        status: "received",
        lastLocation: `Received & weighed (${weightKg} kg) at ${resolvedHub}`,
        updatedAt: now,
      },
      $push: { timeline: { $each: [timelineEntry], $position: 0 } },
    }
  );

  const updated = await db.collection("packages").findOne({ _id: objectId });

  await sendConsistentNotification(c.env, db, {
    userEmail: pkg.userEmail,
    userName: pkg.userName,
    suiteId: pkg.suiteId,
    packageId: pkg._id,
    trackingNo: pkg.trackingNo,
    eventType: "received",
    subject: "Package Received at China Warehouse",
    headline: "Parcel Checked In & Weighed at China Hub",
    statusLabel: "Received at China Warehouse",
    detailsRows: [
      ["Domestic Tracking #", pkg.domesticTracking],
      ["Warehouse Hub", resolvedHub],
      ["Verified Weight", `${weightKg} kg`],
      ["Dimensions", dimensionsCm || "Standard carton"],
      ["Warehouse Note", warehouseNotes || "Inspected in good condition"],
    ],
    actionNote: "Your Air and Sea shipping options will appear here once pricing is ready.",
  });

  return c.json({ package: serializeAdminPackage(updated) });
});

// Admin sets both delivery choices after weighing the received parcel.
adminRoutes.post("/packages/:id/shipping-rates", async (c) => {
  const db = c.get("db");
  let objectId;
  try { objectId = new ObjectId(c.req.param("id")); } catch { return c.json({ error: "Invalid package ID." }, 400); }
  let body;
  try { body = await c.req.json(); } catch { return c.json({ error: "Invalid JSON payload." }, 400); }
  const parsed = shippingRatesSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: parsed.error.issues?.[0]?.message || "Enter Air and Sea prices." }, 400);
  const pkg = await db.collection("packages").findOne({ _id: objectId });
  if (!pkg) return c.json({ error: "Package not found." }, 404);
  if (pkg.status !== "received" || !pkg.weightKg) return c.json({ error: "Receive and weigh the package before setting prices." }, 400);
  const { airRatePerKg, airExtraFee, seaRatePerKg, seaExtraFee, notes } = parsed.data;
  const shippingRates = {
    air: { ratePerKg: airRatePerKg, extraFee: airExtraFee, notes: sanitizeText(notes, 400) },
    sea: { ratePerKg: seaRatePerKg, extraFee: seaExtraFee, notes: sanitizeText(notes, 400) },
  };
  await db.collection("packages").updateOne({ _id: objectId, status: "received" }, { $set: { shippingRates, updatedAt: new Date() } });
  return c.json({ package: serializeAdminPackage(await db.collection("packages").findOne({ _id: objectId })) });
});

// Admin clicks Ship Out -> Creates Invoice and pends ship out until user pays & uploads confirmation
adminRoutes.post("/packages/:id/ship-out-invoice", async (c) => {
  const db = c.get("db");
  const adminUser = c.get("adminUser");
  let objectId;
  try {
    objectId = new ObjectId(c.req.param("id"));
  } catch {
    return c.json({ error: "Invalid package ID." }, 400);
  }

  let rawBody;
  try {
    rawBody = await c.req.json();
  } catch {
    return c.json({ error: "Invalid JSON payload." }, 400);
  }

  const parsed = shipOutInvoiceSchema.safeParse(rawBody);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues?.[0]?.message || "Invalid invoice fields." }, 400);
  }

  const pkg = await db.collection("packages").findOne({ _id: objectId });
  if (!pkg) return c.json({ error: "Package not found." }, 404);

  const { channel, weightKg, ddpFee, extraFee, notes } = parsed.data;
  const ratePerKg = parsed.data.ratePerKg ?? computeDefaultRate(channel, weightKg);
  const freightSubtotal = Number((weightKg * ratePerKg).toFixed(2));
  const totalGbp = Number((freightSubtotal + ddpFee + extraFee).toFixed(2));
  const now = new Date();
  const invoiceNo = `INV-${now.getUTCFullYear()}-${1000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 9000)}`;

  const invoice = {
    invoiceNo,
    channel,
    weightKg,
    ratePerKg,
    freightSubtotal,
    ddpFee,
    extraFee,
    totalGbp,
    notes: sanitizeText(notes, 400),
    status: "unpaid",
    createdAt: now,
    createdBy: adminUser.name,
    paymentProof: null,
    approvedAt: null,
    approvedBy: null,
    rejectionReason: null,
  };

  const timelineEntry = {
    id: crypto.randomUUID(),
    stage: "pending_payment",
    title: `Ship Out Pending — Invoice ${invoiceNo} Issued`,
    location: pkg.hubLocation || "China Warehouse Hub",
    note: `Total due: £${totalGbp.toFixed(2)} (${weightKg} kg × £${ratePerKg}/kg via ${channel.toUpperCase()}). Ship out held until payment review is approved.`,
    timestamp: now,
    updatedBy: adminUser.name,
  };

  await db.collection("packages").updateOne(
    { _id: objectId },
    {
      $set: {
        preferredChannel: channel,
        weightKg,
        status: "pending_payment",
        invoice,
        lastLocation: `Pending Payment (${invoiceNo}: £${totalGbp.toFixed(2)}) — Upload confirmation to ship out`,
        updatedAt: now,
      },
      $push: { timeline: { $each: [timelineEntry], $position: 0 } },
    }
  );

  const updated = await db.collection("packages").findOne({ _id: objectId });

  await sendConsistentNotification(c.env, db, {
    userEmail: pkg.userEmail,
    userName: pkg.userName,
    suiteId: pkg.suiteId,
    packageId: pkg._id,
    trackingNo: pkg.trackingNo,
    eventType: "invoice_created",
    subject: `Invoice ${invoiceNo} Created — Payment Required to Ship Out`,
    headline: `Freight Invoice ${invoiceNo} Ready (£${totalGbp.toFixed(2)})`,
    statusLabel: "Ship Out Pending Payment",
    detailsRows: [
      ["Invoice Number", invoiceNo],
      ["Shipping Method", channel.toUpperCase()],
      ["Chargeable Weight", `${weightKg} kg @ £${ratePerKg}/kg`],
      ["DDP / Extra Fees", `£${(ddpFee + extraFee).toFixed(2)}`],
      ["Total Payable", `£${totalGbp.toFixed(2)}`],
      [
        "Payment Method",
        "Stripe checkout placeholder (simulation only; no charge is processed)",
      ],
    ],
    actionNote: "Use the simulated Stripe placeholder in your dashboard. No real payment is processed; dispatch remains pending until admin approval.",
  });

  return c.json({ package: serializeAdminPackage(updated) });
});

// Admin approves an invoice payment record -> Updates shipping status to "Package Shipped Out"
adminRoutes.post("/packages/:id/approve-invoice", async (c) => {
  const db = c.get("db");
  const adminUser = c.get("adminUser");
  let objectId;
  try {
    objectId = new ObjectId(c.req.param("id"));
  } catch {
    return c.json({ error: "Invalid package ID." }, 400);
  }

  let body = {};
  try {
    body = await c.req.json();
  } catch {
    // Ignore empty or malformed optional JSON body
  }

  const pkg = await db.collection("packages").findOne({ _id: objectId });
  if (!pkg) return c.json({ error: "Package not found." }, 404);
  if (!pkg.invoice) {
    return c.json({ error: "No invoice exists for this package yet." }, 400);
  }
  if (!pkg.invoice.paymentProof && !body.manualVerified) {
    return c.json(
      { error: "Cannot approve invoice before a payment record is submitted." },
      400
    );
  }

  const now = new Date();
  const channel = pkg.invoice.channel || pkg.preferredChannel || "air";
  const eta =
    channel === "air"
      ? "8–15 days"
      : "45–70 days";

  const timelineEntry = {
    id: crypto.randomUUID(),
    stage: "shipped_out",
    title: "Package Shipped Out",
    location: pkg.hubLocation || "China Export Hub, CN",
    note: `Invoice ${pkg.invoice.invoiceNo} (£${Number(pkg.invoice.totalGbp).toFixed(2)}) approved. Package dispatched via ${channel.toUpperCase()} freight.`,
    timestamp: now,
    updatedBy: adminUser.name,
  };

  await db.collection("packages").updateOne(
    { _id: objectId },
    {
      $set: {
        status: "shipped_out",
        estimatedDelivery: eta,
        lastLocation: `Package Shipped Out from ${pkg.hubLocation || "China Hub"} (${channel.toUpperCase()})`,
        "invoice.status": "approved",
        "invoice.approvedAt": now,
        "invoice.approvedBy": adminUser.name,
        "invoice.rejectionReason": null,
        updatedAt: now,
      },
      $push: { timeline: { $each: [timelineEntry], $position: 0 } },
    }
  );

  const updated = await db.collection("packages").findOne({ _id: objectId });

  await sendConsistentNotification(c.env, db, {
    userEmail: pkg.userEmail,
    userName: pkg.userName,
    suiteId: pkg.suiteId,
    packageId: pkg._id,
    trackingNo: pkg.trackingNo,
    eventType: "invoice_approved_shipped_out",
    subject: "Invoice Approved — Package Shipped Out",
    headline: "Payment Approved: Package Shipped Out!",
    statusLabel: "Package Shipped Out",
    detailsRows: [
      ["Invoice Approved", pkg.invoice.invoiceNo],
      ["Amount Paid", `£${Number(pkg.invoice.totalGbp).toFixed(2)}`],
      ["Channel", channel.toUpperCase()],
      ["Estimated UK Arrival", eta],
      ["Destination", `${pkg.deliveryAddress?.city || "United Kingdom"} ${pkg.deliveryAddress?.postcode || ""}`],
    ],
    actionNote: "You will continue receiving consistent tracking emails for every movement from China to your UK doorstep.",
  });

  return c.json({ package: serializeAdminPackage(updated) });
});

// Admin rejects a payment record -> returns to pending_payment
adminRoutes.post("/packages/:id/reject-invoice", async (c) => {
  const db = c.get("db");
  const adminUser = c.get("adminUser");
  let objectId;
  try {
    objectId = new ObjectId(c.req.param("id"));
  } catch {
    return c.json({ error: "Invalid package ID." }, 400);
  }

  let rawBody;
  try {
    rawBody = await c.req.json();
  } catch {
    return c.json({ error: "Invalid JSON payload." }, 400);
  }

  const parsed = rejectInvoiceSchema.safeParse(rawBody);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues?.[0]?.message || "Rejection reason required." }, 400);
  }

  const pkg = await db.collection("packages").findOne({ _id: objectId });
  if (!pkg || !pkg.invoice) return c.json({ error: "Package or invoice not found." }, 404);

  const reason = sanitizeText(parsed.data.reason, 300);
  const now = new Date();

  const timelineEntry = {
    id: crypto.randomUUID(),
    stage: "pending_payment",
    title: "Payment Confirmation Rejected — Re-upload Required",
    location: pkg.hubLocation || "China Hub",
    note: `Invoice ${pkg.invoice.invoiceNo}: ${reason}`,
    timestamp: now,
    updatedBy: adminUser.name,
  };

  await db.collection("packages").updateOne(
    { _id: objectId },
    {
      $set: {
        status: "pending_payment",
        lastLocation: `Invoice ${pkg.invoice.invoiceNo} requires valid payment confirmation: ${reason}`,
        "invoice.status": "rejected",
        "invoice.rejectionReason": reason,
        updatedAt: now,
      },
      $push: { timeline: { $each: [timelineEntry], $position: 0 } },
    }
  );

  const updated = await db.collection("packages").findOne({ _id: objectId });

  await sendConsistentNotification(c.env, db, {
    userEmail: pkg.userEmail,
    userName: pkg.userName,
    suiteId: pkg.suiteId,
    packageId: pkg._id,
    trackingNo: pkg.trackingNo,
    eventType: "invoice_rejected",
    subject: `Action Needed: Payment Confirmation Rejected (${pkg.invoice.invoiceNo})`,
    headline: "Payment Confirmation Requires Re-upload",
    statusLabel: "Pending Payment",
    detailsRows: [
      ["Invoice #", pkg.invoice.invoiceNo],
      ["Amount Due", `£${Number(pkg.invoice.totalGbp).toFixed(2)}`],
      ["Reason", reason],
    ],
    actionNote: "Please upload a clear, valid payment receipt in your ClearLine dashboard.",
  });

  return c.json({ package: serializeAdminPackage(updated) });
});

// Admin updates tracking details from China to doorstep -> sends consistent mail to both user & admin
adminRoutes.post("/packages/:id/tracking", async (c) => {
  const db = c.get("db");
  const adminUser = c.get("adminUser");
  let objectId;
  try {
    objectId = new ObjectId(c.req.param("id"));
  } catch {
    return c.json({ error: "Invalid package ID." }, 400);
  }

  let rawBody;
  try {
    rawBody = await c.req.json();
  } catch {
    return c.json({ error: "Invalid JSON payload." }, 400);
  }

  const parsed = trackingUpdateSchema.safeParse(rawBody);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues?.[0]?.message || "Invalid tracking fields." }, 400);
  }

  const pkg = await db.collection("packages").findOne({ _id: objectId });
  if (!pkg) return c.json({ error: "Package not found." }, 404);

  if (["incoming_logged", "received", "ship_out_requested", "pending_payment", "payment_submitted"].includes(pkg.status)) {
    return c.json(
      { error: "Approve invoice and ship out package before posting transit tracking checkpoints." },
      400
    );
  }

  const { stage, title, location, note, estimatedDelivery } = parsed.data;
  const now = new Date();
  const stageLabel = STAGE_LABELS[stage] || stage;

  const timelineEntry = {
    id: crypto.randomUUID(),
    stage,
    title: sanitizeText(title, 120),
    location: sanitizeText(location, 140),
    note: sanitizeText(note, 400),
    timestamp: now,
    updatedBy: adminUser.name,
  };

  const updateFields = {
    status: stage,
    lastLocation: `${timelineEntry.title} — ${timelineEntry.location}`,
    updatedAt: now,
  };
  if (estimatedDelivery) {
    updateFields.estimatedDelivery = sanitizeText(estimatedDelivery, 80);
  } else if (stage === "delivered") {
    updateFields.estimatedDelivery = `Delivered ${now.toISOString().slice(0, 10)}`;
  }

  await db.collection("packages").updateOne(
    { _id: objectId },
    {
      $set: updateFields,
      $push: { timeline: { $each: [timelineEntry], $position: 0 } },
    }
  );

  const updated = await db.collection("packages").findOne({ _id: objectId });

  await sendConsistentNotification(c.env, db, {
    userEmail: pkg.userEmail,
    userName: pkg.userName,
    suiteId: pkg.suiteId,
    packageId: pkg._id,
    trackingNo: pkg.trackingNo,
    eventType: `tracking_${stage}`,
    subject: `Tracking Update: ${timelineEntry.title}`,
    headline: timelineEntry.title,
    statusLabel: stageLabel,
    detailsRows: [
      ["Movement Stage", stageLabel],
      ["Current Location", timelineEntry.location],
      ["Update Note", timelineEntry.note || "In progress along corridor"],
      ["ETA / Delivery", updated.estimatedDelivery || "On schedule"],
      [
        "UK Destination",
        `${pkg.deliveryAddress?.line1 || ""}, ${pkg.deliveryAddress?.city || ""} ${pkg.deliveryAddress?.postcode || ""}`,
      ],
    ],
    actionNote:
      stage === "delivered"
        ? "Your parcel has been delivered to your UK doorstep. Thank you for shipping with ClearLine Express."
        : "This movement update was sent simultaneously to you and ClearLine UK/China operations.",
  });

  return c.json({ package: serializeAdminPackage(updated) });
});

export default adminRoutes;
