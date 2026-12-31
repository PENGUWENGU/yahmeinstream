// Shared helpers for the account service adapters (Catflix, MeowTV).
import { httpRequest } from "./api.js";

export class AccountError extends Error {
  constructor(message, status) {
    super(message);
    this.name = "AccountError";
    this.status = status || 0;
  }
}

export function serverMessage(body) {
  try {
    const j = JSON.parse(body);
    return String((j && (j.message || j.error || j.detail)) || "");
  } catch {
    return String(body || "");
  }
}

export function friendlyError(status, body, opts = {}) {
  const raw = serverMessage(body);
  const low = raw.toLowerCase();
  if (status === 401) return "Wrong username or password, or the sign-in expired.";
  if (status === 403) return "This account is not allowed to sign in: " + (raw || "forbidden");
  // Only signup calls should turn a conflict into a username message; other endpoints
  // can also answer 409 or say "already" for unrelated reasons.
  if (opts.nameTaken && (status === 409 || /taken|already|exists/i.test(low))) return "That name is already taken. Pick another one.";
  if (status === 429) return "Too many attempts. Wait a minute and try again.";
  if (status >= 500) return "The account server had a problem. Try again in a moment.";
  if (status === 400 && raw && !/invalid request body/i.test(raw)) return raw;
  if (raw && !/invalid request body/i.test(raw) && raw.length < 120) return raw;
  return `The account server answered with error ${status}.`;
}

/**
 * Call one account endpoint through the local /api/http proxy.
 * Returns parsed JSON. Throws AccountError on a bad status or network error.
 */
export async function serviceCall(base, path, { method = "GET", body, token, parse = true, nameTaken = false } = {}) {
  const headers = { Accept: "application/json" };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (token) headers.Authorization = `Bearer ${token}`;
  let res;
  try {
    res = await httpRequest({
      url: String(base || "").replace(/\/+$/, "") + path,
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new AccountError("Could not reach the account server. Check your internet connection.", 0);
  }
  if (res.status < 200 || res.status >= 300) {
    throw new AccountError(friendlyError(res.status, res.body || "", { nameTaken }), res.status);
  }
  if (!parse) return null;
  if (!res.body) return null;
  try {
    return JSON.parse(res.body);
  } catch {
    return null;
  }
}

/** Encode a string as base64 (UTF-8 safe) for btoa-style payloads. */
export function b64encode(str) {
  const bytes = new TextEncoder().encode(String(str));
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}
