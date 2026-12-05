import { Hono } from "hono";
import { z } from "zod";
import { ObjectId } from "mongodb";
import { withDb } from "../lib/db.js";
import {
  hashPassword,
  verifyPassword,
  signJwt,
  setSessionCookie,
  clearSessionCookie,
  checkRateLimit,
  sanitizeText,
} from "../lib/security.js";
import { getConfiguredWarehouseAddresses } from "../lib/warehouses.js";
import {
  authenticateRequest,
  requireAuth,
  serializeUser,
} from "../middleware/auth.js";

const addressSchema = z.object({
  line1: z.string().trim().min(3, "Street address is required").max(180),
  line2: z.string().trim().max(120).optional().default(""),
  city: z.string().trim().min(2, "City / Town is required").max(80),
  county: z.string().trim().max(80).optional().default(""),
  postcode: z
    .string()
    .trim()
    .min(3, "Postcode is required")
    .max(16)
    .regex(/^[A-Za-z0-9\s-]+$/, "Invalid postcode format"),
  country: z.string().trim().max(60).optional().default("United Kingdom"),
});

const registerSchema = z.object({
  email: z.string().trim().email("Valid email address required").max(180),
  password: z.string().min(8, "Password must be at least 8 characters").max(128),
});

const loginSchema = z.object({
  identifier: z.string().trim().min(2, "Email or Suite ID is required").max(180),
  password: z.string().min(1, "Password is required").max(128),
});

const profileUpdateSchema = z.object({
  name: z.string().trim().min(2).max(120),
  phone: z.string().trim().min(6).max(32),
  address: addressSchema,
});

async function generateUniqueSuiteId(db) {
  for (let i = 0; i < 10; i++) {
    const bytes = crypto.getRandomValues(new Uint32Array(1));
    const num = 1000 + (bytes[0] % 9000);
    const candidate = `CL-UK-${num}`;
    const exists = await db.collection("users").findOne({ suiteId: candidate }, { projection: { _id: 1 } });
    if (!exists) return candidate;
  }
  return `CL-UK-${Date.now().toString().slice(-5)}`;
}

function getClientIp(c) {
  return c.req.header("CF-Connecting-IP") || c.req.header("X-Forwarded-For") || "local";
}

const authRoutes = new Hono();

authRoutes.post("/register", async (c) => {
  let rawBody;
  try {
    rawBody = await c.req.json();
  } catch {
    return c.json({ error: "Invalid JSON payload." }, 400);
  }

  const parsed = registerSchema.safeParse(rawBody);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues?.[0];
    return c.json({ error: firstIssue?.message || "Invalid registration details." }, 400);
  }

  const { email, password } = parsed.data;
  const cleanEmail = email.toLowerCase();
  const ip = getClientIp(c);

  return withDb(c.env, async (db) => {
    const rl = await checkRateLimit(db, `register:${ip}`, 10, 15 * 60 * 1000);
    if (!rl.allowed) {
      return c.json({ error: "Too many registration attempts. Please try again shortly." }, 429);
    }

    const existing = await db.collection("users").findOne({ email: cleanEmail }, { projection: { _id: 1 } });
    if (existing) {
      return c.json({ error: "An account with this email already exists. Please sign in." }, 409);
    }

    const suiteId = await generateUniqueSuiteId(db);
    const passwordHash = await hashPassword(password);
    // Public self-registration must never grant an administrative role.
    const role = "client";
    const now = new Date();

    const userDoc = {
      suiteId,
      name: "",
      email: cleanEmail,
      phone: "",
      role,
      passwordHash,
      address: null,
      createdAt: now,
      updatedAt: now,
    };

    const insertRes = await db.collection("users").insertOne(userDoc);
    userDoc._id = insertRes.insertedId;

    const token = await signJwt(
      { sub: String(userDoc._id), role: userDoc.role, suiteId: userDoc.suiteId },
      c.env.JWT_SECRET
    );
    setSessionCookie(c, token);

    return c.json(
      {
        user: serializeUser(userDoc),
        warehouses: [],
      },
      201
    );
  });
});

authRoutes.post("/login", async (c) => {
  let rawBody;
  try {
    rawBody = await c.req.json();
  } catch {
    return c.json({ error: "Invalid JSON payload." }, 400);
  }

  const parsed = loginSchema.safeParse(rawBody);
  if (!parsed.success) {
    return c.json({ error: "Email/Suite ID and password are required." }, 400);
  }

  const identifier = parsed.data.identifier.trim();
  const password = parsed.data.password;
  const ip = getClientIp(c);

  return withDb(c.env, async (db) => {
    const rl = await checkRateLimit(db, `login:${ip}:${identifier.toLowerCase()}`, 12, 15 * 60 * 1000);
    if (!rl.allowed) {
      return c.json({ error: "Too many login attempts. Please wait 15 minutes and try again." }, 429);
    }

    const query = identifier.includes("@")
      ? { email: identifier.toLowerCase() }
      : { suiteId: identifier.toUpperCase() };

    const user = await db.collection("users").findOne(query);
    if (!user) {
      return c.json({ error: "Invalid credentials." }, 401);
    }

    const valid = await verifyPassword(password, user.passwordHash);
    if (!valid) {
      return c.json({ error: "Invalid credentials." }, 401);
    }

    const token = await signJwt(
      { sub: String(user._id), role: user.role || "client", suiteId: user.suiteId },
      c.env.JWT_SECRET
    );
    setSessionCookie(c, token);

    return c.json({
      user: serializeUser(user),
      warehouses: user.role === "admin" || serializeUser(user).profileComplete ? await getConfiguredWarehouseAddresses(db, user.suiteId) : [],
    });
  });
});

authRoutes.post("/logout", (c) => {
  clearSessionCookie(c);
  return c.json({ ok: true });
});

authRoutes.get("/me", async (c) => {
  return withDb(c.env, async (db) => {
    const user = await authenticateRequest(c, db);
    const err = requireAuth(c, user);
    if (err) return err;

    return c.json({
      user: serializeUser(user),
      warehouses: user.role === "admin" || serializeUser(user).profileComplete ? await getConfiguredWarehouseAddresses(db, user.suiteId) : [],
    });
  });
});

authRoutes.put("/profile", async (c) => {
  let rawBody;
  try {
    rawBody = await c.req.json();
  } catch {
    return c.json({ error: "Invalid JSON payload." }, 400);
  }

  const profileSchema = profileUpdateSchema.extend({
    firstName: z.string().trim().min(1).max(60).optional(),
    lastName: z.string().trim().min(1).max(60).optional(),
  });
  const parsed = profileSchema.safeParse(rawBody);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues?.[0];
    return c.json({ error: firstIssue?.message || "Invalid profile details." }, 400);
  }

  return withDb(c.env, async (db) => {
    const user = await authenticateRequest(c, db);
    const err = requireAuth(c, user);
    if (err) return err;

    const { name, phone, address, firstName, lastName } = parsed.data;
    const cleanName = firstName && lastName
      ? `${firstName} ${lastName}`
      : name;
    if (address.country && address.country.toLowerCase() !== "united kingdom") {
      return c.json({ error: "For now, delivery addresses must be in the United Kingdom." }, 400);
    }
    const cleanAddress = {
      line1: sanitizeText(address.line1, 180),
      line2: sanitizeText(address.line2, 120),
      city: sanitizeText(address.city, 80),
      county: sanitizeText(address.county, 80),
      postcode: sanitizeText(address.postcode, 16).toUpperCase(),
      country: sanitizeText(address.country || "United Kingdom", 60),
    };

    await db.collection("users").updateOne(
      { _id: new ObjectId(user._id) },
      {
        $set: {
          name: sanitizeText(cleanName, 120),
          phone: sanitizeText(phone, 32),
          address: cleanAddress,
          updatedAt: new Date(),
        },
      }
    );

    const updated = await db.collection("users").findOne({ _id: new ObjectId(user._id) });
    return c.json({
      user: serializeUser(updated),
      warehouses: await getConfiguredWarehouseAddresses(db, updated.suiteId),
    });
  });
});

export default authRoutes;
