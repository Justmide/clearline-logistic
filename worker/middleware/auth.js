import { ObjectId } from "mongodb";
import { getTokenFromRequest, verifyJwt } from "../lib/security.js";

export function serializeUser(userDoc) {
  if (!userDoc) return null;
  return {
    id: String(userDoc._id),
    suiteId: userDoc.suiteId,
    name: userDoc.name,
    email: userDoc.email,
    phone: userDoc.phone,
    role: userDoc.role || "client",
    address: userDoc.address || null,
    profileComplete: Boolean(
      userDoc.name && userDoc.phone && userDoc.address?.line1 && userDoc.address?.city &&
      userDoc.address?.postcode && String(userDoc.address?.country || "").toLowerCase() === "united kingdom"
    ),
    createdAt: userDoc.createdAt,
  };
}

export function isConfiguredAdminEmail(env, email) {
  const clean = String(email || "").trim().toLowerCase();
  if (!clean || !env?.ADMIN_EMAILS) return false;
  const allowed = env.ADMIN_EMAILS.split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  return allowed.includes(clean);
}

export async function authenticateRequest(c, db) {
  const token = getTokenFromRequest(c);
  if (!token) return null;

  const secret = c.env?.JWT_SECRET;
  if (!secret || secret.length < 16) return null;

  const claims = await verifyJwt(token, secret);
  if (!claims || !claims.sub) return null;

  let objectId;
  try {
    objectId = new ObjectId(claims.sub);
  } catch {
    return null;
  }

  const user = await db.collection("users").findOne({ _id: objectId });
  if (!user) return null;
  return user;
}

export function requireAuth(c, user) {
  if (!user) {
    return c.json({ error: "Authentication required. Please sign in." }, 401);
  }
  return null;
}

export function requireCompleteProfile(c, user) {
  if (user?.role !== "admin" && !serializeUser(user)?.profileComplete) {
    return c.json({ error: "Complete your UK delivery profile before using shipping features.", code: "PROFILE_REQUIRED" }, 403);
  }
  return null;
}

export function requireAdmin(c, user) {
  if (!user) {
    return c.json({ error: "Authentication required." }, 401);
  }
  if (user.role !== "admin") {
    return c.json({ error: "Forbidden. Admin privileges required." }, 403);
  }
  return null;
}
