// Network helpers for the ZStream web app.
// Every remote request goes through the local app server (/api/http), which
// adds the headers we pass and skips browser CORS limits. The same endpoints
// exist in the Android LocalServer and in tools/dev_server.mjs.
export const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

/** Random per-process token from the Android bridge; empty on the web dev server. */
export function proxyToken() {
  try {
    const b = window.YahStreamDevice || window.ZStreamDevice;
    return b && typeof b.proxyToken === "function" ? String(b.proxyToken() || "") : "";
  } catch {
    return "";
  }
}

function localHeaders() {
  const token = proxyToken();
  return token ? { "x-yahstream-token": token } : {};
}

/** POST /api/http -> {status, headers, body, finalUrl} (or {error}). */
export async function httpRequest({ url, method = "GET", headers, body }) {
  const res = await fetch("/api/http", {
    method: "POST",
    headers: { "content-type": "application/json", ...localHeaders() },
    body: JSON.stringify({ url, method, headers: headers || {}, body }),
  });
  if (!res.ok) throw new Error(`proxy HTTP ${res.status}`);
  const data = await res.json();
  if (data.error) throw new Error(String(data.error));
  return data;
}

/** GET/POST a URL and return its body text. Throws on non-2xx. */
export async function httpText(url, opts = {}) {
  const data = await httpRequest({ ...opts, url });
  if (data.status < 200 || data.status >= 300) {
    throw new Error(`HTTP ${data.status} for ${url}`);
  }
  return data.body;
}

/** GET a URL and parse JSON. */
export async function httpJson(url, opts = {}) {
  const text = await httpText(url, opts);
  return JSON.parse(text);
}

/**
 * Register request headers (and the wanted audio language) for the media proxy.
 * The proxy uses `audio` to keep only that audio track in multi-audio MPEG-TS.
 */
export async function registerHlsHeaders(headers, audio) {
  const h = headers && typeof headers === "object" ? headers : {};
  const a = typeof audio === "string" ? audio : "";
  if (!Object.keys(h).length && !a) return "";
  const res = await fetch("/api/hls-register", {
    method: "POST",
    headers: { "content-type": "application/json", ...localHeaders() },
    body: JSON.stringify({ headers: h, audio: a }),
  });
  if (!res.ok) throw new Error(`hls register HTTP ${res.status}`);
  const data = await res.json();
  return data.id || "";
}

function b64url(s) {
  const bytes = new TextEncoder().encode(s);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Build the local proxy URL for an HLS playlist or segment. */
export async function proxiedUrl(url, headers, audio) {
  const id = await registerHlsHeaders(headers, audio);
  const token = proxyToken();
  return `/hls?id=${encodeURIComponent(id)}&u=${b64url(url)}${token ? `&t=${encodeURIComponent(token)}` : ""}`;
}

/**
 * Audio languages inside a stream, read by the local proxy: MPEG-TS audio
 * tracks ({kind:"ts", tracks:[{code, raw}], selected}) or HLS audio renditions.
 */
export async function streamAudioInfo(url, headers, audio) {
  try {
    const res = await fetch("/api/hls-audio", {
      method: "POST",
      headers: { "content-type": "application/json", ...localHeaders() },
      body: JSON.stringify({ url, headers: headers || {}, audio: audio || "" }),
    });
    if (!res.ok) return { kind: "none", tracks: [] };
    const data = await res.json();
    return data && typeof data === "object" ? data : { kind: "none", tracks: [] };
  } catch {
    return { kind: "none", tracks: [] };
  }
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
