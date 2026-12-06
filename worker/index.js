import { Hono } from "hono";
import { cors } from "hono/cors";
import { DbConfigError, withDb } from "./lib/db.js";
import { getConfiguredWarehouseAddresses } from "./lib/warehouses.js";
import { authenticateRequest, requireAuth, requireCompleteProfile } from "./middleware/auth.js";
import authRoutes from "./routes/auth.js";
import packageRoutes from "./routes/packages.js";
import adminRoutes from "./routes/admin.js";

const app = new Hono();

// Strict security headers on every response
app.use("*", async (c, next) => {
  await next();
  c.header("X-Content-Type-Options", "nosniff");
  c.header("X-Frame-Options", "DENY");
  c.header("Referrer-Policy", "strict-origin-when-cross-origin");
  c.header("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
});

// Strict origin-checked CORS for API calls (no wildcard with credentials)
app.use("/api/*", async (c, next) => {
  const origin = c.req.header("Origin");
  const requestOrigin = new URL(c.req.url).origin;
  const allowedOrigins = new Set([
    requestOrigin,
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:8787",
    "http://127.0.0.1:8787",
  ]);
  if (c.env?.CORS_ORIGIN) {
    for (const o of c.env.CORS_ORIGIN.split(",")) {
      const trimmed = o.trim();
      if (trimmed) allowedOrigins.add(trimmed);
    }
  }

  if (origin && allowedOrigins.has(origin)) {
    const middleware = cors({
      origin,
      credentials: true,
      allowMethods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
      allowHeaders: ["Content-Type", "Authorization"],
    });
    return middleware(c, next);
  }
  const method = c.req.method.toUpperCase();
  if (origin && !["GET", "HEAD", "OPTIONS"].includes(method)) {
    return c.json({ error: "Origin not allowed." }, 403);
  }
  return next();
});

// Global API error handler
app.onError((err, c) => {
  if (err instanceof DbConfigError) {
    console.error("[Worker DB Configuration]", err.message);
    return c.json({ error: "The service is temporarily unavailable. Please try again shortly.", code: "SERVICE_UNAVAILABLE" }, 503);
  }
  if (["MongoServerSelectionError", "MongoNetworkError", "MongoNetworkTimeoutError"].includes(err?.name)) {
    console.error("[Worker DB Unavailable]", err?.name, err?.message || "No connection details provided.");
    return c.json(
      { error: "The service is temporarily unavailable. Please try again shortly.", code: "SERVICE_UNAVAILABLE" },
      503
    );
  }
  console.error("[Worker API Error]", err?.message || err);
  return c.json({ error: "Internal server error. Please try again." }, 500);
});

app.get("/api/health", (c) => {
  const hasMongo = Boolean(
    c.env?.MONGODB_URI && !c.env.MONGODB_URI.includes("<username>")
  );
  const hasJwt = Boolean(c.env?.JWT_SECRET && c.env.JWT_SECRET.length >= 16);
  return c.json({
    ok: true,
    service: "clearline-logistic-worker",
    mongoConfigured: hasMongo,
    jwtConfigured: hasJwt,
    emailConfigured: Boolean(c.env?.RESEND_API_KEY),
    timestamp: new Date().toISOString(),
  });
});

app.get("/api/warehouses/:suiteId", async (c) => {
  return withDb(c.env, async (db) => {
    const user = await authenticateRequest(c, db);
    const authErr = requireAuth(c, user);
    if (authErr) return authErr;
    const profileErr = requireCompleteProfile(c, user);
    if (profileErr) return profileErr;
    const suiteId = c.req.param("suiteId");
    if (user.role !== "admin" && suiteId !== user.suiteId) return c.json({ error: "Forbidden." }, 403);
    return c.json({ warehouses: await getConfiguredWarehouseAddresses(db, user.role === "admin" ? suiteId : user.suiteId) });
  });
});

app.route("/api/auth", authRoutes);
app.route("/api/packages", packageRoutes);
app.route("/api/admin", adminRoutes);

app.all("/api/*", (c) => {
  return c.json({ error: "API endpoint not found." }, 404);
});

// Fallback to Cloudflare Workers Static Assets when deployed with [assets]
app.all("*", async (c) => {
  if (c.env?.ASSETS) {
    return c.env.ASSETS.fetch(c.req.raw);
  }
  return c.json({ error: "Not found" }, 404);
});

export default app;
