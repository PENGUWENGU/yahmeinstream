// Catflix (catflix.mov) source via the site's own engine modules.
//
// Primary engine: assets/www/catflix_next/engine.js (plus BpaIgoJf.js and
// uBIymjUX.js). It is the current Vite chunk the Catflix player uses, lowered
// to Chrome 74 syntax so Android 10/11 WebViews can parse it. The engine lists
// its own sources (Aphrodite, ZCDN, Nesterov, Velora, Vienna, Chase, Tokyo,
// Shibuya) and runSourceScraper({id, media}) returns stream URLs + captions.
// All network calls go through the app's local /api/http proxy, because the
// engine's fetcher contract needs headers and the source hosts need them too.
//
// Fallback engine: assets/www/catflix/KD7yVcPu.js (older build, Aphrodite
// only). It is used only when the current engine fails to start or finds no
// streams, so older devices keep a working path.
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

const pick = (list) => list[Math.floor(Math.random() * list.length)];
const CATFLIX_CONFIG = {
  PROXY_WORKER_DOMAIN: "cainbradylitq.workers.dev",
  WORKER_DOMAIN: "a3cfaabfa-edge.workers.dev",
  VITE_ZCDN_URL: pick([
    "https://zcdn1.cainbradylitq.workers.dev",
    "https://zcdn2.cainbradylitq.workers.dev",
    "https://zcdn3.cainbradylitq.workers.dev",
  ]),
  VITE_PROXY_URL: pick([
    "https://zstream-proxy1.cainbradylitq.workers.dev",
    "https://zstream-proxy2.cainbradylitq.workers.dev",
    "https://zstream-proxy3.cainbradylitq.workers.dev",
  ]),
  VITE_SOURCES_API_URL: "https://edge.catflix.mov",
  VITE_BACKEND_URL: "https://backend.catflix.mov",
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

/**
 * Apply the same host rewrites as the site's worker-origin-rewrite.js:
 *  - aurora.fontaine.lol -> aurora.hls.lol
 *  - the engine's baked zcdn host -> the configured zcdn worker
 *  - retired source/proxy hosts -> the current worker hosts
 */
function rewriteCatflixUrl(raw) {
  let u;
  try {
    u = new URL(String(raw));
  } catch {
    return raw;
  }
  const host = u.hostname.toLowerCase();
  if (host === "aurora.fontaine.lol") {
    u.hostname = "aurora.hls.lol";
    return u.href;
  }
  // The engine asks for https://zcdn.<random>.workers.dev/cdn; the site
  // replaces that origin with its configured zcdn worker.
  if (/^zcdn\.[a-z0-9-]+\.workers\.dev$/.test(host)) {
    try {
      const t = new URL(CATFLIX_CONFIG.VITE_ZCDN_URL);
      u.protocol = t.protocol;
      u.host = t.host;
      return u.href;
    } catch {}
  }
  // Retired domains (old engine / old site builds).
  const retired = /^(zcdn[1-3]?|zstream-proxy[1-3]?|north)\.(?:bluevelvet\.space|funnylookingdoors\.online|spiderswithwebswithhallowness\.online|iamwatchingyou\.site|thepoliterefrigeratorsleepsnexttothedoor\.online)$/.exec(
    host
  );
  if (retired) {
    try {
      const key = /^zcdn/.test(retired[1]) ? "VITE_ZCDN_URL" : "VITE_PROXY_URL";
      const t = new URL(CATFLIX_CONFIG[key]);
      u.protocol = t.protocol;
      u.host = t.host;
      return u.href;
    } catch {}
  }
  // Proxy-account host swap (zcdnN.other-account.workers.dev -> current account).
  const pm = /^(zcdn[1-3]?|zstream-proxy[1-3]?|north)\.([a-z0-9-]+\.workers\.dev)$/.exec(host);
  if (pm && pm[2].toLowerCase() !== CATFLIX_CONFIG.PROXY_WORKER_DOMAIN) {
    if (/^zcdn/.test(pm[1])) {
      try {
        const t = new URL(CATFLIX_CONFIG.VITE_ZCDN_URL);
        u.protocol = t.protocol;
        u.host = t.host;
        return u.href;
      } catch {}
    }
    u.hostname = pm[1] + "." + CATFLIX_CONFIG.PROXY_WORKER_DOMAIN;
    return u.href;
  }
  return u.href;
}

function withCatflixOrigin(url, headers) {
  try {
    const host = new URL(url).hostname.toLowerCase();
    const own =
      host === "catflix.mov" ||
      host.endsWith(".catflix.mov") ||
      /^zcdn[1-3]?\./.test(host) ||
      host.endsWith(".a3cfaabfa-edge.workers.dev");
    if (own) {
      if (!Object.keys(headers).some((k) => k.toLowerCase() === "origin")) {
        headers.Origin = "https://catflix.mov";
      }
      if (!Object.keys(headers).some((k) => k.toLowerCase() === "referer")) {
        headers.Referer = "https://catflix.mov/";
      }
    }
  } catch {}
  return headers;
}

/** Fetcher contract expected by the engine: (url, opts) -> {statusCode, body, headers, finalUrl}. */
async function appFetcher(url, opts = {}) {
  let u = String(url);
  try {
    const U = new URL(u);
    for (const [k, v] of Object.entries(opts.query || {})) U.searchParams.set(k, String(v));
    u = U.href;
  } catch {}
  u = rewriteCatflixUrl(u);
  const headers = withCatflixOrigin(u, { ...(opts.headers || {}) });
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

let newEnginePromise = null;
let oldEnginePromise = null;

async function loadNewEngine() {
  if (!newEnginePromise) {
    newEnginePromise = (async () => {
      globalThis.__CONFIG__ = { ...(globalThis.__CONFIG__ || {}), ...CATFLIX_CONFIG };
      const mod = await import("../catflix_next/engine.js");
      const build = mod.a;
      if (typeof build !== "function") throw new Error("catflix engine export missing");
      return build({ target: "browser", fetcher: appFetcher, proxiedFetcher: appFetcher, externalSources: [] });
    })().catch((e) => {
      newEnginePromise = null;
      throw e;
    });
  }
  return newEnginePromise;
}

async function loadOldEngine() {
  if (!oldEnginePromise) {
    oldEnginePromise = (async () => {
      globalThis.__CONFIG__ = { ...(globalThis.__CONFIG__ || {}), ...CATFLIX_CONFIG };
      const mod = await import("../catflix/KD7yVcPu.js");
      const build = mod.a;
      if (typeof build !== "function") throw new Error("catflix engine export missing");
      return build({ target: "browser", fetcher: appFetcher, externalSources: [] });
    })().catch((e) => {
      oldEnginePromise = null;
      throw e;
    });
  }
  return oldEnginePromise;
}

function providerName(src) {
  const name = String((src && (src.name || src.id)) || "Catflix");
  const clean = name.replace(/[^\x20-\x7E]+/g, " ").replace(/\s+/g, " ").trim();
  return clean || "Catflix";
}

function addStreams(res, provider, out, seen) {
  const captionHeaders = { "user-agent": catflixUserAgent() };
  for (const st of (res && res.stream) || []) {
    const captions = ((st && st.captions) || [])
      .filter(keepCaption)
      .map((c) => ({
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
    const push = (url, label, kind) => {
      if (!url || seen.has(url)) return;
      seen.add(url);
      out.push({ source: "catflix", provider, label, url, headers, captions, kind });
    };
    const isHls = st.type === "hls" || (st.type == null && /\.m3u8(\?|$)/i.test(st.playlist || ""));
    if (st.playlist) {
      push(st.playlist, st.type === "hls" ? "HLS" : st.type || "Stream", isHls ? "hls" : undefined);
    }
    if (st.qualities) {
      for (const [q, v] of Object.entries(st.qualities)) {
        if (v && v.url) {
          const urlKind = isHls || /\.m3u8(\?|$)/i.test(v.url) ? "hls" : undefined;
          push(v.url, q, urlKind);
        }
      }
    }
  }
}

function buildMedia({ type, tmdb, season, episode, title, year, imdbId }) {
  const isTv = type === "tv" || type === "show";
  const media = isTv
    ? {
        tmdbId: Number(tmdb),
        type: "show",
        season: { number: Number(season) },
        episode: { number: Number(episode) },
      }
    : { tmdbId: Number(tmdb), type: "movie" };
  if (title) media.title = String(title);
  if (year) media.year = Number(year);
  if (imdbId) media.imdbId = String(imdbId);
  return media;
}

/** Run one source with a timeout; never rejects. */
function scrapeSource(engine, id, media, timeoutMs) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (result) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(result);
    };
    const timer = setTimeout(() => finish({ ok: false, error: "timeout" }), timeoutMs);
    let p;
    try {
      p = engine.runSourceScraper({ id, media });
    } catch (e) {
      finish({ ok: false, error: String((e && e.message) || e || "failed") });
      return;
    }
    Promise.resolve(p).then(
      (res) => finish({ ok: true, res }),
      (e) => finish({ ok: false, error: String((e && e.message) || e || "failed") })
    );
  });
}

function isNotFoundError(msg) {
  return /not published|found no|returned no|not built|no streams|not found|no playable|not available|404/i.test(
    String(msg || "")
  );
}

async function runNewEngine(engine, media) {
  const all = engine.listSources().filter(
    (s) => s && s.id && (!Array.isArray(s.mediaTypes) || s.mediaTypes.includes(media.type))
  );
  all.sort((a, b) => (Number(b.rank) || 0) - (Number(a.rank) || 0));
  if (!all.length) return { streams: [], errors: [] };

  const results = new Array(all.length);
  const tasks = all.map((src, i) =>
    scrapeSource(engine, src.id, media, 9000).then((r) => {
      results[i] = { src, ...r };
      return r;
    })
  );
  // Wait for all sources, but once the first one succeeds give the rest a
  // short grace period so a slow or dead source never delays playback.
  const allDone = Promise.all(tasks);
  const firstOk = new Promise((resolve) => {
    tasks.forEach((t) => t.then((r) => r.ok && resolve()));
  });
  await Promise.race([allDone, firstOk.then(() => new Promise((r) => setTimeout(r, 900)))]);

  const out = [];
  const seen = new Set();
  const errors = [];
  for (let i = 0; i < results.length; i++) {
    const r = results[i];
    if (!r) continue; // still pending; ignore
    const src = r.src;
    if (!r.ok) {
      errors.push(String(r.error || "failed"));
      continue;
    }
    const before = out.length;
    addStreams(r.res, providerName(src), out, seen);
    if (out.length === before && !(r.res && r.res.stream && r.res.stream.length)) {
      errors.push("no streams");
    }
  }
  return { streams: out, errors };
}

async function runOldEngine(media) {
  const out = [];
  const seen = new Set();
  let error = "";
  try {
    const engine = await loadOldEngine();
    const res = await engine.runSourceScraper({ id: "aphrodite", media });
    addStreams(res, "Aphrodite", out, seen);
  } catch (e) {
    error = String((e && e.message) || e || "failed");
  }
  return { streams: out, errors: error ? [error] : [] };
}

function collectSubtitles(streams) {
  const subtitles = [];
  for (const s of streams) {
    for (const c of s.captions || []) {
      if (!subtitles.some((x) => x.file === c.file)) {
        subtitles.push({ label: c.label, file: c.file, language: c.language, headers: c.headers });
      }
    }
  }
  return subtitles;
}

/**
 * Resolve Catflix sources for a TMDB movie or TV episode.
 * @param {{type:"movie"|"tv", tmdb:number, season?:number, episode?:number, title?:string, year?:number, imdbId?:string}} media
 * @returns {Promise<{streams:Array, subtitles:Array}>}
 */
export async function catflixSources({ type, tmdb, season, episode, title, year, imdbId }) {
  const media = buildMedia({ type, tmdb, season, episode, title, year, imdbId });
  let result = { streams: [], errors: [] };
  let engineError = "";

  try {
    const engine = await loadNewEngine();
    result = await runNewEngine(engine, media);
  } catch (e) {
    engineError = String((e && e.message) || e || "failed");
  }

  // Keep a fallback path: if the current engine failed or found nothing, ask
  // the older Aphrodite engine before giving up.
  if (!result.streams.length) {
    const old = await runOldEngine(media);
    if (old.streams.length) {
      result = { streams: old.streams, subtitles: collectSubtitles(old.streams), errors: [] };
    } else {
      result.errors = [...result.errors, ...old.errors, ...(engineError ? [engineError] : [])];
    }
  }

  if (result.streams.length) {
    return { streams: result.streams, subtitles: collectSubtitles(result.streams) };
  }

  const errors = (result.errors || []).filter(Boolean);
  if (/unexpected token|syntaxerror/i.test(engineError)) {
    throw new Error("Catflix engine could not start on this device");
  }
  // If any source answered that it has no stream for this title, show the same
  // message the app always used for titles Catflix does not carry.
  if (errors.some(isNotFoundError)) throw new Error("Not available on Catflix");
  throw new Error(errors[0] || "No Catflix streams");
}
