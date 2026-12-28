#!/usr/bin/env bun
/**
 * Scrape movie/TV sources from meowtv.ru.
 *
 * How meowtv.ru gets its sources (what this script repeats):
 *
 * 1. The site is a Vite React SPA. Playback starts with a one-time ticket:
 *        POST https://api.meowtv.ru/streams/ticket   {}
 *    ->  {ticket, exp}
 *    The ticket is tied to the caller's User-Agent and expires quickly.
 *    Every stream request uses a fresh ticket (a used ticket answers 410).
 *
 * 2. With "x-stream-ticket: <ticket>" the site asks for a stream:
 *        GET /streams/movie/<tmdb>?s=<server>
 *        GET /streams/tv/<tmdb>/<season>/<episode>?s=<server>
 *        GET ...?s=acme&list=1      (all Acme language streams)
 *    The answer is an encrypted payload: {"n": "<hex>", "d": "<base64>"}.
 *    Servers: peak, dcloud, acme, tik, hindi, english, plus febbox (Febbox
 *    needs the user's own Febbox account token).
 *    Subtitles: GET /subs/movie/<tmdb> or /subs/tv/<tmdb>/<season>/<episode>
 *    ->  [{label, file}]  (WebVTT files on rezesubs.com)
 *
 *    Language filter: by default only streams and subtitles labelled English
 *    or Spanish are kept. Unlabelled ("Auto") streams from peak, dcloud, tik
 *    and febbox are dropped too, so the default servers are only acme (its
 *    language list) and english. Use --lang all to see every language and
 *    server (output: languages is null).
 *
 * 3. Decoding: the page calls u6(payload), which is V() from the small
 *    /assets/s-core-<hash>.js chunk. It lazily imports four key chunks
 *    (s-k0..s-k3-*.js, each exports an 8-byte key part p) and one payload
 *    chunk (s-p-*.js, exports C = AES-CTR ciphertext and V = 16-byte
 *    counter). The AES-CTR key is the four parts XOR SHA-256 of
 *    "objectobjectstringfunction" (the typeof checks the loader makes in a
 *    browser: window, document, navigator.userAgent, crypto.subtle.digest).
 *    The decrypted WebAssembly module exports deobfuscate(n, d), which
 *    returns JSON: {language, url, headers} or (list=1) {streams: [...]}.
 *
 * 4. s-core checks that it runs in a real browser, and the obfuscated key
 *    chunks hang when loaded outside one, so the script loads the five chunks
 *    in headless Chrome/Edge once, reads their exports and caches the
 *    extracted values + the decrypted wasm in the OS temp folder. Later runs
 *    reuse that cache until the site changes its chunk hashes. Set
 *    CHROME_PATH to pick the browser yourself. For the Android app, that
 *    cached decoder.wasm + decoder.json is all the decoder needs; only the
 *    ticket and stream requests need the network.
 *
 * 5. Playback: stream hosts check the Origin header. Give the player each
 *    stream's "request_headers" (Origin: https://meowtv.ru plus the decoded
 *    headers, such as an Acme Referer). Stream URLs can be tied to the
 *    caller's IP and expire, so fetch and play them from the same device.
 *
 * This script only runs the site's own decoder. It does not log in, and
 * does not touch MeowTV accounts or watch history.
 *
 * Usage:
 *   bun scrape_meowtv.mjs --tmdb 550 --type movie
 *   bun scrape_meowtv.mjs --tmdb 1396 --type tv --season 1 --episode 1
 *   bun scrape_meowtv.mjs --tmdb 550 --type movie --server english --server acme --lang en
 *   bun scrape_meowtv.mjs --list
 * Options: --server <id> (repeatable), --lang <en,es|all> (default en,es),
 * --febbox-token <token> (or env MEOWTV_FEBBOX_TOKEN; Febbox streams are
 * unlabelled, so they only pass with --lang all), -o/--output <file>,
 * --verbose, --refresh, --list
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { spawn } from "node:child_process";

const SITE = "https://meowtv.ru";
const API = "https://api.meowtv.ru";
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const CACHE_DIR = path.join(os.tmpdir(), "zstream-meowtv-cache");
const DECODER_MANIFEST = path.join(CACHE_DIR, "decoder.json");
const DECODER_WASM = path.join(CACHE_DIR, "decoder.wasm");

// Servers in the order the meowtv.ru player lists them.
const SERVERS = [
  { id: "peak", label: "Peak", unlabelled: true },
  { id: "dcloud", label: "Dcloud", unlabelled: true },
  { id: "acme", label: "Acme", list: true },
  { id: "tik", label: "TCloud", unlabelled: true },
  { id: "hindi", label: "Hindi", language: "hi" },
  { id: "english", label: "English", language: "en" },
  { id: "febbox", label: "Febbox", needsToken: true, unlabelled: true },
];

// Languages kept by default. `null` (from --lang all) turns the filter off.
const DEFAULT_LANGS = ["en", "es"];
const LANG_NAMES = { en: "English", es: "Spanish" };

/** Map a language name or code to a short code: "en", "es", "auto", ... */
function langCode(name) {
  const s = String(name || "").trim().toLowerCase();
  if (!s) return null;
  if (s === "auto") return "auto";
  if (/^(en|eng|english)(\b|$)/.test(s)) return "en";
  if (/^(es|spa|spanish|espa[nñ]ol|latino|castellano)(\b|$)/.test(s)) return "es";
  return s;
}

/** Parse --lang: "en,es" (default), "en", "es", or "all" -> null. */
function parseLangs(value) {
  if (!value) return DEFAULT_LANGS;
  const raw = String(value).trim().toLowerCase();
  if (raw === "all" || raw === "*") return null;
  const out = [];
  for (const part of raw.split(/[,\s]+/).filter(Boolean)) {
    const code = langCode(part);
    if (!["en", "es"].includes(code)) {
      console.error(`unsupported language "${part}" (use en, es, or all)`);
      process.exit(2);
    }
    if (!out.includes(code)) out.push(code);
  }
  return out.length ? out : DEFAULT_LANGS;
}

const langList = (langs) =>
  langs === null ? "any language" : langs.map((c) => LANG_NAMES[c] || c).join("/");

/** Keep only streams whose language label is one of the selected languages. */
function keepStream(stream, langs) {
  if (langs === null) return true;
  return langs.includes(langCode(stream.language));
}

function keepSubtitle(sub, langs) {
  return langs === null || langs.includes(langCode(sub.label));
}

/** Default servers: language-specific ones that fit, plus Acme's language list. */
function defaultServers(langs) {
  return SERVERS.filter(
    (s) => !s.needsToken && (langs === null || s.list || (s.language && langs.includes(s.language)))
  ).map((s) => s.id);
}

let VERBOSE = false;
const vlog = (...a) => {
  if (VERBOSE) console.error("  [meowtv]", ...a);
};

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

// ---------------------------------------------------------------------------
// meowtv.ru site files
// ---------------------------------------------------------------------------

async function fetchSiteText(url) {
  vlog("GET", url);
  const res = await fetchWithRetry(url, { headers: { "user-agent": UA, accept: "*/*" } });
  if (!res.ok) throw new Error(`HTTP ${res.status} from ${url}`);
  return res.text();
}

/** Find the current /assets/s-core-<hash>.js URL from the home page. */
async function findCoreChunk() {
  const html = await fetchSiteText(`${SITE}/`);
  let m = /\/assets\/(s-core-[A-Za-z0-9_-]+\.js)/.exec(html);
  if (!m) {
    const entry = /\/assets\/(index-[A-Za-z0-9_-]+\.js)/.exec(html);
    if (!entry) throw new Error("could not find the meowtv entry script in the home page");
    const src = await fetchSiteText(`${SITE}/assets/${entry[1]}`);
    m = /\.\/(s-core-[A-Za-z0-9_-]+\.js)/.exec(src);
    if (!m) throw new Error("could not find the meowtv decoder chunk (s-core-*.js)");
  }
  return `assets/${m[1]}`;
}

/** Read the five lazy chunk file names from the s-core source. */
function parseChunks(src) {
  const chunks = {};
  for (const m of src.matchAll(/\.\/(s-(k[0-3]|p)-[A-Za-z0-9_-]+\.js)/g)) {
    const kind = m[2];
    if (!chunks[kind]) chunks[kind] = m[1];
  }
  const missing = ["k0", "k1", "k2", "k3", "p"].filter((k) => !chunks[k]);
  if (missing.length) throw new Error(`decoder chunk layout changed (missing ${missing.join(", ")})`);
  return chunks;
}

/** Fetch the current s-core chunk and read its five lazy chunk names. */
async function discoverDecoder() {
  const coreRel = await findCoreChunk();
  const coreSrc = await fetchSiteText(`${SITE}/${coreRel}`);
  const chunks = parseChunks(coreSrc);
  return { coreRel, chunks };
}

function cacheKey(coreRel, chunks) {
  return [coreRel, chunks.k0, chunks.k1, chunks.k2, chunks.k3, chunks.p].join("|");
}

function readCachedDecoder(key) {
  try {
    const m = JSON.parse(fs.readFileSync(DECODER_MANIFEST, "utf8"));
    if (m.key !== key) return null;
    const exp = m.exports;
    if (!exp || !Array.isArray(exp.parts) || exp.parts.length !== 4) return null;
    if (exp.parts.some((p) => typeof p !== "string")) return null;
    if (typeof exp.C !== "string" || typeof exp.V !== "string") return null;
    const wasm = new Uint8Array(fs.readFileSync(DECODER_WASM));
    if (wasm.length < 8 || wasm[0] !== 0x00 || wasm[1] !== 0x61) return null;
    return { wasm, exports: exp };
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Decoder extraction (the key chunks only run inside a real browser)
// ---------------------------------------------------------------------------

function findBrowser() {
  const envPath = process.env.CHROME_PATH || process.env.CHROME_BIN || process.env.BROWSER_PATH;
  const candidates = [];
  if (envPath) candidates.push(envPath);
  if (process.platform === "win32") {
    for (const root of [process.env.PROGRAMFILES, process.env["PROGRAMFILES(X86)"], process.env.LOCALAPPDATA]) {
      if (!root) continue;
      candidates.push(path.join(root, "Google/Chrome/Application/chrome.exe"));
      candidates.push(path.join(root, "Microsoft/Edge/Application/msedge.exe"));
      candidates.push(path.join(root, "Chromium/Application/chrome.exe"));
    }
  } else if (process.platform === "darwin") {
    candidates.push(
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
      "/Applications/Chromium.app/Contents/MacOS/Chromium"
    );
  } else {
    candidates.push(
      "/usr/bin/google-chrome",
      "/usr/bin/google-chrome-stable",
      "/usr/bin/chromium",
      "/usr/bin/chromium-browser",
      "/usr/bin/microsoft-edge",
      "/snap/bin/chromium"
    );
  }
  return (
    candidates.find((p) => {
      try {
        return fs.statSync(p).isFile();
      } catch {
        return false;
      }
    }) || null
  );
}

function unescapeHtml(s) {
  return s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&");
}

function createProbePage(fileNames) {
  return `<!doctype html>
<meta charset="utf-8">
<title>meowtv decoder probe</title>
<pre id="out">pending</pre>
<script type="module">
const out = document.getElementById("out");
const files = ${JSON.stringify(fileNames)};
const res = {};
for (const f of files) {
  try {
    const m = await import("/assets/" + f);
    res[f] = {};
    for (const [k, v] of Object.entries(m)) res[f][k] = typeof v === "string" ? v : typeof v;
  } catch (e) {
    res[f] = "ERR " + String((e && e.stack) || e).slice(0, 300);
  }
}
out.textContent = JSON.stringify(res, null, 2);
</script>
`;
}

function startFileServer(files) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const pathname = new URL(req.url, "http://127.0.0.1").pathname;
      if (pathname === "/" || pathname === "/probe.html") {
        res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
        res.end(files["probe.html"]);
        return;
      }
      const name = pathname.startsWith("/assets/") ? pathname.slice("/assets/".length) : null;
      if (name && Object.prototype.hasOwnProperty.call(files, name)) {
        res.writeHead(200, { "content-type": "text/javascript; charset=utf-8", "cache-control": "no-store" });
        res.end(files[name]);
        return;
      }
      res.writeHead(404, { "content-type": "text/plain" });
      res.end("not found");
    });
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => resolve(server));
  });
}

/** Run a command and collect stdout/stderr. Async so the local server can answer. */
function runProcess(exe, args, timeoutMs) {
  return new Promise((resolve, reject) => {
    const child = spawn(exe, args, { stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    let stdout = "";
    let stderr = "";
    let done = false;
    const finish = (fn, value) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      fn(value);
    };
    const timer = setTimeout(() => {
      try {
        child.kill();
      } catch {}
      finish(reject, new Error(`browser timed out after ${Math.round(timeoutMs / 1000)}s`));
    }, timeoutMs);
    child.stdout.on("data", (d) => {
      stdout += d;
      if (stdout.length > 32 * 1024 * 1024) {
        try {
          child.kill();
        } catch {}
      }
    });
    child.stderr.on("data", (d) => {
      stderr += d;
    });
    child.on("error", (e) => finish(reject, e));
    child.on("close", (code) => finish(resolve, { code, stdout, stderr }));
  });
}

/**
 * Load the five obfuscated chunks in headless Chrome/Edge and read their
 * exports: the four 8-byte key parts (p) and the wasm ciphertext/counter (C, V).
 */
async function extractChunkExports(chunkTexts) {
  const exe = findBrowser();
  if (!exe) {
    throw new Error(
      "no Chrome/Edge found to run the site's decoder chunks; install Chrome or Edge, or set CHROME_PATH"
    );
  }
  const names = Object.values(chunkTexts).map((c) => c.name);
  const files = { "probe.html": createProbePage(names) };
  for (const c of Object.values(chunkTexts)) files[c.name] = c.text;

  const server = await startFileServer(files);
  const port = server.address().port;
  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), "zstream-meowtv-browser-"));
  try {
    vlog("decoder: reading key chunks with", exe);
    const args = [
      "--headless=new",
      "--disable-gpu",
      ...(process.platform === "linux" ? ["--no-sandbox"] : []),
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-extensions",
      "--disable-background-networking",
      "--mute-audio",
      `--user-data-dir=${profileDir}`,
      `--user-agent=${UA}`,
      "--virtual-time-budget=8000",
      "--dump-dom",
      `http://127.0.0.1:${port}/probe.html`,
    ];
    const r = await runProcess(exe, args, 60000);
    const m = /<pre id="out">([\s\S]*?)<\/pre>/.exec(r.stdout || "");
    if (!m) {
      const tail = (r.stderr || "").trim().slice(-300);
      throw new Error(`browser returned no decoder values (exit code ${r.code}${tail ? `: ${tail}` : ""})`);
    }
    let parsed;
    try {
      parsed = JSON.parse(unescapeHtml(m[1]));
    } catch {
      throw new Error("browser returned decoder values that are not JSON");
    }
    const pick = (kind) => {
      const v = parsed[chunkTexts[kind].name];
      if (!v || typeof v !== "object") {
        throw new Error(`decoder chunk ${kind} failed to load: ${typeof v === "string" ? v : "no exports"}`);
      }
      return v;
    };
    const parts = ["k0", "k1", "k2", "k3"].map((kind) => pick(kind).p);
    if (parts.some((p) => typeof p !== "string" || Buffer.from(p, "base64").length !== 8)) {
      throw new Error("decoder key parts have an unexpected shape (site decoder changed)");
    }
    const pe = pick("p");
    if (typeof pe.C !== "string" || typeof pe.V !== "string") {
      throw new Error("decoder payload chunk has no C/V (site decoder changed)");
    }
    if (Buffer.from(pe.V, "base64").length !== 16) {
      throw new Error("decoder counter has an unexpected size (site decoder changed)");
    }
    return { parts, C: pe.C, V: pe.V };
  } finally {
    server.close();
    fs.rmSync(profileDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

/** Rebuild the AES-CTR key from the four parts and decrypt the wasm module. */
async function decryptWasm(exp) {
  const b64 = (s) => new Uint8Array(Buffer.from(s, "base64"));
  const material = new Uint8Array(32);
  exp.parts.forEach((p, i) => material.set(b64(p), i * 8));
  // typeof window + typeof document + typeof navigator.userAgent + typeof crypto.subtle.digest
  const fingerprint = new TextEncoder().encode("objectobjectstringfunction");
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", fingerprint));
  const key = material.map((b, i) => b ^ hash[i]);
  const subtleKey = await crypto.subtle.importKey("raw", key, { name: "AES-CTR" }, false, ["decrypt"]);
  const wasm = new Uint8Array(
    await crypto.subtle.decrypt({ name: "AES-CTR", counter: b64(exp.V), length: 64 }, subtleKey, b64(exp.C))
  );
  if (wasm.length < 8 || wasm[0] !== 0x00 || wasm[1] !== 0x61 || wasm[2] !== 0x73 || wasm[3] !== 0x6d) {
    throw new Error("decoder wasm did not decrypt (the site may have changed its decoder); run with --refresh");
  }
  return wasm;
}

async function ensureDecoder({ refresh }) {
  if (refresh) fs.rmSync(CACHE_DIR, { recursive: true, force: true });
  const { coreRel, chunks } = await discoverDecoder();
  const key = cacheKey(coreRel, chunks);

  const cached = readCachedDecoder(key);
  if (cached) {
    vlog("decoder: cache hit", coreRel);
    return { coreRel, chunks, wasm: cached.wasm, fromCache: true };
  }

  vlog("decoder: cache miss, downloading chunks");
  const chunkTexts = {};
  for (const kind of ["k0", "k1", "k2", "k3", "p"]) {
    const name = chunks[kind];
    chunkTexts[kind] = { name, text: await fetchSiteText(`${SITE}/assets/${name}`) };
  }
  const exp = await extractChunkExports(chunkTexts);
  const wasm = await decryptWasm(exp);

  fs.mkdirSync(CACHE_DIR, { recursive: true });
  fs.writeFileSync(DECODER_WASM, wasm);
  fs.writeFileSync(
    DECODER_MANIFEST,
    JSON.stringify(
      {
        key,
        core: coreRel,
        chunks,
        exports: exp,
        wasm_bytes: wasm.length,
        saved_at: new Date().toISOString(),
      },
      null,
      2
    )
  );
  vlog(`decoder: decrypted wasm (${wasm.length} bytes) and cached it`);
  return { coreRel, chunks, wasm, fromCache: false };
}

/** Wrap the wasm deobfuscate(n, d) export for JS strings. */
async function createDecoder(wasmBytes) {
  const mod = await WebAssembly.compile(wasmBytes);
  const inst = await WebAssembly.instantiate(mod, {
    env: {
      abort(a, b, c, d) {
        throw new Error(`decoder wasm abort at ${a}:${b}:${c}:${d}`);
      },
    },
  });
  const w = inst.exports;

  function alloc(str) {
    const len = str.length;
    const ptr = w.__new(len << 1, 2) >>> 0;
    if (!ptr) throw new Error("decoder wasm could not allocate a string");
    const u16 = new Uint16Array(w.memory.buffer);
    for (let i = 0; i < len; i++) u16[(ptr >>> 1) + i] = str.charCodeAt(i);
    w.__pin(ptr);
    return ptr;
  }

  function readString(ptr) {
    const u32 = new Uint32Array(w.memory.buffer);
    const u16 = new Uint16Array(w.memory.buffer);
    const end = (ptr + u32[(ptr - 4) >>> 2]) >>> 1;
    let p = ptr >>> 1;
    let out = "";
    while (end - p > 1024) out += String.fromCharCode(...u16.subarray(p, (p += 1024)));
    return out + String.fromCharCode(...u16.subarray(p, end));
  }

  return {
    deobfuscate(payload) {
      if (!payload || typeof payload.n !== "string" || typeof payload.d !== "string") {
        throw new Error("stream payload has no n/d fields");
      }
      const pn = alloc(payload.n);
      const pd = alloc(payload.d);
      try {
        return JSON.parse(readString(w.deobfuscate(pn, pd) >>> 0));
      } finally {
        w.__unpin(pn);
        w.__unpin(pd);
      }
    },
  };
}

// ---------------------------------------------------------------------------
// MeowTV API (tickets, streams, subtitles)
// ---------------------------------------------------------------------------

function apiHeaders(extra = {}) {
  return {
    "user-agent": UA,
    origin: SITE,
    referer: `${SITE}/`,
    accept: "application/json",
    ...extra,
  };
}

async function getTicket() {
  vlog("POST", `${API}/streams/ticket`);
  const res = await fetchWithRetry(`${API}/streams/ticket`, {
    method: "POST",
    headers: apiHeaders({ "content-type": "application/json" }),
    body: "{}",
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data || typeof data.ticket !== "string") {
    throw new Error(`ticket request failed (HTTP ${res.status})`);
  }
  return data.ticket;
}

/** GET a /streams/... payload. Retries once with a fresh ticket when the ticket is rejected. */
async function streamPayload(pathname) {
  let lastErr = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    const ticket = await getTicket();
    const url = `${API}${pathname}`;
    vlog("GET", url, "(x-stream-ticket)");
    let res;
    try {
      res = await fetch(url, { headers: apiHeaders({ "x-stream-ticket": ticket }) });
    } catch (e) {
      lastErr = e;
      continue;
    }
    const text = await res.text();
    let body = null;
    try {
      body = JSON.parse(text);
    } catch {}
    if (res.ok && body && typeof body.n === "string" && typeof body.d === "string") return body;
    const msg = (body && body.error) || `HTTP ${res.status} from ${pathname}`;
    lastErr = new Error(msg);
    // Same retry rule as the site's UB() helper.
    if (!/ticket|signature|UA mismatch/i.test(msg)) break;
  }
  throw lastErr || new Error(`no payload for ${pathname}`);
}

/**
 * GET a plain API endpoint (no ticket), e.g. /subs/... or /febbox/....
 * `secret` (the Febbox token) is masked in logs and error messages.
 */
async function apiJson(pathname, secret = "") {
  const scrub = (s) => (secret ? String(s).split(secret).join("***") : String(s));
  const safePath = scrub(pathname);
  const url = `${API}${pathname}`;
  vlog("GET", `${API}${safePath}`);
  let res;
  try {
    res = await fetchWithRetry(url, { headers: apiHeaders() });
  } catch (e) {
    throw new Error(scrub((e && e.message) || e));
  }
  const text = await res.text();
  let body = null;
  try {
    body = JSON.parse(text);
  } catch {}
  if (!res.ok) throw new Error(scrub((body && body.error) || `HTTP ${res.status} from ${safePath}`));
  if (body && typeof body === "object" && typeof body.error === "string" && typeof body.url !== "string") {
    throw new Error(scrub(body.error));
  }
  return body;
}

function shapeStream(s) {
  const headers = s.headers && typeof s.headers === "object" ? { ...s.headers } : {};
  return {
    language: s.language || "Auto",
    url: s.url,
    headers,
    // What to send when requesting the HLS URL: the host checks Origin, and
    // some hosts also need the decoded Referer.
    request_headers: { Origin: SITE, ...headers },
  };
}

async function resolveServer(decoder, media, server, febboxToken) {
  const { type, tmdb, season, episode } = media;
  const base = type === "movie" ? `/streams/movie/${tmdb}` : `/streams/tv/${tmdb}/${season}/${episode}`;

  if (server === "febbox") {
    if (!febboxToken) {
      throw new Error("Febbox needs your own Febbox token (--febbox-token or MEOWTV_FEBBOX_TOKEN)");
    }
    const q = `?ui=${encodeURIComponent(febboxToken)}`;
    const p =
      type === "movie" ? `/febbox/movie/${tmdb}${q}` : `/febbox/tv/${tmdb}/${season}/${episode}${q}`;
    const data = await apiJson(p, febboxToken);
    if (!data || typeof data.url !== "string") throw new Error("febbox response has no url");
    return [{ language: "Auto", url: data.url, headers: {}, request_headers: { Origin: SITE } }];
  }

  if (server === "acme") {
    const data = await decoder.deobfuscate(await streamPayload(`${base}?s=acme&list=1`));
    const list = Array.isArray(data && data.streams) ? data.streams : [];
    return list.filter((s) => s && typeof s.url === "string").map((s) => shapeStream(s));
  }

  const data = await decoder.deobfuscate(await streamPayload(`${base}?s=${encodeURIComponent(server)}`));
  if (!data || typeof data.url !== "string") throw new Error("decoded payload has no url");
  return [shapeStream(data)];
}

async function fetchSubtitles(media, langs) {
  const { type, tmdb, season, episode } = media;
  const p = type === "movie" ? `/subs/movie/${tmdb}` : `/subs/tv/${tmdb}/${season}/${episode}`;
  try {
    const data = await apiJson(p);
    if (!Array.isArray(data)) return [];
    return data
      .map((s) => ({
        label: typeof (s && s.label) === "string" ? s.label : "Unknown",
        file: String((s && s.file) ?? ""),
      }))
      .filter((s) => s.file && keepSubtitle(s, langs));
  } catch (e) {
    vlog("subtitles failed:", e && e.message ? e.message : e);
    return [];
  }
}

// ---------------------------------------------------------------------------
// Scrape
// ---------------------------------------------------------------------------

async function scrape({ tmdb, type, season, episode, servers, febboxToken, refresh, langs }) {
  const dec = await ensureDecoder({ refresh });
  const decoder = await createDecoder(dec.wasm);
  const media = { type, tmdb: Number(tmdb), season, episode };
  const picked = [
    ...new Set(
      servers.length
        ? servers
        : [...defaultServers(langs), ...(febboxToken && langs === null ? ["febbox"] : [])]
    ),
  ];

  const results = [];
  for (const id of picked) {
    const meta = SERVERS.find((s) => s.id === id);
    const entry = { server: id, name: meta ? meta.label : id, ok: false, streams: [], error: null };
    try {
      const raw = await resolveServer(decoder, media, id, febboxToken);
      entry.streams = raw.filter((s) => keepStream(s, langs));
      if (entry.streams.length) entry.ok = true;
      else if (raw.length) {
        const found = [...new Set(raw.map((s) => s.language))].join(", ");
        entry.error = `no ${langList(langs)} streams (found: ${found})`;
      } else entry.error = "no streams returned";
    } catch (e) {
      entry.error = e && e.message ? e.message : String(e);
    }
    results.push(entry);
  }

  const subtitles = await fetchSubtitles(media, langs);

  return {
    site: "meowtv.ru",
    media: {
      tmdb_id: Number(tmdb),
      type,
      ...(type === "tv" ? { season: Number(season), episode: Number(episode) } : {}),
    },
    languages: langs, // ["en", "es"] by default; null when --lang all
    decoder: {
      chunk: dec.coreRel,
      wasm_bytes: dec.wasm.length,
      from_cache: dec.fromCache,
      note:
        "Decoded with meowtv.ru's own WebAssembly decoder. Stream hosts check the Origin header: " +
        "send each stream's request_headers when you request its HLS URL. Stream URLs can be tied to " +
        "the caller's IP and expire, so fetch and play them from the same device.",
    },
    results,
    subtitles,
  };
}

async function listInfo({ refresh }) {
  if (refresh) fs.rmSync(CACHE_DIR, { recursive: true, force: true });
  const { coreRel, chunks } = await discoverDecoder();
  const cached = !!readCachedDecoder(cacheKey(coreRel, chunks));
  return {
    site: "meowtv.ru",
    servers: SERVERS.map((s) => ({
      id: s.id,
      name: s.label,
      ...(s.language ? { language: s.language } : {}),
      ...(s.unlabelled ? { unlabelled: true } : {}),
      ...(s.list ? { returns: "list of language streams (list=1)" } : {}),
      ...(s.needsToken ? { note: "needs your own Febbox account token" } : {}),
    })),
    decoder: { core: coreRel, chunks, cached },
  };
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

function usage(code = 2) {
  console.error(
    [
      "Usage:",
      "  bun scrape_meowtv.mjs --tmdb <id> --type movie|tv [--season N --episode N]",
      "  bun scrape_meowtv.mjs --list",
      "Options: --server <id> (repeatable: peak, dcloud, acme, tik, hindi, english, febbox),",
      "         --lang <en,es|all> (default en,es; only labelled streams and subtitles),",
      "         --febbox-token <token>, -o/--output <file>, --verbose, --refresh",
    ].join("\n")
  );
  process.exit(code);
}

async function main() {
  const argv = process.argv.slice(2);
  const args = { servers: [] };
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
    else if (a === "--server") args.servers.push(next());
    else if (a === "--lang") args.lang = next();
    else if (a === "--febbox-token") args.febboxToken = next();
    else if (a === "--output" || a === "-o") args.output = next();
    else if (a === "--verbose" || a === "-v") args.verbose = true;
    else if (a === "--refresh") args.refresh = true;
    else if (a === "--list") args.list = true;
    else if (a === "--help" || a === "-h") usage(0);
    else usage();
  }
  VERBOSE = !!args.verbose;

  if (args.list) {
    const out = await listInfo({ refresh: !!args.refresh });
    if (args.output) fs.writeFileSync(args.output, JSON.stringify(out, null, 2));
    else console.log(JSON.stringify(out, null, 2));
    console.error(`${out.servers.length} servers, decoder chunk ${out.decoder.core} (cached: ${out.decoder.cached})`);
    return;
  }

  const valid = SERVERS.map((s) => s.id);
  for (const id of args.servers) {
    if (!valid.includes(id)) {
      console.error(`unknown server "${id}" (valid: ${valid.join(", ")})`);
      process.exit(2);
    }
  }

  if (!args.tmdb || !args.type) usage();
  if (!["movie", "tv"].includes(args.type)) {
    console.error("--type must be movie or tv");
    process.exit(2);
  }
  if (!/^\d+$/.test(String(args.tmdb))) usage();
  if (args.type === "tv") {
    args.season = args.season ?? "1";
    args.episode = args.episode ?? "1";
    if (!/^\d+$/.test(args.season) || !/^\d+$/.test(args.episode)) usage();
  }
  const febboxToken = args.febboxToken || process.env.MEOWTV_FEBBOX_TOKEN || "";
  const langs = parseLangs(args.lang);

  const out = await scrape({
    tmdb: Number(args.tmdb),
    type: args.type,
    season: args.season,
    episode: args.episode,
    servers: args.servers,
    febboxToken,
    refresh: !!args.refresh,
    langs,
  });

  const okCount = out.results.filter((r) => r.ok).length;
  for (const r of out.results) {
    if (r.ok) {
      const langs = [...new Set(r.streams.map((s) => s.language))].join(", ");
      console.error(`${r.server}: ${r.streams.length} stream(s) [${langs}]`);
    } else {
      console.error(`${r.server}: failed - ${r.error}`);
    }
  }
  console.error(`subtitles: ${out.subtitles.length}`);

  if (args.output) {
    fs.writeFileSync(args.output, JSON.stringify(out, null, 2));
    console.error(`Wrote ${args.output}`);
  } else {
    console.log(JSON.stringify(out, null, 2));
  }
  process.exitCode = okCount > 0 ? 0 : 1;
}

main().catch((e) => {
  console.error("Error:", (e && e.stack) || e);
  process.exit(1);
});
