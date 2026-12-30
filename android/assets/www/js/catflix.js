// Catflix (catflix.mov) source via the site's own engine module.
//
// The embedded engine (assets/www/catflix/KD7yVcPu.js, plus its two imports)
// is the same Vite chunk the Catflix player uses. The chunks are lowered to
// Chrome 74 syntax so Android 10/11 WebViews can parse them. Two runtime
// helpers used by BpaIgoJf.js have small polyfills below.
// KO() builds the engine and runSourceScraper({id:"aphrodite", media}) returns
// stream URLs + captions. All network calls go through the app's local
// /api/http proxy, because the engine's fetcher contract needs headers and
// the source hosts need them too.
import { httpRequest } from "./api.js";

// ---------------------------------------------------------------------------
// Polyfills for old Android WebViews (Chromium < 85 / < 98) used by the engine
// helper chunks: structuredClone and String.prototype.replaceAll.
// ---------------------------------------------------------------------------

function polyfillStructuredClone() {
  if (typeof globalThis.structuredClone === "function") return;
  const clone = (value, seen) => {
    if (value === null || typeof value !== "object") return value;
    if (value instanceof Date) return new Date(value.getTime());
    if (value instanceof RegExp) return new RegExp(value.source, value.flags);
    if (seen.has(value)) return seen.get(value);
    if (value instanceof ArrayBuffer) return value.slice(0);
    if (value instanceof DataView) {
      return new DataView(value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength));
    }
    if (ArrayBuffer.isView(value)) return new value.constructor(value);
    if (Array.isArray(value)) {
      const out = [];
      seen.set(value, out);
      for (const item of value) out.push(clone(item, seen));
      return out;
    }
    if (value instanceof Map) {
      const out = new Map();
      seen.set(value, out);
      value.forEach((v, k) => out.set(clone(k, seen), clone(v, seen)));
      return out;
    }
    if (value instanceof Set) {
      const out = new Set();
      seen.set(value, out);
      value.forEach((v) => out.add(clone(v, seen)));
      return out;
    }
    const out = {};
    seen.set(value, out);
    for (const key of Object.keys(value)) out[key] = clone(value[key], seen);
    return out;
  };
  globalThis.structuredClone = (value) => clone(value, new Map());
}

function polyfillReplaceAll() {
  if (typeof String.prototype.replaceAll === "function") return;
  String.prototype.replaceAll = function (search, replacement) {
    if (search instanceof RegExp) {
      if (!search.global) throw new TypeError("replaceAll must be called with a global RegExp");
      return this.replace(search, replacement);
    }
    const escaped = String(search).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return this.replace(new RegExp(escaped, "g"), replacement);
  };
}

polyfillStructuredClone();
polyfillReplaceAll();

const CATFLIX_CONFIG = {
  VITE_SOURCES_API_URL: "https://edge.catflix.mov",
  VITE_BACKEND_URL: "https://backend.catflix.mov",
  VITE_ZCDN_URL: "https://zcdn1.cainbradylitq.workers.dev",
};

// cdn.hls.lol returns 403 (which the engine reports as "not published") for the
// app proxy's desktop Chrome User-Agent. Send the real Android WebView UA when
// available, with an Android Chrome fallback.
const CATFLIX_FALLBACK_UA =
  "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";

function catflixUserAgent() {
  const nav =
    typeof navigator !== "undefined" && navigator && typeof navigator.userAgent === "string"
      ? navigator.userAgent
      : "";
  return /Android/i.test(nav) ? nav : CATFLIX_FALLBACK_UA;
}

// The app only needs English subtitles.
const KEEP_CAPTION_LANGS = new Set(["en"]);
const keepCaption = (c) =>
  KEEP_CAPTION_LANGS.has(
    String((c && c.language) || "")
      .toLowerCase()
      .split(/[-_]/)[0]
  );

let enginePromise = null;

/** Fetcher contract expected by the engine: (url, opts) -> {statusCode, body, headers, finalUrl}. */
async function appFetcher(url, opts = {}) {
  let u = String(url);
  try {
    const U = new URL(u);
    for (const [k, v] of Object.entries(opts.query || {})) U.searchParams.set(k, String(v));
    u = U.href;
  } catch {}
  const headers = { ...(opts.headers || {}) };
  if (!Object.keys(headers).some((k) => k.toLowerCase() === "user-agent")) {
    headers["user-agent"] = catflixUserAgent();
  }
  let body = opts.body;
  const isRaw =
    body instanceof ArrayBuffer ||
    ArrayBuffer.isView(body) ||
    body instanceof URLSearchParams ||
    (typeof FormData !== "undefined" && body instanceof FormData);
  if (body && typeof body === "object" && !isRaw) {
    body = JSON.stringify(body);
    if (!Object.keys(headers).some((k) => k.toLowerCase() === "content-type")) {
      headers["content-type"] = "application/json";
    }
  }
  const data = await httpRequest({ url: u, method: opts.method || "GET", headers, body });
  let parsed = data.body;
  try {
    parsed = JSON.parse(data.body);
  } catch {}
  return {
    statusCode: data.status,
    body: parsed,
    headers: data.headers || {},
    finalUrl: data.finalUrl || u,
  };
}

async function loadEngine() {
  if (!enginePromise) {
    enginePromise = (async () => {
      globalThis.__CONFIG__ = { ...(globalThis.__CONFIG__ || {}), ...CATFLIX_CONFIG };
      const mod = await import("../catflix/KD7yVcPu.js");
      const KO = mod.a;
      if (typeof KO !== "function") throw new Error("catflix engine export missing");
      return KO({ target: "browser", fetcher: appFetcher, externalSources: [] });
    })().catch((e) => {
      enginePromise = null;
      throw e;
    });
  }
  return enginePromise;
}

function normalizeStreams(res) {
  const out = [];
  const captionHeaders = { "user-agent": catflixUserAgent() };
  for (const st of (res && res.stream) || []) {
    const captions = ((st && st.captions) || []).filter(keepCaption).map((c) => ({
      label: c.display || c.language || "Subtitle",
      file: c.url,
      language: String(c.language || "").toLowerCase().split(/[-_]/)[0],
      headers: { ...captionHeaders },
    }));
    // The Catflix CDN checks Origin/Referer (otherwise it serves an HTML page)
    // and the app proxy UA is blocked, so pass the mobile UA with the stream.
    const headers = {
      Origin: "https://catflix.mov",
      Referer: "https://catflix.mov/",
      "User-Agent": catflixUserAgent(),
      ...((st && st.headers) || {}),
    };
    const isHls = st.type === "hls" || (st.type == null && /\.m3u8(\?|$)/i.test(st.playlist || ""));
    if (st.playlist) {
      out.push({
        source: "catflix",
        provider: "Aphrodite",
        label: st.type === "hls" ? "HLS" : st.type || "Stream",
        url: st.playlist,
        headers,
        captions,
        kind: isHls ? "hls" : undefined,
      });
    }
    if (st.qualities) {
      for (const [q, v] of Object.entries(st.qualities)) {
        if (v && v.url) {
          out.push({
            source: "catflix",
            provider: "Aphrodite",
            label: q,
            url: v.url,
            headers,
            captions,
            kind: isHls || /\.m3u8(\?|$)/i.test(v.url) ? "hls" : undefined,
          });
        }
      }
    }
  }
  return out;
}

/**
 * Resolve Catflix sources for a TMDB movie or TV episode.
 * @param {{type:"movie"|"tv", tmdb:number, season?:number, episode?:number}} media
 * @returns {Promise<{streams:Array, subtitles:Array}>}
 */
export async function catflixSources({ type, tmdb, season, episode }) {
  const engine = await loadEngine();
  const media =
    type === "tv" || type === "show"
      ? {
          tmdbId: Number(tmdb),
          type: "show",
          season: { number: Number(season) },
          episode: { number: Number(episode) },
        }
      : { tmdbId: Number(tmdb), type: "movie" };
  let res;
  try {
    res = await engine.runSourceScraper({ id: "aphrodite", media });
  } catch (e) {
    const msg = String((e && e.message) || e || "");
    // Aphrodite answers 404 {"found":false} for titles it does not carry.
    if (/not published/i.test(msg)) throw new Error("Not available on Catflix");
    if (/unexpected token|syntaxerror/i.test(msg)) throw new Error("Catflix engine could not start on this device");
    throw e;
  }
  const streams = normalizeStreams(res);
  const subtitles = [];
  for (const s of streams) {
    for (const c of s.captions) {
      if (!subtitles.some((x) => x.file === c.file)) {
        subtitles.push({ label: c.label, file: c.file, language: c.language, headers: c.headers });
      }
    }
  }
  return { streams, subtitles };
}
