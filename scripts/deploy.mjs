import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

const args = new Set(process.argv.slice(2));
const secretsOnly = args.has("--secrets-only");
const dryRun = args.has("--dry-run");

function parseEnvFile(filePath) {
  const raw = fs.readFileSync(filePath, "utf8");
  const result = {};
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    let val = trimmed.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (key && val) {
      result[key] = val;
    }
  }
  return result;
}

function readTomlVarKeys(tomlPath) {
  if (!fs.existsSync(tomlPath)) return new Set();
  const raw = fs.readFileSync(tomlPath, "utf8");
  const varsSectionMatch = raw.match(/\[vars\]([\s\S]*?)(\n\[|$)/);
  if (!varsSectionMatch) return new Set();
  const keys = new Set();
  for (const line of varsSectionMatch[1].split(/\r?\n/)) {
    const m = line.trim().match(/^([A-Za-z0-9_]+)\s*=/);
    if (m) keys.add(m[1]);
  }
  return keys;
}

function runCommand(cmd, cmdArgs, input = undefined) {
  const res = spawnSync(cmd, cmdArgs, {
    stdio: input !== undefined ? ["pipe", "inherit", "inherit"] : "inherit",
    input,
    shell: process.platform === "win32",
  });
  if (res.status !== 0) {
    process.exit(res.status || 1);
  }
}

const root = process.cwd();
const devVarsPath = path.join(root, ".dev.vars");
const envPath = path.join(root, ".env");
const sourceFile = fs.existsSync(devVarsPath)
  ? devVarsPath
  : fs.existsSync(envPath)
    ? envPath
    : null;

if (!sourceFile) {
  console.error("Missing .dev.vars (or .env). Copy .dev.vars.example to .dev.vars first.");
  process.exit(1);
}

const parsedVars = parseEnvFile(sourceFile);
const tomlVarKeys = readTomlVarKeys(path.join(root, "wrangler.toml"));

// Validate required secrets before deploying
const placeholders = [];
for (const reqKey of ["MONGODB_URI", "JWT_SECRET"]) {
  const val = parsedVars[reqKey] || "";
  if (
    !val ||
    val.includes("<username>") ||
    val.includes("<cluster>") ||
    val.includes("replace-with") ||
    val.length < 16
  ) {
    placeholders.push(reqKey);
  }
}

if (placeholders.length > 0) {
  console.error(
    `Cannot deploy/push secrets: update ${placeholders.join(", ")} in ${path.basename(sourceFile)} with real values first.`
  );
  process.exit(1);
}

// Exclude keys already defined in wrangler.toml [vars] to prevent Wrangler collision errors
const secretsToPush = {};
for (const [key, val] of Object.entries(parsedVars)) {
  if (!tomlVarKeys.has(key)) {
    secretsToPush[key] = val;
  }
}

const secretKeys = Object.keys(secretsToPush);
console.log(
  `Prepared ${secretKeys.length} secret(s) from ${path.basename(sourceFile)}: ${secretKeys.join(", ")}`
);

if (dryRun) {
  console.log("Dry run complete — no build, deploy, or secret upload executed.");
  process.exit(0);
}

if (!secretsOnly) {
  console.log("1/3 Building frontend PWA (vite build)...");
  runCommand("npm", ["run", "build"]);

  console.log("2/3 Deploying Worker + static assets (wrangler deploy)...");
  runCommand("npx", ["wrangler", "deploy"]);
}

console.log(
  `${secretsOnly ? "1/1" : "3/3"} Pushing secrets to Cloudflare Worker (wrangler secret bulk)...`
);
runCommand("npx", ["wrangler", "secret", "bulk"], JSON.stringify(secretsToPush));

console.log("Deployment and secret sync complete.");
