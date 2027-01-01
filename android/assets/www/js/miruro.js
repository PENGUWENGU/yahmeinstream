// Miruro (miruro.cx) anime scraper, ported from scrape_miruro.py.
//
// Miruro's SvelteKit watch page ships the full source payload for an episode
// inside its streamed data: resolve(N, () => (function(a,b,c,d){...}(args))).
// The small JSParser below evaluates that literal/assignment subset, so no
// browser embed or API behind Cloudflare is needed.
import { UA, httpText, httpJson } from "./api.js";
import { normLang, langName, isSdhLabel } from "./subtitles.js";

const BASE = "https://miruro.cx";
const HEADERS = {
  "user-agent": UA,
  accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "accept-language": "en-US,en;q=0.9",
};

// ---------------------------------------------------------------------------
// Parser for the JavaScript literal subset used by SvelteKit streamed data
// ---------------------------------------------------------------------------

export class JSParser {
  constructor(text, env) {
    this.s = text;
    this.i = 0;
    this.env = env || {};
  }

  ws() {
    while (this.i < this.s.length && " \t\r\n".includes(this.s[this.i])) this.i++;
  }

  value() {
    this.ws();
    const c = this.s[this.i];
    if (c === undefined) throw new Error("unexpected end of input");
    if (c === "{") return this.obj();
    if (c === "[") return this.arr();
    if (c === '"' || c === "'" || c === "`") return this.string();
    if (c === "-" || (c >= "0" && c <= "9")) return this.number();
    const m = /^[A-Za-z_$][A-Za-z0-9_$]*/.exec(this.s.slice(this.i));
    if (!m) throw new Error(`unexpected ${JSON.stringify(c)} at ${this.i}`);
    const name = m[0];
    this.i += name.length;
    if (name === "true") return true;
    if (name === "false") return false;
    if (name === "null" || name === "undefined") return null;
    if (name === "void") {
      this.value();
      return null;
    }
    this.ws();
    if (this.s[this.i] === ".") {
      const parts = [name];
      while (this.s[this.i] === ".") {
        this.i++;
        const mm = /^[A-Za-z_$][A-Za-z0-9_$]*/.exec(this.s.slice(this.i));
        if (!mm) throw new Error(`bad member at ${this.i}`);
        parts.push(mm[0]);
        this.i += mm[0].length;
      }
      let cur = this.env;
      for (const p of parts) {
        if (Array.isArray(cur)) cur = cur[Number(p)];
        else if (cur && typeof cur === "object") cur = cur[p];
        else cur = undefined;
      }
      return cur === undefined ? null : cur;
    }
    if (this.s[this.i] === "[") {
      this.i++;
      const idx = this.value();
      this.ws();
      this.i++; // "]"
      const cur = this.env[name];
      if (Array.isArray(cur)) return Number(idx) < cur.length ? cur[Number(idx)] : null;
      if (cur && typeof cur === "object") return (cur[idx] != null ? cur[idx] : null);
      return null;
    }
    return Object.prototype.hasOwnProperty.call(this.env, name) ? this.env[name] : null;
  }

  string() {
    const s = this.s;
    const q = s[this.i];
    this.i++;
    let out = "";
    const simple = { n: "\n", t: "\t", r: "\r", b: "\b", f: "\f", v: "\v" };
    while (true) {
      const c = s[this.i];
      if (c === undefined) throw new Error("unterminated string");
      if (c === "\\") {
        const n = s[this.i + 1];
        if (Object.prototype.hasOwnProperty.call(simple, n)) {
          out += simple[n];
          this.i += 2;
        } else if (n === "u") {
          if (s[this.i + 2] === "{") {
            const j = s.indexOf("}", this.i);
            if (j === -1) throw new Error("bad unicode escape");
            out += String.fromCodePoint(parseInt(s.slice(this.i + 3, j), 16));
            this.i = j + 1;
          } else {
            out += String.fromCharCode(parseInt(s.slice(this.i + 2, this.i + 6), 16));
            this.i += 6;
          }
        } else if (n === "\n") {
          this.i += 2;
        } else {
          out += n;
          this.i += 2;
        }
        continue;
      }
      if (c === q) {
        this.i++;
        break;
      }
      out += c;
      this.i++;
    }
    return out;
  }

  number() {
    const m = /^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/.exec(this.s.slice(this.i));
    if (!m) throw new Error(`bad number at ${this.i}`);
    const t = m[0];
    this.i += t.length;
    return /[.eE]/.test(t) ? parseFloat(t) : parseInt(t, 10);
  }

  key() {
    this.ws();
    const c = this.s[this.i];
    if (c === '"' || c === "'" || c === "`") return this.string();
    const m = /^[A-Za-z0-9_$]+/.exec(this.s.slice(this.i));
    if (!m) throw new Error(`bad key at ${this.i}`);
    this.i += m[0].length;
    return m[0];
  }

  obj() {
    this.i++; // "{"
    const out = {};
    while (true) {
      this.ws();
      if (this.s[this.i] === "}") {
        this.i++;
        break;
      }
      const k = this.key();
      this.ws();
      if (this.s[this.i] !== ":") throw new Error(`expected ':' at ${this.i}`);
      this.i++;
      out[k] = this.value();
      this.ws();
      if (this.s[this.i] === ",") this.i++;
      else if (this.s[this.i] === "}") {
        this.i++;
        break;
      }
    }
    return out;
  }

  arr() {
    this.i++; // "["
    const out = [];
    while (true) {
      this.ws();
      if (this.s[this.i] === "]") {
        this.i++;
        break;
      }
      out.push(this.value());
      this.ws();
      if (this.s[this.i] === ",") this.i++;
      else if (this.s[this.i] === "]") {
        this.i++;
        break;
      }
    }
    return out;
  }

  skipStatement() {
    let depth = 0;
    const s = this.s;
    while (this.i < s.length) {
      const c = s[this.i];
      if (c === '"' || c === "'" || c === "`") {
        this.string();
        continue;
      }
      if (c === "(" || c === "[" || c === "{") depth++;
      else if (c === ")" || c === "]" || c === "}") {
        if (depth === 0) return;
        depth--;
      } else if (c === ";" && depth === 0) {
        this.i++;
        return;
      }
      this.i++;
    }
  }
}

/** Run the assignments + return of a devalue `(function(a,b,c,d){...})` body. */
function runStreamedFunction(body, argsEnv) {
  const p = new JSParser(body, argsEnv);
  while (true) {
    p.ws();
    if (p.i >= body.length) return null;
    if (body.startsWith("return", p.i)) {
      p.i += 6;
      return p.value();
    }
    const m = /^([A-Za-z_$][A-Za-z0-9_$]*)\s*[.[]/.exec(body.slice(p.i));
    if (!m) {
      p.skipStatement();
      continue;
    }
    const name = m[1];
    p.i += m[0].length - 1;
    let cur = argsEnv[name];
    while (true) {
      p.ws();
      if (p.i < body.length && body[p.i] === "[") {
        p.i++;
        const idx = p.value();
        p.ws();
        p.i++; // "]"
        if (p.i < body.length && body[p.i] === "=") {
          p.i++;
          const val = p.value();
          if (Array.isArray(argsEnv[name])) argsEnv[name][Number(idx)] = val;
          p.ws();
          if (p.i < body.length && body[p.i] === ";") p.i++;
          break;
        }
        p.skipStatement();
        break;
      }
      if (p.i < body.length && body[p.i] === ".") {
        p.i++;
        const prop = p.key();
        if (p.i < body.length && body[p.i] === "=") {
          p.i++;
          const val = p.value();
          if (cur && typeof cur === "object") cur[prop] = val;
          p.ws();
          if (p.i < body.length && body[p.i] === ";") p.i++;
          break;
        }
        cur = cur && typeof cur === "object" ? cur[prop] : null;
        continue;
      }
      p.skipStatement();
      break;
    }
  }
}

/** Index of the char that closes text[start] (skipping JS strings). -1 if none. */
export function findMatch(text, start, openCh, closeCh) {
  let depth = 0;
  let instr = null;
  let esc = false;
  for (let p = start; p < text.length; p++) {
    const c = text[p];
    if (instr) {
      if (esc) esc = false;
      else if (c === "\\") esc = true;
      else if (c === instr) instr = null;
      continue;
    }
    if (c === '"' || c === "'" || c === "`") instr = c;
    else if (c === openCh) depth++;
    else if (c === closeCh) {
      depth--;
      if (depth === 0) return p;
    }
  }
  return -1;
}

/** Split an array/object body on top-level commas. */
export function splitTopLevel(text) {
  const parts = [];
  let depth = 0;
  let instr = null;
  let esc = false;
  let cur = "";
  for (const c of text) {
    if (instr) {
      cur += c;
      if (esc) esc = false;
      else if (c === "\\") esc = true;
      else if (c === instr) instr = null;
      continue;
    }
    if (c === '"' || c === "'" || c === "`") {
      instr = c;
      cur += c;
    } else if (c === "(" || c === "[" || c === "{") {
      depth++;
      cur += c;
    } else if (c === ")" || c === "]" || c === "}") {
      depth--;
      cur += c;
    } else if (c === "," && depth === 0) {
      parts.push(cur.trim());
      cur = "";
    } else {
      cur += c;
    }
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts;
}

function parseArg(tok) {
  tok = String(tok).trim();
  if (tok === "{}") return {};
  if (tok === "[]") return [];
  const arr = /^Array\((\d+)\)$/.exec(tok);
  if (arr) return new Array(Number(arr[1])).fill(null);
  if (tok === "null" || tok === "undefined" || tok === "void 0") return null;
  if (tok === "true") return true;
  if (tok === "false") return false;
  if (/^-?\d+(?:\.\d+)?$/.test(tok)) return tok.includes(".") ? parseFloat(tok) : parseInt(tok, 10);
  return new JSParser(tok).value();
}

/**
 * Find `resolve(N, () => (function(a,b,c,d){...}(args)))` containing `marker`.
 * Returns the value produced by the streamed function, or null.
 */
export function extractResolved(html, marker, start = 0) {
  const i = html.indexOf(marker, start);
  if (i === -1) return null;
  const r = html.lastIndexOf("resolve(", i);
  if (r === -1 || r < i - 60000) return null;
  const k = html.lastIndexOf("(function(", i);
  if (k === -1 || k < r) return null;
  const openParen = html.indexOf("(", k + 1);
  if (openParen === -1) return null;
  const bodyOpen = html.indexOf("{", openParen);
  if (bodyOpen === -1 || bodyOpen > i) return null;
  const paramsClose = html.indexOf(")", openParen);
  if (paramsClose === -1) return null;
  const params = html
    .slice(openParen + 1, paramsClose)
    .split(",")
    .map((x) => x.trim());
  const end = findMatch(html, bodyOpen, "{", "}");
  if (end === -1) return null;
  const body = html.slice(bodyOpen + 1, end);
  let p = end + 1;
  while (p < html.length && " \t\r\n".includes(html[p])) p++;
  if (p >= html.length || html[p] !== "(") return null;
  const argsEnd = findMatch(html, p, "(", ")");
  if (argsEnd === -1) return null;
  const args = splitTopLevel(html.slice(p + 1, argsEnd)).map(parseArg);
  const env = {};
  params.forEach((name, idx) => {
    env[name] = idx < args.length ? args[idx] : null;
  });
  return runStreamedFunction(body, env);
}

// ---------------------------------------------------------------------------
// Miruro API (AniList search + the same Miruro providers: bee, sun, hop, ...)
// ---------------------------------------------------------------------------
// miruro.cx sits behind a Cloudflare challenge for app requests, so the direct
// page scraper below fails on most networks. This JSON API serves the same
// providers without a browser challenge.
const API_BASE = "https://api.hiyori.tv";
const API_HEADERS = { accept: "application/json", "user-agent": UA };
const API_PROVIDER_ORDER = ["bee", "sun", "hop", "ally", "kiwi", "moo", "knob", "nun", "bun", "cog", "telli", "arc", "zoro", "jet"];
const API_TTL_MS = 5 * 60 * 1000;
const EPISODES_TTL_MS = 10 * 60 * 1000;
const apiCache = new Map();
const searchCache = new Map();

async function apiJson(path, ttlMs = API_TTL_MS) {
  const hit = apiCache.get(path);
  if (hit && Date.now() - hit.ts < ttlMs) return hit.data;
  const url = `${API_BASE}${path}`;
  let data;
  for (let attempt = 0; ; attempt++) {
    try {
      data = await httpJson(url, { headers: API_HEADERS });
      break;
    } catch (e) {
      // The API briefly rate-limits (HTTP 429) or fails during a burst of
      // lookups. Retry once after a short pause so the anime still resolves.
      const transient = /HTTP (429|5\d\d)\b/.test(String((e && e.message) || e));
      if (!transient || attempt >= 1) throw e;
      await new Promise((r) => setTimeout(r, 700));
    }
  }
  if (apiCache.size > 300) apiCache.delete(apiCache.keys().next().value);
  apiCache.set(path, { ts: Date.now(), data });
  return data;
}

function slugifyTitle(s) {
  return String(s || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function normalizeApiItem(item) {
  if (!item || typeof item !== "object" || item.id == null) return null;
  const title = item.title || {};
  const id = String(item.id);
  return {
    id,
    slug: slugifyTitle(title.english || title.romaji || title.native) || id,
    titleRomaji: title.romaji || null,
    titleEnglish: title.english || null,
    titleNative: title.native || null,
    format: item.format || null,
    status: item.status || null,
    year: item.seasonYear != null ? item.seasonYear : null,
    episodeCount: item.episodes != null ? item.episodes : null,
    episodeCounts: null,
    anilistId: Number(item.id) || null,
    tmdbTvId: null,
    tmdbMovieId: null,
    description: item.description || "",
  };
}

async function miruroApiSearch(query) {
  const q = String(query || "").trim();
  if (!q) return [];
  const data = await apiJson(`/search?query=${encodeURIComponent(q)}&per_page=25`);
  const list = Array.isArray(data && data.results) ? data.results : [];
  return list.map(normalizeApiItem).filter(Boolean);
}

function miruroApiEpisodes(id) {
  return apiJson(`/episodes/${encodeURIComponent(String(id))}`, EPISODES_TTL_MS);
}

function apiProviderNames(providers) {
  const rank = (n) => {
    const i = API_PROVIDER_ORDER.indexOf(n);
    return i === -1 ? 100 : i;
  };
  return Object.keys(providers || {}).sort((a, b) => rank(a) - rank(b));
}

/** Episode list from the API answer; one list per track, longest provider wins. */
function apiEpisodesList(data) {
  const providers = (data && data.providers) || {};
  const pick = (track) => {
    let best = [];
    for (const name of Object.keys(providers)) {
      const eps = ((providers[name] || {}).episodes || {})[track];
      if (Array.isArray(eps) && eps.length > best.length) best = eps;
    }
    return best;
  };
  const out = [];
  const seen = new Set();
  for (const ep of [...pick("sub"), ...pick("dub")]) {
    const shaped = shapeEpisode(ep);
    if (!shaped || seen.has(shaped.number)) continue;
    seen.add(shaped.number);
    out.push(shaped);
  }
  out.sort((a, b) => a.number - b.number);
  return out;
}

function apiEpisodeEntry(providers, name, track, number) {
  const list = ((providers[name] || {}).episodes || {})[track];
  const want = Number(number);
  if (!Array.isArray(list)) return null;
  return list.find((e) => e && e.id && Number(e.number) === want) || null;
}

function apiStreamHeaders(st) {
  let ref = st && typeof st.referer === "string" ? st.referer.trim() : "";
  if (!ref) ref = "https://www.miruro.to/";
  const headers = { Referer: ref };
  try {
    headers.Origin = new URL(ref).origin;
  } catch {}
  return headers;
}

async function miruroApiSources({ id, episode = 1, audio = "sub" }) {
  const epNum = Math.max(1, Number(episode) || 1);
  const want = audio === "dub" ? "dub" : "sub";
  const other = want === "dub" ? "sub" : "dub";
  const data = await miruroApiEpisodes(id);
  const providers = (data && data.providers) || {};
  const episodes = apiEpisodesList(data);
  const episodeTitle = (episodes.find((e) => e.number === epNum) || {}).title || "";
  const names = apiProviderNames(providers);
  const streams = [];
  const subtitles = [];
  const skip = {};
  const seenStream = new Set();

  const collect = async (track, limit) => {
    const tasks = [];
    for (const name of names) {
      const entry = apiEpisodeEntry(providers, name, track, epNum);
      if (entry) tasks.push({ name, entry });
      if (tasks.length >= limit) break;
    }
    if (!tasks.length) return [];
    const res = await Promise.all(
      tasks.map(async (t) => {
        try {
          return { ...t, track, watch: await apiJson(`/${String(t.entry.id).replace(/^\/+/, "")}`) };
        } catch {
          return { ...t, track, watch: null };
        }
      })
    );
    return res.filter((r) => r.watch && typeof r.watch === "object");
  };

  const addWatch = (item) => {
    const w = item.watch;
    const provLabel = titleCase(item.name || "miruro");
    const rawStreams = Array.isArray(w.streams) ? w.streams : [];
    const playable = rawStreams.filter((st) => st && st.url && (st.type === "hls" || /\.m3u8(\?|$)/i.test(st.url)));
    const refHeaders = apiStreamHeaders(playable[0] || rawStreams[0] || {});
    // Subtitle files are served by the provider CDN, not the site. Sun subtitle
    // files reject the miruro.to referer that some stream mirrors carry (403),
    // so use a provider referer when the watch payload has one (ultracloud.cc).
    const subRefs = [];
    for (const st of rawStreams) {
      const ref = st && typeof st.referer === "string" ? st.referer.trim() : "";
      if (ref && !subRefs.includes(ref)) subRefs.push(ref);
    }
    const subRef = subRefs.find((r) => !/^https?:\/\/([^/]+\.)?miruro\.[a-z]+/i.test(r)) || "";
    const subHeaders = apiStreamHeaders({ referer: subRef || refHeaders.Referer });
    const caps = [];
    for (const s of Array.isArray(w.subtitles) ? w.subtitles : []) {
      if (!s || !s.file || !keepSubtitle(s)) continue;
      const cap = {
        label: s.label || langName(s.language) || "Subtitle",
        file: s.file,
        language: normLang(s.language) || normLang(s.label) || "en",
        provider: provLabel,
        sdh: s.sdh === true || isSdhLabel(s.label || "") || isSdhLabel(s.file || ""),
        headers: { ...subHeaders },
      };
      caps.push(cap);
      if (!subtitles.some((x) => x.file === cap.file)) subtitles.push({ ...cap });
    }
    for (const st of playable) {
      const key = `${item.track}|${st.url}`;
      if (seenStream.has(key)) continue;
      seenStream.add(key);
      streams.push({
        source: "miruro",
        provider: provLabel,
        audioKind: item.track,
        audioLabel: item.track === "dub" ? "Dub" : "Sub",
        language: item.track,
        label: st.quality || st.server || prettyServer(item.name),
        serverName: st.server || provLabel,
        server: st.server || item.name || "",
        quality: st.quality || "",
        format: st.format || "hls",
        url: st.url,
        headers: apiStreamHeaders(st),
        kind: "hls",
        captions: caps.map((c) => ({ ...c })),
      });
    }
    for (const k of ["intro", "outro"]) {
      if (skip[k]) continue;
      const r = toSkipRange(w[k]);
      if (r) skip[k] = r;
    }
  };

  for (const item of await collect(want, 3)) addWatch(item);
  if (!streams.length) for (const item of await collect(other, 2)) addWatch(item);

  return {
    streams,
    subtitles,
    skip: skip.intro || skip.outro ? skip : {},
    episodes,
    episodeTitle,
    episodeNumber: epNum,
  };
}

function isNumericId(id) {
  return /^\d+$/.test(String(id || "").trim());
}

/** Search Miruro: JSON API first, then the site HTML scraper as fallback. */
export async function miruroSearch(query) {
  const q = String(query || "").trim();
  if (!q) return [];
  const ck = q.toLowerCase();
  const cached = searchCache.get(ck);
  if (cached && Date.now() - cached.ts < API_TTL_MS) return cached.data;
  let results;
  try {
    results = await miruroApiSearch(q);
  } catch {
    try {
      results = await miruroSearchHtml(query);
    } catch (e) {
      throw noteMiruroFailure(e);
    }
  }
  if (searchCache.size > 100) searchCache.delete(searchCache.keys().next().value);
  searchCache.set(ck, { ts: Date.now(), data: results });
  return results;
}

// ---------------------------------------------------------------------------
// miruro.cx scraping (fallback)
// ---------------------------------------------------------------------------

function normalizeSearchItem(item, slugs) {
  if (!item || typeof item !== "object") return null;
  const title = item.title || {};
  const ext = item.external_ids || item.externalIds || {};
  const counts = item.episode_counts || item.episodeCounts || {};
  const mediaId = item.id;
  const first = (v) => (Array.isArray(v) ? v[0] : v);
  const num = (v) => {
    const n = Number(first(v));
    return Number.isFinite(n) && n > 0 ? n : null;
  };
  return {
    id: mediaId,
    slug: slugs[mediaId] || null,
    titleRomaji: title.romaji || null,
    titleEnglish: title.english || null,
    titleNative: title.native || null,
    format: item.format || null,
    status: item.status || null,
    year: (item.season_year != null ? item.season_year : (item.seasonYear != null ? item.seasonYear : null)),
    episodeCount: (item.episode_count != null ? item.episode_count : (item.episodeCount != null ? item.episodeCount : null)),
    episodeCounts: counts && Object.keys(counts).length ? counts : null,
    anilistId: num(ext.anilist),
    tmdbTvId: num(ext.tmdb_tv),
    tmdbMovieId: num(ext.tmdb_movie),
    description: item.description || "",
  };
}

// Cloudflare answers 403 to the app's requests when it wants a browser
// challenge. Stop asking for a short while after that, so the other sources
// (MeowTV, Catflix) are not kept waiting for 20+ failed searches.
const MIRURO_BLOCK_COOLDOWN_MS = 60 * 1000;
let miruroBlockedUntil = 0;

function miruroBlockedError() {
  return new Error("Miruro is not answering right now");
}

function noteMiruroFailure(e) {
  if (/HTTP 403\b/.test(String((e && e.message) || e))) {
    miruroBlockedUntil = Date.now() + MIRURO_BLOCK_COOLDOWN_MS;
    return miruroBlockedError();
  }
  return e;
}

async function miruroSearchHtml(query) {
  if (Date.now() < miruroBlockedUntil) throw miruroBlockedError();
  let html;
  try {
    html = await httpText(`${BASE}/search?q=${encodeURIComponent(query)}`, { headers: HEADERS });
  } catch (e) {
    throw noteMiruroFailure(e);
  }
  const slugs = {};
  for (const m of html.matchAll(/href="\/info\/([A-Za-z0-9_-]+)\/([a-z0-9-]+)"/g)) slugs[m[1]] = m[2];
  const marker = '{type:"data",data:{mode:"anime",items:[';
  const i = html.indexOf(marker);
  const results = [];
  if (i !== -1) {
    const arrStart = html.indexOf("[", i + marker.length - 1);
    const end = arrStart === -1 ? -1 : findMatch(html, arrStart, "[", "]");
    if (arrStart !== -1 && end !== -1) {
      for (const chunk of splitTopLevel(html.slice(arrStart + 1, end))) {
        if (!chunk.startsWith("{")) continue;
        try {
          const item = normalizeSearchItem(new JSParser(chunk).value(), slugs);
          if (item && item.id) results.push(item);
        } catch {}
      }
    }
  }
  return results.slice(0, 25);
}

/** Pick the best Miruro search hit for one or more titles; null when unsure. */
export function pickMiruroResult(results, titles, opts = {}) {
  const norm = (s) =>
    String(s || "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
  const wanted = [...new Set(titles.map(norm).filter(Boolean))];
  if (!wanted.length) return null;
  const namesOf = (r) => [r.titleEnglish, r.titleRomaji, r.titleNative].map(norm).filter(Boolean);
  const type = String((opts && opts.type) || "").toLowerCase();
  // A TV show can share its exact title with an OVA or film (JoJo's Bizarre
  // Adventure), so the requested type must break title ties.
  const formatScore = (r) => {
    const fmt = String(r.format || "").toUpperCase();
    if (type === "tv") {
      if (fmt === "TV" || fmt === "ONA" || fmt === "TV_SHORT") return 14;
      if (fmt === "OVA" || fmt === "MOVIE" || fmt === "SPECIAL") return -18;
    } else if (type === "movie") {
      if (fmt === "MOVIE") return 14;
      if (fmt === "TV" || fmt === "ONA" || fmt === "TV_SHORT") return -12;
    }
    return 0;
  };
  const hits = [];
  for (const r of results || []) {
    if (!r || !r.slug) continue;
    let titleScore = 0;
    for (const n of namesOf(r)) {
      const nb = new Set(n.split(" "));
      for (const w of wanted) {
        if (n === w) {
          titleScore = Math.max(titleScore, 100);
        } else if (w.length >= 4 && (n.startsWith(w) || w.startsWith(n))) {
          const shorter = Math.min(n.length, w.length);
          const longer = Math.max(n.length, w.length);
          if (shorter / longer >= 0.6) titleScore = Math.max(titleScore, 70 + 20 * (shorter / longer));
        } else {
          const wb = new Set(w.split(" "));
          let inter = 0;
          for (const t of wb) if (nb.has(t)) inter++;
          if (!inter) continue;
          const overlap = inter / Math.min(wb.size, nb.size || 1);
          const union = wb.size + nb.size - inter;
          const jaccard = inter / Math.max(union, 1);
          const combined = overlap * 0.5 + jaccard * 0.5;
          if (combined >= 0.75) titleScore = Math.max(titleScore, 55 + 20 * combined);
        }
      }
    }
    if (titleScore > 0) hits.push({ r, titleScore, score: titleScore + formatScore(r) });
  }
  if (!hits.length) return null;
  hits.sort((a, b) => b.score - a.score || b.titleScore - a.titleScore);
  return hits[0].r;
}

/** Find the Miruro entry for a TMDB item: TMDB id first, then title matching. */
export async function findMiruroForItem(item) {
  const queries = [];
  for (const q of [item.title, item.originalTitle]) {
    if (q && !queries.includes(q)) queries.push(q);
  }
  const seen = new Set();
  let blockedErr = null;
  for (const q of queries) {
    let results;
    try {
      results = await miruroSearch(q);
    } catch (e) {
      if (e && e.message === "Miruro is not answering right now") blockedErr = e;
      continue;
    }
    if (!results.length) continue;
    // Exact TMDB id match (TV via tmdb_tv, movies via tmdb_movie).
    const hit = results.find(
      (r) =>
        r.slug &&
        ((item.type === "tv" && r.tmdbTvId && r.tmdbTvId === Number(item.id)) ||
          (item.type === "movie" && r.tmdbMovieId && r.tmdbMovieId === Number(item.id)))
    );
    if (hit) return hit;
    const picked = pickMiruroResult(results, queries, { type: item.type });
    if (picked && !seen.has(picked.id)) return picked;
    seen.add(q);
  }
  if (blockedErr) throw blockedErr;
  return null;
}

const SEASON_NUM_WORDS = {
  one: "1", two: "2", three: "3", four: "4", five: "5", six: "6",
  seven: "7", eight: "8", nine: "9", ten: "10", eleven: "11", twelve: "12",
  first: "1", second: "2", third: "3", fourth: "4", fifth: "5", sixth: "6",
};

function seasonNorm(s) {
  return String(s || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .map((w) => SEASON_NUM_WORDS[w] || w)
    .join(" ");
}

/** Return the real season name (e.g. "STONE OCEAN"), or "" when it is only "Season 5". */
export function seasonDisplayName(name, number) {
  const raw = String(name || "").trim();
  if (!raw) return "";
  const n = seasonNorm(raw);
  if (!n || n === "specials") return "";
  if (/^season \d+$/.test(n) || /^s \d+$/.test(n) || n === String(number || "")) return "";
  return raw;
}

const seasonCandCache = new Map();

/** Order named-season hits for the requested episode. */
function rankSeasonHits(list, episode) {
  const wantEp = Math.max(1, Number(episode) || 1);
  const score = (r) => {
    let sc = 0;
    const fmt = String(r.format || "").toUpperCase();
    if (fmt === "MOVIE" && wantEp > 1) sc -= 80;
    const cnt = Number(r.episodeCount);
    if (Number.isFinite(cnt) && cnt > 0) {
      if (cnt >= wantEp) sc += 20;
      else if (wantEp > 1) sc -= 30;
      if (cnt === 1 && wantEp > 1) sc -= 60;
    }
    if (fmt === "TV" || fmt === "ONA" || fmt === "TV_SHORT") sc += 8;
    // A staged part that has not started yet (4th-6th STAGE) must not come
    // before the finished part that holds the requested episode.
    if (String(r.status || "").toUpperCase() === "NOT_YET_RELEASED") sc -= 80;
    return sc;
  };
  return [...list].sort((a, b) => score(b) - score(a));
}

/**
 * Anime sites often list each named season/cour as its own show
 * ("JoJo's Bizarre Adventure: Steel Ball Run") instead of one long show.
 * Return every matching entry, best first, so the resolver can check that the
 * site really returns the requested episode before playing it.
 */
export async function findMiruroSeasonCandidates(item, seasonName, episode = 1) {
  const sn = seasonNorm(seasonName);
  if (!sn || sn.length < 3) return [];
  const bases = [item.title, item.originalTitle].map(seasonNorm).filter(Boolean);
  if (!bases.length) return [];
  const ck = `${item.key || item.id || ""}|${sn}`;
  const cached = seasonCandCache.get(ck);
  if (cached && Date.now() - cached.ts < 30 * 60 * 1000) return rankSeasonHits(cached.list, episode);
  const queries = [];
  for (const b of [item.title, item.originalTitle]) {
    const q = `${String(b || "").trim()} ${String(seasonName).trim()}`.trim();
    if (q && !queries.includes(q)) queries.push(q);
  }
  if (seasonName && !queries.includes(seasonName)) queries.push(seasonName);
  const STOP = new Set(["season", "part", "the", "and", "with", "from"]);
  const baseWords = new Set();
  for (const b of bases) for (const w of b.split(" ")) if (w.length >= 4 && !STOP.has(w)) baseWords.add(w);
  const words = [...baseWords];
  const namesOf = (r) => [r.titleEnglish, r.titleRomaji, r.titleNative].map(seasonNorm).filter(Boolean);
  const out = [];
  const seen = new Set();
  let okSearches = 0;
  for (const q of queries) {
    let results;
    try {
      results = await miruroSearch(q);
      okSearches++;
    } catch {
      continue;
    }
    for (const r of results || []) {
      if (!r || !r.slug || seen.has(r.id)) continue;
      const titles = namesOf(r);
      const matched = titles.some((n) => {
        if (!n.includes(sn)) return false;
        if (/\b(recap|summary|special|ova)\b/.test(n) && !/\b(recap|summary|special|ova)\b/.test(sn)) return false;
        const nw = new Set(n.split(" "));
        let hits = 0;
        for (const w of baseWords) if (nw.has(w)) hits++;
        const singleBaseInside = words.length === 1 && n.includes(words[0]);
        return hits >= 1 || singleBaseInside;
      });
      if (!matched) continue;
      seen.add(r.id);
      out.push(r);
    }
  }
  // Do not cache an empty answer when every search failed: the network may be back in a moment.
  if (okSearches > 0) seasonCandCache.set(ck, { ts: Date.now(), list: out });
  return rankSeasonHits(out, episode);
}

export async function findMiruroForSeason(item, seasonName) {
  const list = await findMiruroSeasonCandidates(item, seasonName, 1);
  return list[0] || null;
}

async function fetchWatch(mediaId, slug, episode, audio) {
  if (Date.now() < miruroBlockedUntil) throw miruroBlockedError();
  const url = `${BASE}/watch/${mediaId}/${slug}?ep=${episode}&audio=${audio}`;
  let html;
  try {
    html = await httpText(url, { headers: HEADERS });
  } catch (e) {
    throw noteMiruroFailure(e);
  }
  return { url, html };
}

export function getEpisodes(html) {
  const data = extractResolved(html, "return [{episodes:");
  if (Array.isArray(data) && data.length) {
    const eps = data[0] && data[0].episodes;
    return Array.isArray(eps) ? eps : [];
  }
  return [];
}

export function getSourcesPayload(html) {
  const data = extractResolved(html, "return [{episodeNumber:");
  if (Array.isArray(data) && data.length) return data[0];
  return null;
}

const WANTED_SUBTITLE_LANGS = new Set(["en"]);
function keepSubtitle(sub) {
  if (!sub || typeof sub !== "object") return false;
  const code = String(sub.language || "")
    .trim()
    .toLowerCase()
    .replace(/_/g, "-")
    .split("-")[0];
  if (WANTED_SUBTITLE_LANGS.has(code)) return true;
  const label = String(sub.label || "").trim().toLowerCase();
  return label.startsWith("english");
}

function flattenSources(payload) {
  const out = [];
  for (const track of (payload && payload.tracks) || []) {
    if (!track) continue;
    const providers = [];
    for (const prov of track.providers || []) {
      if (!prov) continue;
      const servers = [];
      for (const srv of prov.servers || []) {
        if (!srv) continue;
        const streams = [];
        for (const st of srv.streams || []) {
          if (st && st.url) {
            streams.push({
              url: st.url,
              format: st.format || null,
              quality: (st.quality != null ? st.quality : null),
              resolution: (st.resolution != null ? st.resolution : null),
              codec: (st.codec != null ? st.codec : null),
            });
          }
        }
        servers.push({ server: (srv.server != null ? srv.server : null), headers: srv.headers && typeof srv.headers === "object" ? srv.headers : null, embed: (srv.embed != null ? srv.embed : null), streams });
      }
      const skip = prov.skipTimes;
      const skipOut = {};
      if (skip && typeof skip === "object" && !Array.isArray(skip)) {
        for (const [k, v] of Object.entries(skip)) {
          if (Array.isArray(v) && v.length && v[0] && typeof v[0] === "object") skipOut[k] = v[0];
          else if (v && typeof v === "object" && !Array.isArray(v)) skipOut[k] = v;
        }
      } else if (Array.isArray(skip)) {
        for (const item of skip) if (item && typeof item === "object" && item.kind) skipOut[item.kind] = item;
      }
      providers.push({
        provider: prov.provider || null,
        skipTimes: Object.keys(skipOut).length ? skipOut : null,
        servers,
        subtitles: (prov.subtitles || [])
          .filter(keepSubtitle)
          .map((s) => ({ ...s, sdh: s.sdh === true || isSdhLabel(s.label || "") || isSdhLabel(s.file || "") })),
        thumbnails: (prov.thumbnails != null ? prov.thumbnails : null),
        downloads: prov.downloads || [],
      });
    }
    out.push({ track: track.track || "", providers });
  }
  return { providerOrder: (payload && payload.providerOrder) || [], tracks: out };
}

function toSkipRange(o) {
  if (!o || typeof o !== "object") return null;
  const s = Number((o.start != null ? o.start : (o.startTime != null ? o.startTime : o.start_sec)));
  const e = Number((o.end != null ? o.end : (o.endTime != null ? o.endTime : o.end_sec)));
  return Number.isFinite(s) && Number.isFinite(e) && e > s ? { start: s, end: e } : null;
}

function titleCase(s) {
  return String(s || "")
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

/** "cf01a14a...-cloudflare-1" -> "Cloudflare", "vault-6-direct-3" -> "Vault 6 Direct". */
function prettyServer(s) {
  const raw = String(s || "").trim();
  if (!raw) return "Stream";
  const t = titleCase(raw)
    .replace(/\b[0-9a-f]{16,}\b/gi, " ")
    .replace(/\s+/g, " ")
    .replace(/\s+\d+(\s+\d+)?$/g, " ")
    .trim();
  return t || "Stream";
}

function audioOfTrack(track) {
  return /dub/i.test(String(track || "")) ? "dub" : "sub";
}

function normEpisodeTitle(s) {
  return String(s || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/&/g, " and ")
    .replace(/[\u2018\u2019'`]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function airDiffDays(a, b) {
  const ta = Date.parse(String(a || "").slice(0, 10));
  const tb = Date.parse(String(b || "").slice(0, 10));
  if (!Number.isFinite(ta) || !Number.isFinite(tb)) return null;
  return Math.abs(ta - tb) / 86400000;
}

/**
 * Find the site episode number that matches a TMDB episode by title and air
 * date. Sites often split one anime into separate "stage" entries with their
 * own numbering (Miruro's JoJo Steel Ball Run 2nd-3rd STAGE numbers episode 1
 * as the season's episode 2),
 * so the raw number cannot be trusted. Returns null when nothing matches.
 */
export function matchEpisodeNumber(episodes, wanted) {
  const eps = Array.isArray(episodes) ? episodes : [];
  if (!eps.length || !wanted) return null;
  const wn = Math.max(1, Number(wanted.number) || 1);
  const wt = normEpisodeTitle(wanted.title);
  const wa = String(wanted.airDate || wanted.air_date || "").slice(0, 10);
  const wToks = new Set(wt.split(" ").filter((w) => w.length > 1));
  const scored = [];
  for (const e of eps) {
    if (!e) continue;
    const num = Number(e.number != null ? e.number : e.episodeNumber);
    if (!Number.isFinite(num) || num < 1) continue;
    const et = normEpisodeTitle(e.title || e.name);
    const ea = String(e.airDate || e.air_date || "").slice(0, 10);
    let score = 0;
    if (wa && ea) {
      const dd = airDiffDays(wa, ea);
      if (dd != null && dd <= 0.5) score += 100;
      else if (dd != null && dd <= 2) score += 25;
    }
    if (wt && et) {
      if (et === wt) score += 90;
      else {
        const eToks = new Set(et.split(" ").filter((w) => w.length > 1));
        let inter = 0;
        for (const t of wToks) if (eToks.has(t)) inter++;
        const union = new Set([...wToks, ...eToks]).size || 1;
        const sim = inter / union;
        if (sim >= 0.6) score += 60 * sim;
        else if (inter >= 2) score += 20 * sim;
      }
    }
    if (num === wn) score += 8;
    scored.push({ num, score });
  }
  if (!scored.length) return null;
  scored.sort((a, b) => b.score - a.score || Math.abs(a.num - wn) - Math.abs(b.num - wn) || a.num - b.num);
  return scored[0].score >= 55 ? scored[0].num : null;
}

/** Shape an episode from Miruro's episode list. */
export function shapeEpisode(e) {
  if (!e || typeof e !== "object") return null;
  const number = Number((e.number != null ? e.number : (e.episodeNumber != null ? e.episodeNumber : (e.ep != null ? e.ep : NaN))));
  if (!Number.isFinite(number)) return null;
  return {
    number,
    title: e.title || e.name || "",
    airDate: e.airDate || e.air_date || "",
    image: e.image || e.thumbnail || e.img || "",
  };
}

export async function miruroEpisodes(mediaId, slug, episode = 1, audio = "sub") {
  if (isNumericId(mediaId)) {
    const data = await miruroApiEpisodes(mediaId);
    return apiEpisodesList(data);
  }
  const { html } = await fetchWatch(mediaId, slug, episode, audio);
  return getEpisodes(html).map(shapeEpisode).filter(Boolean);
}

/**
 * Resolve Miruro streams for one episode.
 * @returns {{streams:Array, subtitles:Array, skip:object, episodes:Array, episodeTitle:string, episodeNumber:number}}
 */
export async function miruroSources({ id, slug, episode = 1, audio = "sub" }) {
  if (isNumericId(id)) return miruroApiSources({ id, episode, audio });
  return miruroSourcesHtml({ id, slug, episode, audio });
}

async function miruroSourcesHtml({ id, slug, episode = 1, audio = "sub" }) {
  const { html } = await fetchWatch(id, slug, episode, audio);
  const payload = getSourcesPayload(html);
  if (!payload) throw new Error("Miruro returned no source data");
  const episodes = getEpisodes(html).map(shapeEpisode).filter(Boolean);
  const flat = flattenSources(payload);
  const wantDub = audio === "dub";
  // Requested audio track first, then the other one; provider order is kept.
  const rank = (t) => ((audioOfTrack(t.track) === "dub") === wantDub ? 0 : 1);
  const tracks = [...flat.tracks].sort((a, b) => rank(a) - rank(b));

  const streams = [];
  const subtitles = [];
  let skip = {};
  for (const t of tracks) {
    const kind = audioOfTrack(t.track);
    for (const prov of t.providers) {
      const provHeaders = {};
      for (const srv of prov.servers) if (srv.headers && typeof srv.headers === "object") Object.assign(provHeaders, srv.headers);
      const caps = prov.subtitles.map((s) => ({
        label: s.label || langName(s.language) || "Subtitle",
        file: s.file,
        language: normLang(s.language) || normLang(s.label),
        provider: titleCase(prov.provider || ""),
        sdh: s.sdh === true || isSdhLabel(s.label || "") || isSdhLabel(s.file || ""),
        headers: { ...provHeaders },
      }));
      for (const c of caps) {
        if (c.file && !subtitles.some((x) => x.file === c.file)) subtitles.push({ ...c });
      }
      for (const srv of prov.servers) {
        for (const st of srv.streams) {
          streams.push({
            source: "miruro",
            provider: titleCase(prov.provider || "miruro"),
            audioKind: kind,
            audioLabel: kind === "dub" ? "Dub" : "Sub",
            language: kind,
            label: st.quality || st.resolution || prettyServer(srv.server),
            serverName: prettyServer(srv.server),
            server: srv.server || "",
            quality: st.quality || st.resolution || "",
            format: st.format || "",
            url: st.url,
            headers: srv.headers && typeof srv.headers === "object" ? { ...srv.headers } : {},
            kind: /\.m3u8(\?|$)/i.test(st.url) || /hls/i.test(String(st.format || "")) ? "hls" : "file",
            captions: caps.map((c) => ({ ...c })),
          });
        }
      }
      if (prov.skipTimes) {
        for (const k of ["intro", "outro", "recap"]) {
          if (!skip[k]) {
            const r = toSkipRange(prov.skipTimes[k]);
            if (r) skip[k] = r;
          }
        }
      }
    }
  }
  const epNum = Number((payload.episodeNumber != null ? payload.episodeNumber : episode));
  return {
    streams,
    subtitles,
    skip: skip.intro || skip.outro ? skip : {},
    episodes,
    episodeTitle: (episodes.find((e) => e.number === epNum) || {}).title || "",
    episodeNumber: epNum,
  };
}
