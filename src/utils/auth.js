import { apiFetch } from "./api";
import { getWarehouseAddresses } from "./warehouses";

// Non-sensitive cached session metadata in sessionStorage for instant UI hydration;
// actual authentication is enforced server-side via HttpOnly JWT cookie.
const SESSION_CACHE_KEY = "clearline_user_cache";

function broadcastAuth(user) {
  if (typeof window === "undefined") return;
  if (user) {
    sessionStorage.setItem(SESSION_CACHE_KEY, JSON.stringify(user));
  } else {
    sessionStorage.removeItem(SESSION_CACHE_KEY);
  }
  window.dispatchEvent(new CustomEvent("clearline:auth-change", { detail: user || null }));
}

export function getCurrentUser() {
  if (typeof window === "undefined") return null;
  try {
    const raw = sessionStorage.getItem(SESSION_CACHE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export async function refreshSession() {
  try {
    const data = await apiFetch("/api/auth/me");
    broadcastAuth(data.user);
    return data;
  } catch {
    broadcastAuth(null);
    return null;
  }
}

export async function registerUser(payload) {
  const data = await apiFetch("/api/auth/register", {
    method: "POST",
    body: JSON.stringify(payload),
  });
  broadcastAuth(data.user);
  return data;
}

export async function loginUser(identifier, password) {
  const data = await apiFetch("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ identifier, password }),
  });
  broadcastAuth(data.user);
  return data;
}

export async function updateProfile(payload) {
  const data = await apiFetch("/api/auth/profile", {
    method: "PUT",
    body: JSON.stringify(payload),
  });
  broadcastAuth(data.user);
  return data;
}

export async function logoutUser() {
  try {
    await apiFetch("/api/auth/logout", { method: "POST" });
  } catch {
    // Clear local state regardless
  }
  broadcastAuth(null);
}

export function getChinaWarehouseAddress(suiteId = "CL-UK-0000", channel = "air") {
  const warehouses = getWarehouseAddresses(suiteId);
  return channel === "sea" ? warehouses.sea : warehouses.air;
}
