import { Hono } from "hono";
import { z } from "zod";
import { ObjectId } from "mongodb";
import { withDb } from "../lib/db.js";
import { sanitizeText } from "../lib/security.js";
import { getConfiguredWarehouseAddresses } from "../lib/warehouses.js";
import { sendConsistentNotification } from "../lib/mailer.js";
import { authenticateRequest, requireAuth, requireCompleteProfile } from "../middleware/auth.js";

const MAX_PROOF_BYTES = 3.5 * 1024 * 1024; // 3.5 MB
const ALLOWED_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf",
]);

function bytesToBase64(bytes) {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToBytes(b64) {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function matchesMagicBytes(bytes, mimeType) {
  if (bytes.length < 4) return false;
  if (mimeType === "image/jpeg") {
    return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }
  if (mimeType === "image/png") {
    return bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  }
  if (mimeType === "image/webp") {
    return (
      bytes.length >= 12 &&
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50
    );
  }
  if (mimeType === "application/pdf") {
    return bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46;
  }
  return false;
}

function serializePackage(doc) {
  return {
    id: String(doc._id),
    trackingNo: doc.trackingNo,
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

const createPackageSchema = z.object({
  carrier: z.string().trim().min(2, "Chinese courier is required").max(80),
  domesticTracking: z.string().trim().min(4, "Incoming tracking order number is required").max(80),
  itemDescription: z.string().trim().min(2, "Item description is required").max(200),
  quantity: z.coerce.number().int().min(1).max(10000).optional().default(1),
  declaredValueGbp: z.coerce.number().min(0).max(500000).optional().nullable(),
  preferredChannel: z.enum(["air", "sea"]).optional().default("air"),
  notes: z.string().trim().max(400).optional().default(""),
});

const shipOutRequestSchema = z.object({
  channel: z.enum(["air", "sea"]),
  deliveryAddress: z.object({
    recipientName: z.string().trim().min(2).max(120),
    phone: z.string().trim().min(6).max(32),
    line1: z.string().trim().min(3).max(180),
    line2: z.string().trim().max(120).optional().default(""),
    city: z.string().trim().min(2).max(80),
    county: z.string().trim().max(80).optional().default(""),
    postcode: z.string().trim().min(3).max(16),
    country: z.literal("United Kingdom").optional().default("United Kingdom"),
  }),
  notes: z.string().trim().max(400).optional().default(""),
});

async function generateTrackingNo(db) {
  for (let i = 0; i < 10; i++) {
    const num = 10000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 90000);
    const candidate = `CLE-${num}-UK`;
    const exists = await db.collection("packages").findOne({ trackingNo: candidate }, { projection: { _id: 1 } });
    if (!exists) return candidate;
  }
  return `CLE-${Date.now().toString().slice(-6)}-UK`;
}

const packageRoutes = new Hono();

// Public tracking endpoint (strictly non-PII summary)
packageRoutes.get("/track/:trackingNo", async (c) => {
  const trackingNo = sanitizeText(c.req.param("trackingNo"), 40).toUpperCase();
  if (!trackingNo) {
    return c.json({ error: "Tracking number is required." }, 400);
  }

  return withDb(c.env, async (db) => {
    const pkg = await db.collection("packages").findOne({
      $or: [{ trackingNo }, { domesticTracking: trackingNo }],
    });

    if (!pkg) {
      return c.json({ error: "No shipment found matching that tracking number." }, 404);
    }

    return c.json({
      tracking: {
        trackingNo: pkg.trackingNo,
        status: pkg.status,
        channel: pkg.invoice?.channel || pkg.preferredChannel || "air",
        origin: pkg.hubLocation || (pkg.preferredChannel === "sea" ? "Guangzhou Sea Hub, CN" : "Shenzhen Air Hub, CN"),
        destination: pkg.deliveryAddress?.city
          ? `${pkg.deliveryAddress.city}, ${pkg.deliveryAddress.country || "United Kingdom"}`
          : "United Kingdom",
        weightKg: pkg.weightKg ?? null,
        lastLocation: pkg.lastLocation || "",
        estimatedDelivery: pkg.estimatedDelivery || "Calculated upon dispatch",
        timeline: pkg.timeline || [],
      },
    });
  });
});

// List authenticated user's packages and recent email notifications
packageRoutes.get("/", async (c) => {
  return withDb(c.env, async (db) => {
    const user = await authenticateRequest(c, db);
    const err = requireAuth(c, user);
    if (err) return err;
    const profileErr = requireCompleteProfile(c, user);
    if (profileErr) return profileErr;

    const userId = String(user._id);
    const [docs, emailLogs] = await Promise.all([
      db.collection("packages").find({ userId }).sort({ updatedAt: -1 }).toArray(),
      db
        .collection("emailLogs")
        .find({ userRecipient: user.email })
        .sort({ createdAt: -1 })
        .limit(25)
        .toArray(),
    ]);

    return c.json({
      packages: docs.map(serializePackage),
      warehouses: await getConfiguredWarehouseAddresses(db, user.suiteId),
      notifications: emailLogs.map((log) => ({
        id: String(log._id),
        eventType: log.eventType,
        trackingNo: log.trackingNo,
        subject: log.subject,
        headline: log.headline,
        statusLabel: log.statusLabel,
        createdAt: log.createdAt,
        provider: log.provider,
        status: log.status,
      })),
    });
  });
});

// Add incoming tracking order number
packageRoutes.post("/", async (c) => {
  let rawBody;
  try {
    rawBody = await c.req.json();
  } catch {
    return c.json({ error: "Invalid JSON payload." }, 400);
  }

  const parsed = createPackageSchema.safeParse(rawBody);
  if (!parsed.success) {
    const issue = parsed.error.issues?.[0];
    return c.json({ error: issue?.message || "Invalid package details." }, 400);
  }

  return withDb(c.env, async (db) => {
    const user = await authenticateRequest(c, db);
    const err = requireAuth(c, user);
    if (err) return err;
    const profileErr = requireCompleteProfile(c, user);
    if (profileErr) return profileErr;

    const data = parsed.data;
    const trackingNo = await generateTrackingNo(db);
    const now = new Date();
    const hubLocation = "China Warehouse";

    const doc = {
      trackingNo,
      userId: String(user._id),
      suiteId: user.suiteId,
      userName: user.name,
      userEmail: user.email,
      carrier: sanitizeText(data.carrier, 80),
      domesticTracking: sanitizeText(data.domesticTracking, 80).toUpperCase(),
      itemDescription: sanitizeText(data.itemDescription, 200),
      quantity: data.quantity,
      declaredValueGbp: data.declaredValueGbp ?? null,
      preferredChannel: data.preferredChannel,
      notes: sanitizeText(data.notes, 400),
      deliveryAddress: {
        recipientName: user.name,
        phone: user.phone,
        line1: user.address?.line1 || "",
        line2: user.address?.line2 || "",
        city: user.address?.city || "",
        county: user.address?.county || "",
        postcode: user.address?.postcode || "",
        country: user.address?.country || "United Kingdom",
      },
      weightKg: null,
      dimensionsCm: "",
      warehouseNotes: "",
      hubLocation,
      status: "in_review",
      lastLocation: `Pre-alert submitted (${data.carrier}: ${data.domesticTracking}) — In review`,
      estimatedDelivery: "Calculated upon warehouse receipt & dispatch",
      invoice: null,
      timeline: [
        {
          id: crypto.randomUUID(),
          stage: "in_review",
          title: "Incoming Parcel In Review",
          location: hubLocation,
          note: `Domestic tracking ${data.domesticTracking} via ${data.carrier}`,
          timestamp: now,
          updatedBy: user.name,
        },
      ],
      createdAt: now,
      updatedAt: now,
    };

    const res = await db.collection("packages").insertOne(doc);
    doc._id = res.insertedId;

    await sendConsistentNotification(c.env, db, {
      userEmail: user.email,
      userName: user.name,
      suiteId: user.suiteId,
      packageId: doc._id,
      trackingNo,
      eventType: "in_review",
      subject: "Incoming Parcel Submitted",
      headline: "Incoming Parcel In Review",
      statusLabel: "In Review",
      detailsRows: [
        ["Domestic Courier", doc.carrier],
        ["Incoming Tracking #", doc.domesticTracking],
        ["Contents", doc.itemDescription],
        ["Status", "In review"],
        ["Receiving Hub", hubLocation],
      ],
      actionNote: "Your parcel pre-alert is in review. It will be marked Received after warehouse check-in.",
    });

    return c.json({ package: serializePackage(doc) }, 201);
  });
});

// Retired request flow; shipping options are selected after warehouse receipt.
packageRoutes.post("/:id/ship-out", async (c) => {
  return c.json({ error: "Ship Out options appear after the warehouse marks your parcel Received." }, 410);
  const pkgId = c.req.param("id");
  let objectId;
  try {
    objectId = new ObjectId(pkgId);
  } catch {
    return c.json({ error: "Invalid package ID." }, 400);
  }

  let rawBody;
  try {
    rawBody = await c.req.json();
  } catch {
    return c.json({ error: "Invalid JSON payload." }, 400);
  }

  const parsed = shipOutRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    const issue = parsed.error.issues?.[0];
    return c.json({ error: issue?.message || "Invalid ship-out request." }, 400);
  }

  return withDb(c.env, async (db) => {
    const user = await authenticateRequest(c, db);
    const err = requireAuth(c, user);
    if (err) return err;
    const profileErr = requireCompleteProfile(c, user);
    if (profileErr) return profileErr;

    const pkg = await db.collection("packages").findOne({ _id: objectId, userId: String(user._id) });
    if (!pkg) {
      return c.json({ error: "Package not found." }, 404);
    }

    if (!["incoming_logged", "received"].includes(pkg.status)) {
      return c.json(
        { error: `Cannot request ship out while package status is "${pkg.status}".` },
        400
      );
    }

    const { channel, deliveryAddress, notes } = parsed.data;
    const cleanAddr = {
      recipientName: sanitizeText(deliveryAddress.recipientName, 120),
      phone: sanitizeText(deliveryAddress.phone, 32),
      line1: sanitizeText(deliveryAddress.line1, 180),
      line2: sanitizeText(deliveryAddress.line2, 120),
      city: sanitizeText(deliveryAddress.city, 80),
      county: sanitizeText(deliveryAddress.county, 80),
      postcode: sanitizeText(deliveryAddress.postcode, 16).toUpperCase(),
      country: sanitizeText(deliveryAddress.country || "United Kingdom", 60),
    };

    const now = new Date();
    const timelineEntry = {
      id: crypto.randomUUID(),
      stage: "ship_out_requested",
      title: "Client Requested Ship Out",
      location: pkg.hubLocation || "China Warehouse Hub",
      note: `Requested ${channel.toUpperCase()} dispatch to ${cleanAddr.city}, ${cleanAddr.postcode}${notes ? ` — ${sanitizeText(notes, 200)}` : ""}`,
      timestamp: now,
      updatedBy: user.name,
    };

    await db.collection("packages").updateOne(
      { _id: objectId },
      {
        $set: {
          preferredChannel: channel,
          deliveryAddress: cleanAddr,
          status: "ship_out_requested",
          lastLocation: `Ship out requested (${channel.toUpperCase()}) — Awaiting admin invoice`,
          updatedAt: now,
        },
        $push: { timeline: { $each: [timelineEntry], $position: 0 } },
      }
    );

    const updated = await db.collection("packages").findOne({ _id: objectId });

    await sendConsistentNotification(c.env, db, {
      userEmail: user.email,
      userName: user.name,
      suiteId: user.suiteId,
      packageId: pkg._id,
      trackingNo: pkg.trackingNo,
      eventType: "ship_out_requested",
      subject: "Ship Out Requested — Awaiting Invoice",
      headline: "Ship Out Request Submitted",
      statusLabel: "Ship Out Requested (Pending Admin Invoice)",
      detailsRows: [
        ["Shipping Method", channel.toUpperCase()],
        ["UK Delivery Address", `${cleanAddr.line1}, ${cleanAddr.city}, ${cleanAddr.postcode}`],
        ["Contents", pkg.itemDescription],
        ["Recorded Weight", pkg.weightKg ? `${pkg.weightKg} kg` : "Pending warehouse weighing"],
      ],
      actionNote: "Admin will issue your freight invoice shortly. Dispatch remains pending until payment confirmation is approved.",
    });

    return c.json({ package: serializePackage(updated) });
  });
});

// Local/demo-only Stripe placeholder. It never contacts Stripe or charges a card.
packageRoutes.post("/:id/stripe-simulate", async (c) => {
  if (c.env?.PAYMENTS_MODE !== "simulation") {
    return c.json({ error: "Simulated payments are disabled." }, 404);
  }
  let objectId;
  try { objectId = new ObjectId(c.req.param("id")); } catch { return c.json({ error: "Invalid package ID." }, 400); }
  return withDb(c.env, async (db) => {
    const user = await authenticateRequest(c, db);
    const authErr = requireAuth(c, user);
    if (authErr) return authErr;
    const profileErr = requireCompleteProfile(c, user);
    if (profileErr) return profileErr;
    const pkg = await db.collection("packages").findOne({ _id: objectId, userId: String(user._id) });
    if (!pkg) return c.json({ error: "Package not found." }, 404);
    if (!pkg.invoice || pkg.status !== "pending_payment") return c.json({ error: "No unpaid invoice is available." }, 400);
    const now = new Date();
    await db.collection("packages").updateOne({ _id: objectId, status: "pending_payment" }, { $set: {
      status: "shipped_out", estimatedDelivery: pkg.invoice.channel === "air" ? "8–15 days" : "45–70 days", "invoice.status": "paid",
      "invoice.paymentProof": { simulated: true, provider: "stripe-placeholder", uploadedAt: now },
      lastLocation: `On the way via ${String(pkg.invoice.channel).toUpperCase()}`, updatedAt: now,
    }, $push: { timeline: { $each: [{ id: crypto.randomUUID(), stage: "shipped_out", title: "On the way", location: pkg.hubLocation || "China Warehouse Hub", note: "Payment simulation completed; no real payment was taken.", timestamp: now, updatedBy: user.name }], $position: 0 } } });
    const updated = await db.collection("packages").findOne({ _id: objectId });
    return c.json({ package: serializePackage(updated), simulated: true });
  });
});

// User chooses a priced Air or Sea option; invoice is shown before simulated payment.
packageRoutes.post("/:id/select-shipping", async (c) => {
  let objectId;
  try { objectId = new ObjectId(c.req.param("id")); } catch { return c.json({ error: "Invalid package ID." }, 400); }
  let body;
  try { body = await c.req.json(); } catch { return c.json({ error: "Invalid JSON payload." }, 400); }
  const channel = body?.channel;
  if (!["air", "sea"].includes(channel)) return c.json({ error: "Choose Air or Sea shipping." }, 400);
  return withDb(c.env, async (db) => {
    const user = await authenticateRequest(c, db);
    const authErr = requireAuth(c, user); if (authErr) return authErr;
    const profileErr = requireCompleteProfile(c, user); if (profileErr) return profileErr;
    const pkg = await db.collection("packages").findOne({ _id: objectId, userId: String(user._id) });
    if (!pkg) return c.json({ error: "Package not found." }, 404);
    if (pkg.status !== "received" || pkg.invoice) return c.json({ error: "Shipping options are available after the package is received." }, 400);
    const rate = pkg.shippingRates?.[channel];
    if (!rate || !pkg.weightKg) return c.json({ error: "Shipping price is not available yet." }, 400);
    const weightKg = Number(pkg.weightKg), ratePerKg = Number(rate.ratePerKg), extraFee = Number(rate.extraFee || 0);
    const freightSubtotal = Number((weightKg * ratePerKg).toFixed(2));
    const totalGbp = Number((freightSubtotal + extraFee).toFixed(2));
    const now = new Date();
    const invoiceNo = `INV-${now.getUTCFullYear()}-${1000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 9000)}`;
    const invoice = { invoiceNo, channel, weightKg, ratePerKg, freightSubtotal, ddpFee: 0, extraFee, totalGbp, notes: sanitizeText(rate.notes || "", 400), status: "unpaid", createdAt: now, paymentProof: null };
    const entry = { id: crypto.randomUUID(), stage: "pending_payment", title: `${channel.toUpperCase()} shipping invoice ready`, location: pkg.hubLocation || "China Warehouse", note: `Invoice ${invoiceNo}: £${totalGbp.toFixed(2)}`, timestamp: now, updatedBy: user.name };
    const result = await db.collection("packages").updateOne({ _id: objectId, status: "received", invoice: null }, { $set: { preferredChannel: channel, invoice, status: "pending_payment", lastLocation: `${channel.toUpperCase()} invoice ready for payment`, updatedAt: now }, $push: { timeline: { $each: [entry], $position: 0 } } });
    if (!result.modifiedCount) return c.json({ error: "Shipping options have already been selected." }, 409);
    const updated = await db.collection("packages").findOne({ _id: objectId });
    return c.json({ package: serializePackage(updated) });
  });
});

// User uploads payment confirmation for pending invoice
packageRoutes.post("/:id/payment-confirmation", async (c) => {
  const pkgId = c.req.param("id");
  let objectId;
  try {
    objectId = new ObjectId(pkgId);
  } catch {
    return c.json({ error: "Invalid package ID." }, 400);
  }

  let body;
  try {
    body = await c.req.parseBody();
  } catch {
    return c.json({ error: "Invalid multipart form upload." }, 400);
  }

  const file = body.file;
  const referenceNote = sanitizeText(body.referenceNote || "", 240);

  if (!file || typeof file === "string" || typeof file.arrayBuffer !== "function") {
    return c.json({ error: "Please upload a payment confirmation image (PNG/JPG/WebP) or PDF." }, 400);
  }

  if (!ALLOWED_MIME_TYPES.has(file.type)) {
    return c.json({ error: "Unsupported file format. Upload JPG, PNG, WebP, or PDF only." }, 400);
  }

  if (file.size <= 0 || file.size > MAX_PROOF_BYTES) {
    return c.json({ error: "File size must be under 3.5 MB." }, 400);
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!matchesMagicBytes(bytes, file.type)) {
    return c.json({ error: "File contents do not match the declared file type." }, 400);
  }

  return withDb(c.env, async (db) => {
    const user = await authenticateRequest(c, db);
    const err = requireAuth(c, user);
    if (err) return err;
    const profileErr = requireCompleteProfile(c, user);
    if (profileErr) return profileErr;

    const pkg = await db.collection("packages").findOne({ _id: objectId, userId: String(user._id) });
    if (!pkg) {
      return c.json({ error: "Package not found." }, 404);
    }

    if (!pkg.invoice || !["pending_payment"].includes(pkg.status)) {
      return c.json({ error: "This package does not currently have an unpaid pending invoice." }, 400);
    }

    const now = new Date();
    const safeFileName = sanitizeText(file.name || "payment-proof", 120).replace(/[^a-zA-Z0-9._-]/g, "_");
    const uploadDoc = {
      userId: String(user._id),
      packageId: String(pkg._id),
      fileName: safeFileName,
      mimeType: file.type,
      sizeBytes: bytes.length,
      dataBase64: bytesToBase64(bytes),
      createdAt: now,
    };

    const uploadRes = await db.collection("uploads").insertOne(uploadDoc);
    const uploadId = String(uploadRes.insertedId);

    const timelineEntry = {
      id: crypto.randomUUID(),
      stage: "payment_submitted",
      title: "Payment Confirmation Uploaded",
      location: pkg.hubLocation || "China Warehouse Hub",
      note: `Invoice ${pkg.invoice.invoiceNo} (£${Number(pkg.invoice.totalGbp).toFixed(2)}) receipt uploaded${referenceNote ? ` — Ref: ${referenceNote}` : ""}. Awaiting admin approval.`,
      timestamp: now,
      updatedBy: user.name,
    };

    await db.collection("packages").updateOne(
      { _id: objectId },
      {
        $set: {
          status: "payment_submitted",
          lastLocation: `Payment confirmation uploaded for ${pkg.invoice.invoiceNo} — Pending admin approval`,
          "invoice.status": "confirmation_uploaded",
          "invoice.paymentProof": {
            uploadId,
            fileName: safeFileName,
            mimeType: file.type,
            sizeBytes: bytes.length,
            referenceNote,
            uploadedAt: now,
          },
          updatedAt: now,
        },
        $push: { timeline: { $each: [timelineEntry], $position: 0 } },
      }
    );

    const updated = await db.collection("packages").findOne({ _id: objectId });

    await sendConsistentNotification(c.env, db, {
      userEmail: user.email,
      userName: user.name,
      suiteId: user.suiteId,
      packageId: pkg._id,
      trackingNo: pkg.trackingNo,
      eventType: "payment_submitted",
      subject: `Payment Confirmation Uploaded (${pkg.invoice.invoiceNo})`,
      headline: "Payment Confirmation Received for Review",
      statusLabel: "Payment Confirmation Uploaded (Pending Admin Approval)",
      detailsRows: [
        ["Invoice #", pkg.invoice.invoiceNo],
        ["Amount Paid", `£${Number(pkg.invoice.totalGbp).toFixed(2)}`],
        ["Proof File", safeFileName],
        ["Reference Note", referenceNote || "—"],
      ],
      actionNote: "Admin will verify your payment confirmation and approve the invoice to mark the package as Shipped Out.",
    });

    return c.json({ package: serializePackage(updated) });
  });
});

// Authenticated receipt preview/download (owner or admin only)
packageRoutes.get("/uploads/:uploadId", async (c) => {
  const uploadId = c.req.param("uploadId");
  let objectId;
  try {
    objectId = new ObjectId(uploadId);
  } catch {
    return c.json({ error: "Invalid upload ID." }, 400);
  }

  return withDb(c.env, async (db) => {
    const user = await authenticateRequest(c, db);
    const err = requireAuth(c, user);
    if (err) return err;
    const profileErr = requireCompleteProfile(c, user);
    if (profileErr) return profileErr;

    const upload = await db.collection("uploads").findOne({ _id: objectId });
    if (!upload) {
      return c.json({ error: "File not found." }, 404);
    }

    if (upload.userId !== String(user._id) && user.role !== "admin") {
      return c.json({ error: "Forbidden." }, 403);
    }

    const bytes = base64ToBytes(upload.dataBase64);
    return new Response(bytes, {
      status: 200,
      headers: {
        "Content-Type": upload.mimeType,
        "Content-Disposition": `inline; filename="${upload.fileName}"`,
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'",
        "Cache-Control": "private, max-age=300",
      },
    });
  });
});

export default packageRoutes;
