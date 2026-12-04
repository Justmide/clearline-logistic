// Centralized API helper for ClearLine Express Worker backend

const API_BASE = (import.meta.env.VITE_API_URL || "").replace(/\/$/, "");

export class ApiError extends Error {
  constructor(message, status, code) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

export async function apiFetch(path, options = {}) {
  const url = `${API_BASE}${path}`;
  const isFormData = options.body instanceof FormData;

  const headers = new Headers(options.headers || {});
  if (!isFormData && options.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const res = await fetch(url, {
    ...options,
    headers,
    credentials: "include",
  });

  const contentType = res.headers.get("Content-Type") || "";
  const isJson = contentType.includes("application/json");
  const data = isJson ? await res.json().catch(() => ({})) : null;

  if (!res.ok) {
    throw new ApiError(
      data?.error || `Request failed (${res.status})`,
      res.status,
      data?.code
    );
  }

  return data;
}

export function getUploadUrl(uploadId) {
  if (!uploadId) return "";
  return `${API_BASE}/api/packages/uploads/${encodeURIComponent(uploadId)}`;
}

// Lookup UK postcode via free postcodes.io API to auto-populate city & county
export async function lookupUkPostcode(postcode) {
  const clean = String(postcode || "").trim().replace(/\s+/g, "");
  if (clean.length < 4) {
    throw new Error("Enter a valid UK postcode first.");
  }
  const res = await fetch(`https://api.postcodes.io/postcodes/${encodeURIComponent(clean)}`);
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.result) {
    throw new Error("Postcode not found. Please enter city manually.");
  }
  return {
    postcode: data.result.postcode,
    city: data.result.post_town || data.result.admin_district || "",
    county: data.result.admin_county || data.result.region || "",
    country: "United Kingdom",
  };
}
