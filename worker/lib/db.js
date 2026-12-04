import { MongoClient } from "mongodb";

export class DbConfigError extends Error {
  constructor(message) {
    super(message);
    this.name = "DbConfigError";
  }
}

let indexesEnsured = false;
const resolvedUriCache = new Map();
const SRV_CACHE_TTL_MS = 5 * 60 * 1000;

async function fetchDnsJson(name, type) {
  const url = `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(name)}&type=${type}`;
  const res = await fetch(url, {
    headers: { Accept: "application/dns-json" },
  });
  if (!res.ok) {
    throw new Error(`DNS-over-HTTPS lookup failed (${res.status}) for ${type} ${name}`);
  }
  return res.json();
}

/**
 * Resolves mongodb+srv:// URIs via Cloudflare DNS-over-HTTPS so Workers (and networks
 * whose local DNS blocks SRV queries) connect reliably using standard mongodb:// seedlists.
 * Always pins the target database path away from MongoDB's default "test" database.
 */
async function resolveMongoUri(uri, dbName) {
  const cached = resolvedUriCache.get(`${uri}|${dbName}`);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.resolved;
  }

  if (!uri.startsWith("mongodb+srv://")) {
    const parsed = new URL(uri.replace(/^mongodb:/, "https:"));
    parsed.pathname = `/${encodeURIComponent(dbName)}`;
    const resolved = parsed.toString().replace(/^https:/, "mongodb:");
    resolvedUriCache.set(`${uri}|${dbName}`, {
      resolved,
      expiresAt: Date.now() + SRV_CACHE_TTL_MS,
    });
    return resolved;
  }

  const parsed = new URL(uri.replace(/^mongodb\+srv:/, "https:"));
  const hostname = parsed.hostname;

  const [srvJson, txtJson] = await Promise.all([
    fetchDnsJson(`_mongodb._tcp.${hostname}`, "SRV"),
    fetchDnsJson(hostname, "TXT").catch(() => ({ Answer: [] })),
  ]);

  const srvAnswers = (srvJson?.Answer || []).filter((a) => a.type === 33 && a.data);
  if (srvAnswers.length === 0) {
    throw new Error(`No SRV records found for MongoDB cluster ${hostname}`);
  }

  const hosts = srvAnswers.map((a) => {
    const parts = String(a.data).trim().split(/\s+/);
    const port = parts[2] || "27017";
    const target = (parts[3] || "").replace(/\.$/, "");
    return `${target}:${port}`;
  });

  const mergedParams = new URLSearchParams();
  for (const ans of txtJson?.Answer || []) {
    if (ans.type === 16 && ans.data) {
      const cleaned = String(ans.data).replace(/^"|"$/g, "");
      const txtParams = new URLSearchParams(cleaned);
      for (const [k, v] of txtParams.entries()) {
        mergedParams.set(k, v);
      }
    }
  }
  for (const [k, v] of parsed.searchParams.entries()) {
    mergedParams.set(k, v);
  }
  if (!mergedParams.has("tls") && !mergedParams.has("ssl")) {
    mergedParams.set("tls", "true");
  }

  const authPart = parsed.username
    ? `${parsed.username}:${parsed.password}@`
    : "";
  const resolved = `mongodb://${authPart}${hosts.join(",")}/${encodeURIComponent(dbName)}?${mergedParams.toString()}`;

  resolvedUriCache.set(`${uri}|${dbName}`, {
    resolved,
    expiresAt: Date.now() + SRV_CACHE_TTL_MS,
  });
  return resolved;
}

async function ensureIndexes(db) {
  if (indexesEnsured) return;
  await Promise.all([
    db.collection("users").createIndex({ email: 1 }, { unique: true }),
    db.collection("users").createIndex({ suiteId: 1 }, { unique: true }),
    db.collection("packages").createIndex({ trackingNo: 1 }, { unique: true }),
    db.collection("packages").createIndex({ userId: 1, createdAt: -1 }),
    db.collection("packages").createIndex({ status: 1, updatedAt: -1 }),
    db.collection("packages").createIndex({ domesticTracking: 1 }),
    db.collection("rateLimits").createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    db.collection("emailLogs").createIndex({ createdAt: -1 }),
  ]);
  indexesEnsured = true;
}

/**
 * Opens a short-lived MongoDB client scoped strictly to the current Worker request.
 * Using a request-scoped connection prevents Cloudflare Workers cross-request I/O socket errors.
 */
export async function withDb(env, callback) {
  const uri = env?.MONGODB_URI;
  if (!uri || uri.includes("<username>") || uri.includes("<cluster>")) {
    throw new DbConfigError(
      "MongoDB is not configured. Set MONGODB_URI in .dev.vars (local) or Wrangler secrets (production)."
    );
  }

  const rawDb = String(env?.MONGODB_DB || "").trim();
  const dbName = !rawDb || rawDb.toLowerCase() === "test" ? "clearline_logistics" : rawDb;
  const resolvedUri = await resolveMongoUri(uri, dbName);

  const client = new MongoClient(resolvedUri, {
    serverSelectionTimeoutMS: 6000,
    connectTimeoutMS: 6000,
    maxPoolSize: 2,
  });

  try {
    await client.connect();
    const db = client.db(dbName);
    await ensureIndexes(db);
    return await callback(db);
  } finally {
    try {
      await client.close();
    } catch {
      // Ignore close errors on already-terminated sockets
    }
  }
}
