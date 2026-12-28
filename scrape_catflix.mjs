#!/usr/bin/env bun
/**
 * Scrape movie/TV episode sources from catflix.mov.
 *
 * How catflix.mov gets its sources (what this script repeats):
 *
 * 1. The site is a SvelteKit app. Its source engine is a client-side module,
 *    /_app/immutable/chunks/<hash>.js (imported by the player chunk). The
 *    engine is built with KO({fetcher, ...}) and exposes:
 *        listSources()       enabled sources, normally "zcdn" and "aphrodite"
 *        listEmbeds()        ~47 embed scrapers (cloudnestra, vixcloud, ...)
 *        runSourceScraper({id, media})
 *        runAll({media, ...})
 *    media = {tmdbId, type:"movie"} or
 *            {tmdbId, type:"show", season:{number}, episode:{number}}
 *
 * 2. Enabled source "aphrodite" (rank 9798):
 *        POST https://cdn.hls.lol/content/index     signed handshake
 *        GET  https://cdn.hls.lol/content/movie/<tmdb>
 *        GET  https://cdn.hls.lol/content/tv/<tmdb>/<season>/<episode>
 *      with X-Az-Id / X-Az-Ts / X-Az-Nonce / X-Az-Tag headers. Returns an HLS
 *    (.m3u8) URL on the totallyacdn.fun CDN plus subtitle tracks. Only
 *    English and Spanish captions are kept.
 *
 * 3. Enabled source "zcdn" (rank 9799):
 *        GET https://zcdn.bluevelvet.space/cdn?tmdb=<id>&type=movie|tv
 *            [&season=<n>&episode=<n>]   ->  {ready, url}
 *    On the site, /worker-origin-rewrite.js swaps zcdn.bluevelvet.space for
 *    zcdnN.cainbradylitq.workers.dev and capAwareFetch adds an "x-cap-pass"
 *    header. That pass comes from the Cap proof-of-work gate on
 *    edge.catflix.mov (/cap/bf90841f73/challenge -> /cap/pass).
 *
 * 4. Extra backend sources come from the sources API:
 *        GET https://edge.catflix.mov/sources
 *        GET https://edge.catflix.mov/sources/<name>?tmdb=<id>&type=...
 *    It also requires the x-cap-pass header (401 cap_required without it).
 *
 * This network blocks catflix.mov and zcdn.bluevelvet.space (HTTP redirects to
 * an ISP block page, HTTPS is reset), so the script:
 *   - reads catflix.mov HTML through the r.jina.ai reader (HTML mode),
 *   - reads the site's JS chunks through the translate.goog proxy,
 *   - caches the chunks in the OS temp folder,
 *   - runs catflix's own engine module under Bun with a small DOM stub and an
 *     app-level fetcher, exactly like the browser does.
 * It does NOT solve or bypass the Cap proof-of-work gate, and it does not use
 * the zcdn worker origin override. Sources that need a Cap pass will report an
 * error; "aphrodite" works without one.
 *
 * Usage:
 *   bun scrape_catflix.mjs --tmdb 1003596 --type movie
 *   bun scrape_catflix.mjs --tmdb 1396 --type tv --season 1 --episode 1
 *   bun scrape_catflix.mjs --media tmdb-movie-1003596-avengers-doomsday
 *   bun scrape_catflix.mjs --tmdb 1003596 --type movie --source aphrodite -o out.json
 *   bun scrape_catflix.mjs --list
 * Options: --source <id> (repeat), --output/-o <file>, --verbose, --refresh, --list
 */

import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { pathToFileURL } from "node:url";

const CATFLIX = "https://catflix.mov";
const READER = "https://r.jina.ai/";
const TRANSLATE = "https://catflix-mov.translate.goog";
const IMMUTABLE = "_app/immutable";
const CACHE_DIR = path.join(os.tmpdir(), "zstream-catflix-cache");
const MANIFEST = path.join(CACHE_DIR, "manifest.json");
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

let VERBOSE = false;
const vlog = (...a) => {
  if (VERBOSE) console.error("  [http]", ...a);
};

// ---------------------------------------------------------------------------
// Fetch helpers
// ---------------------------------------------------------------------------

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchWithRetry(url, opts = {}, tries = 3) {
  let lastErr;
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, opts);
      if (res.status === 429 || res.status >= 500) {
        lastErr = new Error(`HTTP ${res.status} from ${url}`);
        await sleep(600 * (i + 1));
        continue;
      }
      return res;
    } catch (e) {
      lastErr = e;
      await sleep(400 * (i + 1));
    }
  }
  throw lastErr;
}

/** Fetch catflix.mov HTML through the r.jina.ai reader (HTML mode). */
async function fetchRawHtml(pagePath) {
  const url = READER + CATFLIX + pagePath;
  vlog("GET", url);
  const res = await fetchWithRetry(url, {
    headers: { "x-respond-with": "html", "x-no-cache": "true", accept: "text/html,*/*" },
  });
  if (!res.ok) throw new Error(`reader answered ${res.status} for ${pagePath}`);
  const text = await res.text();
  if (!/<html/i.test(text)) throw new Error(`reader did not return HTML for ${pagePath}`);
  return text;
}

/** Download one SvelteKit chunk through the translate.goog proxy. */
async function fetchChunk(relPath) {
  const url = `${TRANSLATE}/${IMMUTABLE}/${relPath}?_x_tr_sl=auto&_x_tr_tl=en&_x_tr_hl=en`;
  vlog("GET", url);
  const res = await fetchWithRetry(url, { headers: { accept: "*/*" } });
  if (!res.ok) throw new Error(`chunk ${relPath} answered ${res.status}`);
  const text = await res.text();
  const ct = res.headers.get("content-type") || "";
  if (/text\/html/i.test(ct) && /^\s*<!doctype html/i.test(text)) {
    throw new Error(`chunk ${relPath} came back as HTML, not JS`);
  }
  return text;
}

// ---------------------------------------------------------------------------
// Cache + engine discovery
// ---------------------------------------------------------------------------

const cacheFile = (relPath) => path.join(CACHE_DIR, "site", relPath);

function readCache(relPath) {
  try {
    return fs.readFileSync(cacheFile(relPath), "utf8");
  } catch {
    return null;
  }
}

function writeCache(relPath, text) {
  const file = cacheFile(relPath);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

function readManifest() {
  try {
    return JSON.parse(fs.readFileSync(MANIFEST, "utf8"));
  } catch {
    return null;
  }
}

function writeManifest(m) {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  fs.writeFileSync(MANIFEST, JSON.stringify(m, null, 2));
}

const ENGINE_MARKER = /runSourceScraper\(t\)\s*\{\s*return\s/;
const IMPORT_RE = /(?:from|import\()\s*["']\.\/([^"']+\.js)["']/g;

function relImports(relPath, source) {
  const dir = path.posix.dirname(relPath);
  const out = new Set();
  for (const m of source.matchAll(IMPORT_RE)) {
    out.add(path.posix.normalize(path.posix.join(dir, m[1])));
  }
  return [...out];
}

/** Download the engine chunk and its import closure; return the engine path. */
async function downloadClosure(engineRel, firstText) {
  const files = {};
  const queue = [engineRel];
  if (firstText) files[engineRel] = firstText;
  while (queue.length) {
    const rel = queue.shift();
    let text = files[rel] ?? readCache(rel);
    if (text == null) {
      text = await fetchChunk(rel);
      writeCache(rel, text);
    }
    files[rel] = text;
    for (const dep of relImports(rel, text)) {
      if (files[dep] == null) queue.push(dep);
    }
  }
  return Object.keys(files);
}

async function downloadCandidates(rels, wantMarker, concurrency = 8) {
  let found = null;
  let next = 0;
  async function worker() {
    while (!found) {
      const idx = next++;
      if (idx >= rels.length) return;
      const rel = rels[idx];
      let text = readCache(rel);
      if (text == null) {
        try {
          text = await fetchChunk(rel);
          writeCache(rel, text);
        } catch (e) {
          vlog("skip", rel, String(e.message || e));
          continue;
        }
      }
      if (wantMarker(text)) found = { rel, text };
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, rels.length) }, worker));
  return found;
}

async function discoverEngine(discoveryPath, refresh) {
  if (refresh) fs.rmSync(CACHE_DIR, { recursive: true, force: true });
  const manifest = readManifest();
  if (manifest?.engine && readCache(manifest.engine) != null) {
    await downloadClosure(manifest.engine, readCache(manifest.engine));
    return { engineRel: manifest.engine };
  }

  // Every page loads the entry app, and its __vite__mapDeps table lists all
  // build chunks (the engine chunk hash changes on every deploy). Download
  // the chunks until the one that defines runSourceScraper turns up.
  let candidates = [];
  const pages = [discoveryPath, "/"].filter(Boolean);
  const appEntries = new Set();
  for (const p of pages) {
    let html;
    try {
      html = await fetchRawHtml(p);
    } catch (e) {
      console.error(`  could not read ${p}: ${e.message}`);
      continue;
    }
    for (const m of html.matchAll(/\/_app\/immutable\/((?:chunks|nodes|entry)\/[A-Za-z0-9_.-]+\.js)/g)) {
      if (m[1].startsWith("chunks/")) candidates.push(m[1]);
    }
    for (const m of html.matchAll(/\/_app\/immutable\/(entry\/app\.[A-Za-z0-9_-]+\.js)/g)) appEntries.add(m[1]);
  }
  for (const entry of appEntries) {
    let text = readCache(entry);
    if (text == null) {
      try {
        text = await fetchChunk(entry);
        writeCache(entry, text);
      } catch (e) {
        vlog("skip entry", entry, String(e.message || e));
        continue;
      }
    }
    for (const m of text.matchAll(/\.\.\/((?:chunks|nodes|entry)\/[A-Za-z0-9_.-]+\.js)/g)) {
      if (m[1].startsWith("chunks/")) candidates.push(m[1]);
    }
  }
  candidates = [...new Set(candidates)];
  if (!candidates.length) throw new Error("Could not list catflix JS chunks");

  const hit = await downloadCandidates(candidates, (t) => ENGINE_MARKER.test(t));
  if (!hit) throw new Error("Could not find the catflix source engine chunk (site layout may have changed)");
  await downloadClosure(hit.rel, hit.text);
  writeManifest({ engine: hit.rel, discoveredAt: new Date().toISOString() });
  return { engineRel: hit.rel };
}

// ---------------------------------------------------------------------------
// Browser stubs for importing the site module under Bun
// ---------------------------------------------------------------------------

function installDomStubs(mediaUrl) {
  const store = {};
  globalThis.localStorage = {
    getItem: (k) => (k in store ? store[k] : null),
    setItem: (k, v) => {
      store[k] = String(v);
    },
    removeItem: (k) => {
      delete store[k];
    },
    get length() {
      return Object.keys(store).length;
    },
  };
  globalThis.sessionStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
  globalThis.window = globalThis;
  globalThis.location = new URL(mediaUrl || `${CATFLIX}/`);
  globalThis.navigator = {
    userAgent: UA,
    language: "en-US",
    languages: ["en-US"],
    onLine: true,
    serviceWorker: undefined,
    clipboard: {},
  };
  const el = () => ({
    style: {},
    setAttribute() {},
    appendChild() {},
    getContext: () => null,
    classList: { add() {}, remove() {} },
    dataset: {},
  });
  globalThis.document = {
    documentElement: el(),
    createElement: el,
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener() {},
    head: { appendChild() {} },
    body: el(),
    cookie: "",
    visibilityState: "visible",
    hidden: false,
  };
  globalThis.addEventListener = () => {};
  globalThis.matchMedia = () => ({ matches: false, addEventListener() {}, addListener() {} });
  globalThis.requestAnimationFrame = () => 0;
  globalThis.__CONFIG__ = {
    VITE_SOURCES_API_URL: "https://edge.catflix.mov",
    VITE_BACKEND_URL: "https://backend.catflix.mov",
    VITE_ZCDN_URL: "https://zcdn1.cainbradylitq.workers.dev",
  };
}

/** App-level fetcher contract expected by the engine: (url, opts) -> {statusCode, body, headers, finalUrl}. */
async function appFetcher(url, opts = {}) {
  let u = String(url);
  try {
    const U = new URL(u);
    for (const [k, v] of Object.entries(opts.query || {})) U.searchParams.set(k, String(v));
    u = U.href;
  } catch {}
  const headers = { ...(opts.headers || {}) };
  let body = opts.body;
  if (
    body &&
    typeof body === "object" &&
    !(body instanceof Uint8Array) &&
    !(body instanceof ArrayBuffer) &&
    !(body instanceof URLSearchParams) &&
    !(body instanceof FormData)
  ) {
    body = JSON.stringify(body);
    const hasCt = Object.keys(headers).some((k) => k.toLowerCase() === "content-type");
    if (!hasCt) headers["content-type"] = "application/json";
  }
  vlog((opts.method || "GET").toUpperCase(), u, body ? `body=${String(body).slice(0, 160)}` : "");
  const res = await fetch(u, { method: opts.method || "GET", headers, body });
  const text = await res.text();
  let parsed = text;
  try {
    parsed = JSON.parse(text);
  } catch {}
  vlog("->", res.status, typeof parsed === "object" ? JSON.stringify(parsed).slice(0, 200) : text.slice(0, 120));
  return {
    statusCode: res.status,
    body: parsed,
    headers: Object.fromEntries(res.headers),
    finalUrl: res.url,
  };
}

async function loadEngine(discoveryPath, refresh, mediaUrl) {
  const { engineRel } = await discoverEngine(discoveryPath, refresh);
  const engineFile = cacheFile(engineRel);
  const src = fs.readFileSync(engineFile, "utf8");
  if (!/function MO\(\)/.test(src) || !/function KO\(t\)/.test(src)) {
    throw new Error("Engine chunk layout changed (MO/KO not found); scraper needs an update");
  }
  const patched = engineFile.replace(/\.js$/, "") + ".patched.mjs";
  fs.writeFileSync(patched, src + "\nexport { MO, KO };\n");

  installDomStubs(mediaUrl);
  const mod = await import(pathToFileURL(patched).href + `?v=${Date.now()}`);
  const engine = mod.KO({ target: "browser", fetcher: appFetcher, externalSources: [] });
  return { engine, engineRel };
}

// ---------------------------------------------------------------------------
// Result shaping
// ---------------------------------------------------------------------------

// Only English and Spanish captions are kept; the app needs no other languages.
const KEEP_CAPTION_LANGS = new Set(["en", "es"]);
const keepCaption = (c) =>
  KEEP_CAPTION_LANGS.has(
    String(c?.language || "")
      .toLowerCase()
      .split(/[-_]/)[0]
  );

function normalizeStreams(res) {
  const streams = [];
  for (const st of res?.stream || []) {
    const item = {
      id: st.id,
      type: st.type,
      headers: st.headers || null,
      captions: (st.captions || []).filter(keepCaption),
    };
    if (st.playlist) item.url = st.playlist;
    if (st.qualities) {
      item.qualities = {};
      for (const [q, v] of Object.entries(st.qualities)) {
        item.qualities[q] = { type: v.type, url: v.url };
      }
    }
    streams.push(item);
  }
  return streams;
}

async function scrape({ tmdb, type, season, episode, discoveryPath, mediaUrl, sources, refresh }) {
  const { engine, engineRel } = await loadEngine(discoveryPath, refresh, mediaUrl);
  const enabled = engine.listSources().map((s) => ({ id: s.id, name: s.name, rank: s.rank, mediaTypes: s.mediaTypes }));
  const embedsAvailable = engine.listEmbeds().length;
  const targets = sources?.length ? sources : enabled.map((s) => s.id);

  const media =
    type === "tv"
      ? { tmdbId: Number(tmdb), type: "show", season: { number: Number(season) }, episode: { number: Number(episode) } }
      : { tmdbId: Number(tmdb), type: "movie" };

  const results = [];
  for (const id of targets) {
    const meta = enabled.find((s) => s.id === id);
    const entry = { source: id, name: meta?.name ?? null, ok: false, streams: [], embeds: [], error: null };
    try {
      const res = await engine.runSourceScraper({ id, media });
      entry.streams = normalizeStreams(res);
      entry.embeds = res?.embeds || [];
      entry.ok = entry.streams.length > 0 || entry.embeds.length > 0;
      if (!entry.ok) entry.error = "scraper returned no streams";
    } catch (e) {
      entry.error = e?.message || String(e);
    }
    results.push(entry);
  }

  return {
    site: "catflix.mov",
    media: {
      tmdb_id: Number(tmdb),
      type,
      ...(type === "tv" ? { season: Number(season), episode: Number(episode) } : {}),
    },
    engine: {
      chunk: `${IMMUTABLE}/${engineRel}`,
      enabled_sources: enabled,
      embed_scrapers: embedsAvailable,
      note:
        "zcdn and the edge.catflix.mov sources API need an x-cap-pass from the site's Cap proof-of-work gate; " +
        "this script does not solve or bypass it.",
    },
    results,
  };
}

async function listSources({ refresh }) {
  const { engine, engineRel } = await loadEngine(null, refresh, null);
  return {
    site: "catflix.mov",
    engine_chunk: `${IMMUTABLE}/${engineRel}`,
    sources: engine.listSources().map((s) => ({
      id: s.id,
      name: s.name,
      rank: s.rank,
      mediaTypes: s.mediaTypes,
      flags: s.flags,
    })),
    embeds: engine.listEmbeds().map((s) => ({ id: s.id, name: s.name, rank: s.rank })),
  };
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

function parseMediaRef(ref) {
  const m = /tmdb-(movie|tv)-(\d+)/.exec(ref);
  if (!m) return null;
  return { type: m[1] === "tv" ? "tv" : "movie", tmdb: Number(m[2]) };
}

function usage(code = 2) {
  console.error(
    [
      "Usage:",
      "  bun scrape_catflix.mjs --tmdb <id> --type movie|tv [--season N --episode N]",
      "  bun scrape_catflix.mjs --media <catflix media slug or URL>",
      "  bun scrape_catflix.mjs --list",
      "Options: --source <id> (repeatable), -o/--output <file>, --verbose, --refresh",
    ].join("\n")
  );
  process.exit(code);
}

async function main() {
  const argv = process.argv.slice(2);
  const args = { sources: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => {
      if (i + 1 >= argv.length) usage();
      return argv[++i];
    };
    if (a === "--tmdb") args.tmdb = next();
    else if (a === "--type") args.type = next().toLowerCase().replace("show", "tv");
    else if (a === "--season") args.season = next();
    else if (a === "--episode") args.episode = next();
    else if (a === "--media") args.media = next();
    else if (a === "--source") args.sources.push(next());
    else if (a === "--output" || a === "-o") args.output = next();
    else if (a === "--verbose" || a === "-v") args.verbose = true;
    else if (a === "--refresh") args.refresh = true;
    else if (a === "--list") args.list = true;
    else if (a === "--help" || a === "-h") usage(0);
    else usage();
  }
  VERBOSE = !!args.verbose;

  if (args.list) {
    const out = await listSources({ refresh: !!args.refresh });
    if (args.output) fs.writeFileSync(args.output, JSON.stringify(out, null, 2));
    else console.log(JSON.stringify(out, null, 2));
    console.error(`${out.sources.length} enabled sources, ${out.embeds.length} embed scrapers`);
    return;
  }

  let type = args.type;
  let tmdb = args.tmdb;
  let discoveryPath = null;
  let mediaUrl = null;
  if (args.media) {
    const ref = parseMediaRef(args.media);
    if (!ref) {
      console.error("--media must be a catflix media slug like tmdb-movie-1003596-avengers-doomsday or its URL");
      process.exit(2);
    }
    tmdb = tmdb || ref.tmdb;
    type = type || ref.type;
    const slug = /tmdb-(?:movie|tv)-\d+[a-z0-9-]*/i.exec(args.media)[0];
    discoveryPath = `/media/${slug}`;
    mediaUrl = `${CATFLIX}${discoveryPath}`;
  }
  if (!tmdb || !type) usage();
  if (!["movie", "tv"].includes(type)) {
    console.error("--type must be movie or tv");
    process.exit(2);
  }
  if (type === "tv") {
    args.season = args.season ?? "1";
    args.episode = args.episode ?? "1";
    if (!/^\d+$/.test(args.season) || !/^\d+$/.test(args.episode)) usage();
  }
  if (!/^\d+$/.test(String(tmdb))) usage();

  // Discovery reads the page HTML, finds the entry app, and uses its
  // __vite__mapDeps chunk table to locate the engine chunk. Without --media
  // the home page is used.
  const out = await scrape({
    tmdb: Number(tmdb),
    type,
    season: args.season,
    episode: args.episode,
    discoveryPath,
    mediaUrl,
    sources: args.sources,
    refresh: !!args.refresh,
  });

  const okCount = out.results.filter((r) => r.ok).length;
  for (const r of out.results) {
    if (r.ok) {
      const urls = r.streams.reduce((n, s) => n + (s.url ? 1 : 0) + Object.keys(s.qualities || {}).length, 0);
      console.error(`${r.source}: ${urls} stream URL(s), ${r.streams.reduce((n, s) => n + s.captions.length, 0)} captions`);
    } else {
      console.error(`${r.source}: failed - ${r.error}`);
    }
  }

  if (args.output) {
    fs.writeFileSync(args.output, JSON.stringify(out, null, 2));
    console.error(`Wrote ${args.output}`);
  } else {
    console.log(JSON.stringify(out, null, 2));
  }
  process.exitCode = okCount > 0 ? 0 : 1;
}

main().catch((e) => {
  console.error("Error:", e?.stack || e);
  process.exit(1);
});
