// MeowTV (meowtv.ru) movie/TV stream resolver, ported from scrape_meowtv.mjs.
//
// 1. POST /streams/ticket -> one-time ticket tied to the caller's User-Agent.
// 2. GET  /streams/movie/<tmdb>?s=<server> or /streams/tv/<tmdb>/<s>/<e>?s=<server>
//    with x-stream-ticket -> encrypted {n, d} payload.
// 3. The site's own decoder (assets/www/meowtv/decoder.wasm, lowered to
//    WebAssembly MVP so Android 10 WebView can compile it) turns the payload
//    into JSON: {language, url, headers} (acme with list=1: {streams:[]}).
// 4. The site lists peak, dcloud, acme, tik, hindi and english. Peak and
//    dcloud give the best-looking streams, but they return unlabelled ("Auto")
//    audio, so they are kept and their real audio language is checked from the
//    HLS manifest later. english (English) and acme (language list) are kept
//    only with an English label; other languages are dropped.
// 5. /subs/... gives WebVTT subtitle files (English only).
// 6. /introdb/segments gives intro/outro skip times for TV episodes (by IMDb id).
import { UA, httpRequest } from "./api.js";
import { normLang, langName } from "./subtitles.js";

const SITE = "https://meowtv.ru";
const API = "https://api.meowtv.ru";

// Peak and Dcloud look best, but they return unlabelled ("Auto") audio, so
// English is checked from the HLS manifest later (resolver.js probe).
const SERVERS = [
  { id: "peak", label: "Peak", autoOk: true },
  { id: "dcloud", label: "Dcloud", autoOk: true },
  { id: "tik", label: "TCloud", autoOk: true },
  { id: "english", label: "English", language: "en" },
  { id: "acme", label: "Acme", list: true },
];
const KEEP_LANGS = new Set(["en"]);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Map a language name or code to a short code: "en", "es", "auto", ... */
function langCode(name) {
  const s = String(name || "").trim().toLowerCase();
  if (!s) return null;
  if (s === "auto") return "auto";
  if (/^(en|eng|english)(\b|$)/.test(s)) return "en";
  if (/^(es|spa|spanish|espa[nñ]ol|latino|castellano)(\b|$)/.test(s)) return "es";
  return s;
}

function apiHeaders(extra = {}) {
  return {
    "user-agent": UA,
    origin: SITE,
    referer: `${SITE}/`,
    accept: "application/json",
    ...extra,
  };
}

async function apiFetch(pathname, { method = "GET", headers = {}, body } = {}) {
  return httpRequest({ url: `${API}${pathname}`, method, headers: apiHeaders(headers), body });
}

// MeowTV's ticket endpoint answers HTTP 520 when ticket calls arrive together.
// Send ticket requests one at a time with a small gap, and retry transient
// failures. Each caller still gets its own one-time ticket.
const TICKET_GAP_MS = 120;
let ticketQueue = Promise.resolve();
let lastTicketAt = 0;

async function getTicket() {
  const job = ticketQueue.then(async () => {
    let lastErr = null;
    for (let attempt = 0; attempt < 4; attempt++) {
      const wait = TICKET_GAP_MS - (Date.now() - lastTicketAt);
      if (wait > 0) await sleep(wait);
      let data = null;
      try {
        data = await apiFetch("/streams/ticket", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
        lastTicketAt = Date.now();
      } catch (e) {
        lastTicketAt = Date.now();
        lastErr = e;
        // A local network error gets one more try; HTTP failures get four.
        if (attempt >= 1) break;
      }
      if (data) {
        let json = null;
        try {
          json = JSON.parse(data.body);
        } catch {}
        if (data.status >= 200 && data.status < 300 && json && typeof json.ticket === "string") return json.ticket;
        lastErr = new Error(`MeowTV ticket request failed (HTTP ${data.status})`);
        if (data.status >= 400 && data.status < 500 && data.status !== 408 && data.status !== 425 && data.status !== 429) break;
      }
      if (attempt < 3) await sleep(300 * (attempt + 1) + Math.floor(Math.random() * 150));
    }
    throw lastErr || new Error("MeowTV ticket request failed");
  });
  ticketQueue = job.catch(() => {});
  return job;
}

/** GET a /streams/... payload; retries transient 5xx/timeouts with a fresh ticket. */
async function streamPayload(pathname) {
  const maxAttempts = 3;
  let lastErr = null;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    let ticket;
    try {
      ticket = await getTicket();
    } catch (e) {
      lastErr = e;
      break; // getTicket already retried transient ticket failures.
    }
    let data;
    try {
      data = await apiFetch(pathname, { headers: { "x-stream-ticket": ticket } });
    } catch (e) {
      lastErr = e;
      if (attempt >= 1) break; // one retry after a network error
      await sleep(500 + Math.floor(Math.random() * 200));
      continue;
    }
    let body = null;
    try {
      body = JSON.parse(data.body);
    } catch {}
    if (data.status >= 200 && data.status < 300 && body && typeof body.n === "string" && typeof body.d === "string") return body;
    const msg = (body && body.error) || `HTTP ${data.status} from ${pathname}`;
    lastErr = new Error(msg);
    const retryable =
      data.status === 408 ||
      data.status === 425 ||
      data.status === 429 ||
      data.status >= 500 ||
      /ticket|signature|UA mismatch/i.test(msg) ||
      !body;
    if (!retryable || attempt + 1 >= maxAttempts) break;
    await sleep(450 * (attempt + 1) + Math.floor(Math.random() * 200));
  }
  throw lastErr || new Error(`no payload for ${pathname}`);
}

/** GET a plain API endpoint (no ticket), e.g. /subs/... or /introdb/.... */
async function apiJson(pathname) {
  const data = await apiFetch(pathname);
  let body = null;
  try {
    body = JSON.parse(data.body);
  } catch {}
  if (data.status < 200 || data.status >= 300) throw new Error((body && body.error) || `HTTP ${data.status} from ${pathname}`);
  if (body && typeof body === "object" && typeof body.error === "string" && typeof body.url !== "string") throw new Error(body.error);
  return body;
}

// ---------------------------------------------------------------------------
// Decoder (site's WebAssembly module, pre-extracted to assets/www/meowtv)
// ---------------------------------------------------------------------------

function createDecoder(wasmBytes) {
  const mod = WebAssembly.compile(wasmBytes);
  const inst = mod.then((m) =>
    WebAssembly.instantiate(m, {
      env: {
        abort(a, b, c, d) {
          throw new Error(`decoder wasm abort at ${a}:${b}:${c}:${d}`);
        },
      },
    })
  );
  return inst.then((i) => {
    const w = i.exports;
    function alloc(str) {
      const len = str.length;
      const ptr = w.__new(len << 1, 2) >>> 0;
      if (!ptr) throw new Error("decoder wasm could not allocate a string");
      const u16 = new Uint16Array(w.memory.buffer);
      for (let j = 0; j < len; j++) u16[(ptr >>> 1) + j] = str.charCodeAt(j);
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
  });
}

let decoderPromise = null;
function getDecoder() {
  if (!decoderPromise) {
    decoderPromise = (async () => {
      const res = await fetch("/meowtv/decoder.wasm");
      if (!res.ok) throw new Error("MeowTV decoder asset is missing");
      return createDecoder(await res.arrayBuffer());
    })().catch((e) => {
      decoderPromise = null;
      throw e;
    });
  }
  return decoderPromise;
}

// ---------------------------------------------------------------------------
// Streams and subtitles
// ---------------------------------------------------------------------------

function shapeStream(s) {
  const headers = s.headers && typeof s.headers === "object" ? { ...s.headers } : {};
  return {
    language: s.language || "Auto",
    url: s.url,
    headers,
    request_headers: { Origin: SITE, ...headers },
  };
}

async function resolveServer(decoder, media, server) {
  const { type, tmdb, season, episode } = media;
  const base = type === "movie" ? `/streams/movie/${tmdb}` : `/streams/tv/${tmdb}/${season}/${episode}`;
  if (server === "acme") {
    const data = decoder.deobfuscate(await streamPayload(`${base}?s=acme&list=1`));
    const list = Array.isArray(data && data.streams) ? data.streams : [];
    return list.filter((s) => s && typeof s.url === "string").map(shapeStream);
  }
  const data = decoder.deobfuscate(await streamPayload(`${base}?s=${encodeURIComponent(server)}`));
  if (!data || typeof data.url !== "string") throw new Error("decoded payload has no url");
  return [shapeStream(data)];
}

async function fetchSubtitles(media) {
  const { type, tmdb, season, episode } = media;
  const p = type === "movie" ? `/subs/movie/${tmdb}` : `/subs/tv/${tmdb}/${season}/${episode}`;
  try {
    const data = await apiJson(p);
    if (!Array.isArray(data)) return [];
    return data
      .map((s) => ({
        label: typeof (s && s.label) === "string" ? s.label : "Subtitle",
        file: String((s && s.file != null ? s && s.file : "")),
        language: langCode(s && s.label) || "",
        headers: {},
      }))
      .filter((s) => s.file && KEEP_LANGS.has(s.language));
  } catch {
    return [];
  }
}

/**
 * Resolve MeowTV streams + English subtitles for a TMDB movie or TV episode.
 * @returns {Promise<{streams:Array, subtitles:Array, errors:string[]}>}
 */
export async function meowtvSources({ type, tmdb, season, episode }) {
  const decoder = await getDecoder();
  const media = {
    type: type === "tv" ? "tv" : "movie",
    tmdb: Number(tmdb),
    season: season != null ? Number(season) : undefined,
    episode: episode != null ? Number(episode) : undefined,
  };
  const subtitles = await fetchSubtitles(media).catch(() => []);
  const settled = await Promise.all(
    SERVERS.map(async (srv) => {
      let raw;
      try {
        raw = await resolveServer(decoder, media, srv.id);
      } catch (e) {
        return { id: srv.id, error: (e && e.message) || String(e) };
      }
      const kept = raw.filter((s) => {
        const lc = langCode(s.language);
        return KEEP_LANGS.has(lc) || (srv.autoOk && lc === "auto");
      });
      if (!kept.length && raw.length) {
        const found = [...new Set(raw.map((s) => s.language))].join(", ");
        return { id: srv.id, error: `No English streams (found: ${found})` };
      }
      return { id: srv.id, label: srv.label, raw: kept };
    })
  );
  const streams = [];
  const errors = [];
  for (const r of settled) {
    if (r.error) {
      errors.push(`${r.id}: ${r.error}`);
      continue;
    }
    for (const s of r.raw || []) {
      const lc = langCode(s.language);
      streams.push({
        source: "meowtv",
        provider: `MeowTV · ${r.label || (SERVERS.find((x) => x.id === r.id) || {}).label || r.id}`,
        server: r.id,
        audioKind: lc,
        audioLabel: lc === "auto" ? "Auto" : langName(lc),
        language: lc,
        label: s.language || "Stream",
        quality: "",
        url: s.url,
        headers: s.request_headers || { Origin: SITE, ...(s.headers || {}) },
        kind: "hls",
        captions: subtitles,
      });
    }
  }
  return { streams, subtitles, errors };
}

function toSec(v) {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  const s = String((v != null ? v : "")).trim();
  if (!s) return NaN;
  if (/^\d+(\.\d+)?$/.test(s)) return Number(s);
  const parts = s.split(":").map(Number);
  if (parts.some((n) => !Number.isFinite(n))) return NaN;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return NaN;
}

/**
 * Intro/outro skip segments from MeowTV's introdb endpoint (TV episodes).
 * @returns {Promise<{intro?:{start:number,end:number}, outro?:{start:number,end:number}}>}
 */
export async function introdbSegments(imdbId, season, episode) {
  if (!imdbId) return {};
  try {
    const data = await apiJson(
      `/introdb/segments?imdb_id=${encodeURIComponent(imdbId)}&season=${encodeURIComponent(season)}&episode=${encodeURIComponent(episode)}`
    );
    const out = {};
    const add = (kind, o) => {
      if (!o || typeof o !== "object" || out[kind]) return;
      const s = toSec((o.start_sec != null ? o.start_sec : o.start));
      const e = toSec((o.end_sec != null ? o.end_sec : o.end));
      if (Number.isFinite(s) && Number.isFinite(e) && e > s) out[kind] = { start: s, end: e };
    };
    if (data && typeof data === "object") {
      add("intro", data.intro);
      add("outro", data.outro);
      if (Array.isArray(data.segments)) {
        for (const seg of data.segments) {
          const k = seg && ((seg.segment_type != null ? seg.segment_type : seg.type));
          if (k === "intro" || k === "outro") add(k, seg);
        }
      }
    }
    return out;
  } catch {
    return {};
  }
}
