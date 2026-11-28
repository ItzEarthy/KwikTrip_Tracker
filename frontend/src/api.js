// Small fetch wrapper. The session lives in an httpOnly cookie, so no tokens here.
export const API_BASE = "/api";

export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

export async function api(path, { method = "GET", body, form } = {}) {
  const opts = { method, credentials: "same-origin", headers: {} };
  if (form) {
    opts.body = form;
  } else if (body !== undefined) {
    opts.headers["Content-Type"] = "application/json";
    opts.body = JSON.stringify(body);
  }

  let res;
  try {
    res = await fetch(`${API_BASE}${path}`, opts);
  } catch {
    throw new ApiError("Can't reach the server. Check your connection.", 0);
  }

  let data = null;
  const type = res.headers.get("content-type") || "";
  if (type.includes("application/json")) data = await res.json().catch(() => null);

  if (!res.ok) {
    if (res.status === 401 && path !== "/me" && path !== "/login") {
      window.dispatchEvent(new Event("kt:unauthorized"));
    }
    throw new ApiError(data?.error || `Request failed (${res.status})`, res.status);
  }
  return data;
}

export const photoUrl = (filePath) => `${API_BASE}/uploads/${encodeURIComponent(filePath)}`;

// Store list rarely changes: fetch once per page load and share.
let locationsPromise = null;
export function getLocations() {
  if (!locationsPromise) {
    locationsPromise = api("/locations").catch((e) => {
      locationsPromise = null;
      throw e;
    });
  }
  return locationsPromise;
}

export function storeName(locations, storeNumber) {
  const loc = locations.find((l) => String(l.storeNumber) === String(storeNumber));
  return loc ? loc.name : `Store #${storeNumber}`;
}

export function timeAgo(dateString) {
  if (!dateString) return "";
  const date = new Date(dateString);
  const mins = Math.floor((Date.now() - date) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days === 1) return "yesterday";
  if (days < 7) return `${days} days ago`;
  return date.toLocaleDateString();
}
