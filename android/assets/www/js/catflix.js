// Catflix (catflix.mov) source via the site's own engine modules.
//
// Primary engine: assets/www/catflix_next/engine.js (plus BpaIgoJf.js and
// uBIymjUX.js). It is the current Vite chunk the Catflix player uses, lowered
// to Chrome 74 syntax so Android 10/11 WebViews can parse it. The engine lists
// its own sources (Aphrodite, ZCDN, Nesterov, Velora, Vienna, Chase, Tokyo,
// Shibuya) and runSourceScraper({id, media}) returns stream URLs, captions and
// embedded players. Each embedded player (for example Nesterov's Moscow or
// Velora's Yoru) is then asked for its stream with runEmbedScraper({id, url}),
// the same way the Catflix site does it. All network calls go through the
// app's local /api/http proxy, because the engine's fetcher contract needs
// headers and the source hosts need them too.
//
// Fallback engine: assets/www/catflix/KD7yVcPu.js (older build, Aphrodite
// only). It is used only when the current engine fails to start or finds no
// streams, so older devices keep a working path.
//
// catflixSources() also returns a provider list with the state of every source
// (ok, stream count, or error) so the Sources sheet can color each source.
//
// Backend sources: the current site also lists sources from
// https://edge.catflix.mov (Siamese, Pixiebob, Chausie, Peterbald, Bombay,
// Singapura, Cymric, Nova). That API needs a Cap verification pass. The site's
// Cap solver is bundled in catflix_next/ (cap.js and its wasm files); it runs
// through the app proxy, and then /sources and /sources/<name> give HLS streams.
import { httpRequest } from "./api.js";

// ---------------------------------------------------------------------------
// Polyfills for old Android WebViews (Chromium < 85 / < 98) used by the engine
// helper chunks: structuredClone and String.prototype.replaceAll.
// ---------------------------------------------------------------------------

// Older WebViews do not have globalThis (Chrome < 71).
const G = typeof globalThis !== "undefined" ? globalThis : typeof window !== "undefined" ? window : self;

function polyfillStructuredClone() {
  if (typeof G.structuredClone === "function") return;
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
  G.structuredClone = (value) => clone(value, new Map());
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

// ---------------------------------------------------------------------------
// Catflix backend sources (edge.catflix.mov).
//
// The current Catflix site gets its source list from edge.catflix.mov. That
// API needs an x-cap-pass token, which the site's Cap proof-of-work solver
// makes. The solver and its wasm files are bundled in catflix_next/. Each
// listed source answers /sources/<name>?tmdb=...&type=... with HLS streams.
// ---------------------------------------------------------------------------

const SOURCES_API = "https://edge.catflix.mov";
const CAP_SITE_KEY = "bf90841f73";
const BACKEND_PREFIX = "backend:";
const BACKEND_LIST_TIMEOUT_MS = 15000;
const BACKEND_SOURCE_TIMEOUT_MS = 8000;
const CAP_CACHE_MARGIN_MS = 60 * 1000;
const CAP_SOLVE_TIMEOUT_MS = 20000;
const BACKEND_LIST_TTL_MS = 10 * 60 * 1000;

let capScriptPromise = null;
let capPassCache = null;
let capSolvePromise = null;
let backendListCache = null;

function capAssetUrl(name) {
  return new URL(`../catflix_next/${name}`, import.meta.url).href;
}

function plainHeaders(h) {
  const out = {};
  if (!h) return out;
  try {
    if (typeof Headers !== "undefined" && h instanceof Headers) h.forEach((v, k) => (out[k] = v));
    else if (Array.isArray(h)) for (const [k, v] of h) out[k] = v;
    else Object.assign(out, h);
  } catch {}
  return out;
}

function catflixSiteHeaders() {
  return {
    "user-agent": catflixUserAgent(),
    origin: "https://catflix.mov",
    referer: "https://catflix.mov/",
  };
}

// Cap solver requests go through the app proxy too (the API has no CORS for
// the app origin). The solver wants a fetch-like response.
async function capProxyFetch(url, init = {}) {
  const data = await httpRequest({
    url: String(url),
    method: (init && init.method) || "GET",
    headers: { ...catflixSiteHeaders(), ...plainHeaders(init && init.headers) },
    body: init && init.body != null ? String(init.body) : undefined,
  });
  const text = String(data && data.body != null ? data.body : "");
  const status = Number(data && data.status) || 0;
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: (data && data.headers) || {},
    text: async () => text,
    json: async () => JSON.parse(text || "null"),
  };
}

function loadCapScript() {
  if (typeof window !== "undefined" && typeof window.Cap === "function") return Promise.resolve(window.Cap);
  if (capScriptPromise) return capScriptPromise;
  capScriptPromise = new Promise((resolve, reject) => {
    try {
      window.CAP_CUSTOM_WASM_URL = capAssetUrl("cap-sha.wasm");
      window.CAP_CUSTOM_HASHWX_URL = capAssetUrl("cap-hashwx.wasm");
      window.CAP_PAKO_URL = capAssetUrl("cap-pako.js");
      window.CAP_DISABLE_WIDGET_REF = true;
      window.CAP_DISABLE_HAPTICS = true;
      window.CAP_SILENT = true;
      window.CAP_CUSTOM_FETCH = capProxyFetch;
    } catch {}
    const s = document.createElement("script");
    s.src = capAssetUrl("cap.js");
    s.async = true;
    s.onload = () => (typeof window.Cap === "function" ? resolve(window.Cap) : reject(new Error("verification library is missing")));
    s.onerror = () => reject(new Error("verification library did not load"));
    document.head.appendChild(s);
  }).catch((e) => {
    capScriptPromise = null;
    throw e;
  });
  return capScriptPromise;
}

async function solveCapPass() {
  const Cap = await loadCapScript();
  const cap = new Cap({ apiEndpoint: `${SOURCES_API}/cap/${CAP_SITE_KEY}/` });
  let timer = 0;
  let solved;
  try {
    solved = await Promise.race([
      cap.solve(),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error("verification timed out")), CAP_SOLVE_TIMEOUT_MS);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
  const token = solved && solved.token;
  if (typeof token !== "string" || !token) throw new Error("verification failed");
  const data = await httpRequest({
    url: `${SOURCES_API}/cap/pass`,
    method: "POST",
    headers: { "content-type": "application/json", ...catflixSiteHeaders() },
    body: JSON.stringify({ token }),
  });
  let body = null;
  try {
    body = JSON.parse(data.body);
  } catch {}
  if (!(data.status >= 200 && data.status < 300) || !body || typeof body.pass !== "string") {
    throw new Error(`verification failed (HTTP ${data.status})`);
  }
  const ttl = Number(body.ttl) > 0 ? Number(body.ttl) : 120;
  capPassCache = { value: body.pass, until: Date.now() + ttl * 1000 };
  return body.pass;
}

async function getCapPass(force = false) {
  if (!force && capPassCache && capPassCache.until - CAP_CACHE_MARGIN_MS > Date.now()) return capPassCache.value;
  if (!capSolvePromise) {
    capSolvePromise = solveCapPass().finally(() => {
      capSolvePromise = null;
    });
  }
  return capSolvePromise;
}

async function capRequest(path, force = false) {
  const call = (pass) =>
    httpRequest({
      url: `${SOURCES_API}${path}`,
      method: "GET",
      headers: { "x-cap-pass": pass, accept: "application/json", ...catflixSiteHeaders() },
    });
  let data = await call(await getCapPass(force));
  if (data && data.status === 401) {
    // The pass may have expired early: ask once for a new one.
    capPassCache = null;
    data = await call(await getCapPass(true));
  }
  return data;
}

function backendDisplayName(name) {
  const s = String(name || "");
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : "Catflix";
}

async function backendSourcesList() {
  if (backendListCache && Date.now() - backendListCache.at < BACKEND_LIST_TTL_MS) return backendListCache.list;
  const data = await capRequest("/sources");
  if (!(data.status >= 200 && data.status < 300)) throw new Error(`source list answered ${data.status}`);
  let body = null;
  try {
    body = JSON.parse(data.body);
  } catch {}
  const list = (Array.isArray(body && body.sources) ? body.sources : [])
    .filter((s) => s && typeof s.name === "string" && /^[A-Za-z0-9_-]{1,40}$/.test(s.name))
    .map((s) => ({
      name: s.name,
      group: typeof s.group === "string" ? s.group : "",
      display: backendDisplayName(s.name),
    }));
  if (!list.length) throw new Error("source list is empty");
  backendListCache = { at: Date.now(), list };
  return list;
}

function backendSourcePath(name, media) {
  const q = new URLSearchParams({ tmdb: String(media.tmdbId) });
  if (media.type === "show") {
    q.set("type", "tv");
    q.set("season", String(media.season.number));
    q.set("episode", String(media.episode.number));
  } else {
    q.set("type", "movie");
  }
  return `/sources/${encodeURIComponent(name)}?${q.toString()}`;
}

async function backendSourceStreams(src, media) {
  const data = await capRequest(backendSourcePath(src.name, media));
  // 404 = this source does not carry this title; that is not an error.
  if (data.status === 404) return [];
  if (!(data.status >= 200 && data.status < 300)) throw new Error(`answered ${data.status}`);
  let body = null;
  try {
    body = JSON.parse(data.body);
  } catch {
    throw new Error("sent a bad answer");
  }
  const out = [];
  for (const st of Array.isArray(body && body.streams) ? body.streams : []) {
    if (!st || st.kind !== "hls" || typeof st.url !== "string") continue;
    let url = "";
    try {
      const u = new URL(st.url, `${SOURCES_API}/`);
      if (u.protocol !== "http:" && u.protocol !== "https:") continue;
      url = u.href;
    } catch {
      continue;
    }
    out.push({ type: "hls", playlist: url, captions: [] });
  }
  return out;
}

async function runBackendSources(media) {
  const out = [];
  const seen = new Set();
  const providers = [];
  const listed = await scrapeWithTimeout(() => backendSourcesList(), BACKEND_LIST_TIMEOUT_MS);
  if (!listed.ok) return { streams: out, providers, error: cleanError(listed.error) };
  const results = await Promise.all(
    listed.res.map((src) =>
      scrapeWithTimeout(() => backendSourceStreams(src, media), BACKEND_SOURCE_TIMEOUT_MS).then((r) => ({ src, ...r }))
    )
  );
  for (const r of results) {
    if (!r.ok || !Array.isArray(r.res) || !r.res.length) continue;
    const before = out.length;
    addStreams({ stream: r.res }, r.src.display, out, seen);
    if (out.length === before) continue;
    // Mark these so the resolver checks their full duration against the title.
    for (let i = before; i < out.length; i++) out[i].backend = true;
    providers.push({
      id: `${BACKEND_PREFIX}${r.src.name}`,
      name: r.src.display,
      ok: true,
      count: out.length - before,
    });
  }
  return { streams: out, providers, error: "" };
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
      G.__CONFIG__ = { ...(G.__CONFIG__ || {}), ...CATFLIX_CONFIG };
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
      G.__CONFIG__ = { ...(G.__CONFIG__ || {}), ...CATFLIX_CONFIG };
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

const SOURCE_TIMEOUT_MS = 8000;
const EMBED_TIMEOUT_MS = 8000;

/** Run one engine call with a timeout; never rejects. */
function scrapeWithTimeout(run, timeoutMs) {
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
      p = run();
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

/** Short source error text for the Sources sheet. */
function cleanError(msg) {
  return String(msg || "")
    .replace(/^Couldn't find a stream:\s*/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

function cleanLabel(name) {
  return String(name || "")
    .replace(/[^\x20-\x7E]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function isNotFoundError(msg) {
  return /not published|found no|returned no|not built|no streams|not found|no playable|not available|404/i.test(
    String(msg || "")
  );
}

/**
 * Ask every source the Catflix engine has, then ask the embedded players each
 * source finds. Returns streams, errors and one provider status entry per
 * source or embedded player so the app can show what works and what does not.
 */
async function runNewEngine(engine, media) {
  const all = (engine.listSources() || []).filter(
    (s) => s && s.id && (!Array.isArray(s.mediaTypes) || s.mediaTypes.includes(media.type))
  );
  all.sort((a, b) => (Number(b.rank) || 0) - (Number(a.rank) || 0));
  if (!all.length) return { streams: [], errors: [], providers: [] };

  const embedMap = new Map();
  try {
    for (const e of engine.listEmbeds() || []) if (e && e.id) embedMap.set(e.id, e);
  } catch {}

  const results = await Promise.all(
    all.map((src) =>
      scrapeWithTimeout(() => engine.runSourceScraper({ id: src.id, media }), SOURCE_TIMEOUT_MS).then((r) => ({ src, ...r }))
    )
  );

  const out = [];
  const seen = new Set();
  const errors = [];
  const providers = [];

  for (let i = 0; i < results.length; i++) {
    const r = results[i];
    const src = r.src;
    const base = providerName(src);
    if (!r.ok) {
      const msg = cleanError(r.error) || "Failed";
      errors.push(msg);
      providers.push({ id: src.id, name: base, ok: false, count: 0, error: msg });
      continue;
    }
    const res = r.res || {};
    const directBefore = out.length;
    addStreams(res, base, out, seen);
    const directCount = out.length - directBefore;
    const hasDirect = Array.isArray(res.stream) && res.stream.length > 0;
    const embeds = Array.isArray(res.embeds)
      ? res.embeds.filter((e) => e && e.embedId && typeof e.url === "string" && e.url)
      : [];
    if (directCount > 0) {
      providers.push({ id: src.id, name: base, ok: true, count: directCount });
    } else if (!embeds.length) {
      const msg = hasDirect ? "Stream not usable" : "No streams";
      errors.push("no streams");
      providers.push({ id: src.id, name: base, ok: false, count: 0, error: msg });
    }
    if (!embeds.length) continue;

    const embedRuns = await Promise.all(
      embeds.map(async (em) => {
        const meta = embedMap.get(em.embedId);
        const sub = cleanLabel((meta && meta.name) || em.name || "");
        const label = sub ? `${base} · ${sub}` : base;
        const er = await scrapeWithTimeout(
          () => engine.runEmbedScraper({ id: em.embedId, url: em.url }),
          EMBED_TIMEOUT_MS
        );
        return { em, label, er };
      })
    );
    for (const { em, label, er } of embedRuns) {
      if (!er.ok) {
        const msg = cleanError(er.error) || "Failed";
        errors.push(msg);
        providers.push({ id: em.embedId, name: label, ok: false, count: 0, error: msg });
        continue;
      }
      const before = out.length;
      addStreams(er.res, label, out, seen);
      const got = out.length - before;
      const listed = ((er.res && er.res.stream) || []).length;
      if (got > 0) {
        providers.push({ id: em.embedId, name: label, ok: true, count: got });
      } else {
        const msg = listed ? "Stream not usable" : "No streams";
        errors.push("no streams");
        providers.push({ id: em.embedId, name: label, ok: false, count: 0, error: msg });
      }
    }
  }
  return { streams: out, errors, providers };
}

async function runOldEngine(media) {
  const out = [];
  const seen = new Set();
  let error = "";
  try {
    const loaded = await scrapeWithTimeout(() => loadOldEngine(), SOURCE_TIMEOUT_MS);
    if (!loaded.ok) throw new Error(loaded.error || "failed");
    const engine = loaded.res;
    const run = await scrapeWithTimeout(() => engine.runSourceScraper({ id: "aphrodite", media }), SOURCE_TIMEOUT_MS);
    if (!run.ok) throw new Error(run.error || "failed");
    addStreams(run.res, "Aphrodite (legacy)", out, seen);
  } catch (e) {
    error = String((e && e.message) || e || "failed");
  }
  return { streams: out, errors: error ? [cleanError(error)] : [] };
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
  let result = { streams: [], errors: [], providers: [] };
  let engineError = "";

  // Ask the new backend source API at the same time as the old engine.
  const backendPromise = runBackendSources(media).catch((e) => ({
    streams: [],
    providers: [],
    error: cleanError(String((e && e.message) || e || "failed")),
  }));

  try {
    const engine = await loadNewEngine();
    result = await runNewEngine(engine, media);
  } catch (e) {
    engineError = String((e && e.message) || e || "failed");
  }

  const backend = await backendPromise;
  if (backend.streams.length) {
    const have = new Set(result.streams.map((s) => s.url));
    for (const st of backend.streams) {
      if (have.has(st.url)) continue;
      have.add(st.url);
      result.streams.push(st);
    }
    result.providers = [...(result.providers || []), ...backend.providers];
  }

  // Keep a fallback path: if the current engine failed or found nothing, ask
  // the older Aphrodite engine before giving up.
  if (!result.streams.length) {
    const old = await runOldEngine(media);
    if (old.streams.length) {
      result.streams = old.streams;
      result.providers = [
        ...(result.providers || []),
        { id: "aphrodite-legacy", name: "Aphrodite (legacy)", ok: true, count: old.streams.length },
      ];
    } else {
      result.errors = [
        ...(result.errors || []),
        ...old.errors,
        ...(backend.error ? [backend.error] : []),
        ...(engineError ? [cleanError(engineError)] : []),
      ];
    }
  }

  if (result.streams.length) {
    return {
      streams: result.streams,
      subtitles: collectSubtitles(result.streams),
      providers: result.providers || [],
    };
  }

  const errors = (result.errors || []).filter(Boolean);
  let message;
  if (/unexpected token|syntaxerror/i.test(engineError)) {
    message = "Catflix engine could not start on this device";
  } else if (errors.some(isNotFoundError)) {
    // If any source answered that it has no stream for this title, show the
    // same message the app always used for titles Catflix does not carry.
    message = "Not available on Catflix";
  } else {
    message = errors[0] || "No Catflix streams";
  }
  const err = new Error(message);
  err.providers = result.providers || [];
  throw err;
}
