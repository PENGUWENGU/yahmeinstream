#!/usr/bin/env bun
// Dev server for the ZStream web app (browser testing only).
// It serves android/assets/www and mirrors the Android app's LocalServer API:
//   POST /api/http            {url, method, headers, body} -> {status, headers, body, finalUrl}
//   POST /api/hls-register    {headers, audio}           -> {id}
//   POST /api/hls-audio       {url, headers, audio}      -> audio tracks in a stream
//   GET  /hls?id=<id>&u=<b64url>                           -> proxied media / rewritten m3u8
//   GET  /update.json and /ZStream.apk                     -> files from dist/ (for in-app update tests)
//   POST /api/elevenlabs/transcribe  {audio, mime, key}   -> ElevenLabs speech-to-text proxy (word timestamps)
//   ANY  /mock/catflix/...  and  /mock/meowtv/...          -> in-memory mock accounts for offline tests
//        (reach them through /api/http with a URL on this server, e.g. http://127.0.0.1:8787/mock/catflix/auth/status)
// Env: ELEVENLABS_API_KEY (default key to use), ELEVENLABS_API_URL (override the ElevenLabs endpoint, e.g. a test mock)
import fs from "node:fs";
import path from "node:path";
import { createHash, randomBytes } from "node:crypto";
import { filterTs, isTs, tsAudioInfo, unwrapImageTs } from "./ts_audio.mjs";

const ROOT = path.resolve(import.meta.dir, "../android/assets/www");
const DIST = path.resolve(import.meta.dir, "../dist");
const PORT = Number(process.env.ZS_PORT || 8787);
const HOST = process.env.ZS_HOST || "127.0.0.1";
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".wasm": "application/wasm",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
};

const headerSets = new Map();
let headerSeq = 0;
const headerSet = (id) => headerSets.get(id) || { headers: {}, audio: "" };

function fetchHeaders(base, extra) {
  const h = new Headers();
  for (const [k, v] of Object.entries(base || {})) h.set(k, String(v));
  for (const [k, v] of Object.entries(extra || {})) h.set(k, String(v));
  if (!h.has("user-agent")) h.set("user-agent", UA);
  return h;
}

/** Follow a master playlist to its first variant, or return the media playlist itself. */
async function mediaPlaylist(url, headers) {
  let current = url;
  for (let hop = 0; hop < 4; hop++) {
    const res = await fetch(current, { headers: fetchHeaders(headers), redirect: "follow", signal: AbortSignal.timeout(30000) });
    const text = await res.text();
    const finalUrl = res.url || current;
    if (!text.trimStart().startsWith("#EXTM3U")) {
      return { text: null, finalUrl, manifestText: text, res };
    }
    const lines = text.split(/\r?\n/).map((l) => l.trim());
    const media = [];
    for (const line of lines) {
      if (!line.startsWith("#EXT-X-MEDIA:") || !/TYPE=AUDIO/i.test(line)) continue;
      const lang = (/LANGUAGE="([^"]*)"/i.exec(line) || [])[1] || "";
      const name = (/NAME="([^"]*)"/i.exec(line) || [])[1] || "";
      media.push({ raw: lang.toLowerCase(), name });
    }
    if (media.length) return { kind: "renditions", tracks: media, finalUrl };
    if (/#EXT-X-STREAM-INF/i.test(text)) {
      const next = lines.find((l) => l && !l.startsWith("#"));
      if (!next) break;
      current = new URL(next, finalUrl).href;
      continue;
    }
    const seg = lines.find((l) => l && !l.startsWith("#"));
    if (!seg) break;
    return { kind: "playlist", segmentUrl: new URL(seg, finalUrl).href, finalUrl };
  }
  return { kind: "none" };
}

// The PAT/PMT repeat many times per second, so the start of the first segment is enough to read the audio tracks.
const PROBE_BYTES = 256 * 1024;

/** Read at most `max` bytes of a response body, then drop the rest of the download. */
async function readHead(res, max) {
  if (!res.body) return new Uint8Array(0);
  const reader = res.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (total < max) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || !value.length) continue;
      chunks.push(value);
      total += value.length;
    }
  } finally {
    try {
      await reader.cancel();
    } catch {}
  }
  const out = new Uint8Array(Math.min(total, max));
  let w = 0;
  for (const c of chunks) {
    const n = Math.min(c.length, out.length - w);
    if (n <= 0) break;
    out.set(c.subarray(0, n), w);
    w += n;
  }
  return out.subarray(0, w);
}

/** Audio tracks of an HLS stream (MPEG-TS audio languages, or EXT-X-MEDIA names). */
async function streamAudioInfo(url, headers, pref) {
  try {
    const info = await mediaPlaylist(url, headers);
    if (info.kind === "renditions") return { kind: "renditions", tracks: info.tracks };
    let segUrl = info.kind === "playlist" ? info.segmentUrl : url;
    const res = await fetch(segUrl, { headers: fetchHeaders(headers), redirect: "follow", signal: AbortSignal.timeout(30000) });
    if (!res.ok) return { kind: "none", tracks: [] };
    const buf = await readHead(res, PROBE_BYTES);
    const tsBuf = unwrapImageTs(buf) || buf;
    if (!isTs(tsBuf)) return { kind: "none", tracks: [] };
    const t = tsAudioInfo(tsBuf, pref);
    if (!t) return { kind: "none", tracks: [] };
    return { kind: "ts", tracks: t.tracks, selected: t.selected, selectedIndex: t.selectedIndex };
  } catch {
    return { kind: "none", tracks: [] };
  }
}

const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), { status, headers: { "content-type": "application/json; charset=utf-8" } });

const b64url = (s) => Buffer.from(s, "utf8").toString("base64url");
const unb64url = (s) => Buffer.from(s, "base64url").toString("utf8");
const proxied = (id, url) => `/hls?id=${encodeURIComponent(id)}&u=${b64url(url)}`;

function rewritePlaylist(text, baseUrl, id) {
  const out = [];
  for (const raw of text.split(/\r?\n/)) {
    if (!raw.trim()) continue;
    if (raw.startsWith("#")) {
      out.push(
        raw.replace(/URI="([^"]+)"/g, (m, uri) => {
          try {
            return `URI="${proxied(id, new URL(uri, baseUrl).href)}"`;
          } catch {
            return m;
          }
        })
      );
    } else {
      try {
        out.push(proxied(id, new URL(raw.trim(), baseUrl).href));
      } catch {
        out.push(raw);
      }
    }
  }
  return out.join("\n") + "\n";
}

// ---------------------------------------------------------------------------
// Mock accounts (Catflix + MeowTV) for offline tests
// ---------------------------------------------------------------------------

const mocks = {
  users: new Map(), // id -> user (both services share the id space, service field says which)
  tokens: new Map(), // token -> {service, id}
  seq: 1000,
};
const sha256 = (s) => createHash("sha256").update(String(s)).digest("hex");
const newToken = (p) => p + randomBytes(12).toString("hex");
const nextMockId = () => ++mocks.seq;

function mockSend(status, obj) {
  return { status, headers: { "content-type": "application/json; charset=utf-8" }, text: JSON.stringify(obj) };
}

function mockAuth(service, headers) {
  const raw = headers.authorization || headers.Authorization || "";
  const m = /^Bearer\s+(.+)$/i.exec(String(raw));
  if (!m) return null;
  const t = mocks.tokens.get(m[1].trim());
  if (!t || t.service !== service) return null;
  return mocks.users.get(t.id) || null;
}

function publicCatUser(u) {
  return { id: u.id, username: u.username, nickname: u.nickname, profile: u.profile };
}
function publicMwUser(u) {
  return { id: u.id, username: u.username, displayName: u.displayName, email: u.email };
}

function mockCatflix(method, sub, query, headers, body) {
  const p = sub.replace(/^\/+|\/+$/g, "").split("/");
  const seg = (i) => decodeURIComponent(p[i] ?? "");
  if (method === "POST" && p[0] === "auth" && p[1] === "password" && (p[2] === "register" || p[2] === "login")) {
    const username = String(body.username || "").trim();
    const password = String(body.password || "");
    const device = String(body.device || "Fire TV");
    if (!username || !password) return mockSend(400, { message: "Invalid request body" });
    let u = [...mocks.users.values()].find((x) => x.service === "catflix" && x.username.toLowerCase() === username.toLowerCase());
    if (p[2] === "register") {
      if (u) return mockSend(409, { message: "Username already taken" });
      if (password.length < 8) return mockSend(400, { message: "Password must be at least 8 characters" });
      u = {
        id: String(nextMockId()),
        service: "catflix",
        username,
        password,
        nickname: username,
        profile: body.profile && typeof body.profile === "object" ? body.profile : { colorA: "#ff8a2a", colorB: "#0a54ff", icon: "cat" },
        bookmarks: [],
        progress: [],
        history: [],
        settings: {},
      };
      mocks.users.set(u.id, u);
    } else {
      if (!u || u.password !== password) return mockSend(401, { message: "Unauthorized" });
    }
    const sid = "s" + nextMockId();
    const token = newToken("cf_");
    mocks.tokens.set(token, { service: "catflix", id: u.id });
    return mockSend(200, { token, user: publicCatUser(u), session: { id: sid, device, userId: u.id, expiresAt: new Date(Date.now() + 30 * 864e5).toISOString() } });
  }
  const me = mockAuth("catflix", headers);
  if (p[0] === "auth" && p[1] === "status" && method === "GET") {
    if (!me) return mockSend(401, { message: "Unauthorized" });
    return mockSend(200, { username: me.username, hasPassword: true, hasPasskey: false });
  }
  if (p[0] === "sessions" && method === "DELETE") return mockSend(200, { ok: true });
  if (!me) return mockSend(401, { message: "Unauthorized" });
  if (p[0] === "users" && p[1] === "me" && method === "GET") return mockSend(200, publicCatUser(me));
  if (p[0] === "users" && p[2] === "settings") {
    if (method === "GET") return mockSend(200, me.settings || {});
    if (method === "PUT") {
      me.settings = { ...(me.settings || {}), ...(body || {}) };
      return mockSend(200, me.settings);
    }
  }
  if (p[0] !== "users" || !p[2]) return mockSend(404, { error: true, statusCode: 404, message: "Not Found" });
  if (decodeURIComponent(p[1]) !== String(me.id)) return mockSend(403, { message: "Forbidden" });
  const coll = p[2];
  const TMDB = /^\/users\/[^/]+\/(bookmarks|progress|watch-history)\/([^/]+)$/;
  const mItem = TMDB.exec("/" + p.join("/"));

  if (method === "GET" && ["bookmarks", "progress", "watch-history"].includes(coll) && !mItem) {
    const key = coll === "watch-history" ? "history" : coll;
    return mockSend(200, { items: me[key] || [], nextCursor: null });
  }
  if (mItem) {
    const kind = mItem[1];
    const tmdbId = decodeURIComponent(mItem[2]);
    const listKey = kind === "watch-history" ? "history" : kind;
    const list = me[listKey] || (me[listKey] = []);
    const isTv = (body && (body.meta?.type === "show" || body.seasonNumber != null || body.episodeNumber != null)) || kind !== "bookmarks";
    const se = body ? { season: Number(body.seasonNumber) || 0, episode: Number(body.episodeNumber) || 0 } : { season: 0, episode: 0 };
    const sameEpisode = (x) => {
      if (String(x.tmdbId) !== String(tmdbId)) return false;
      if (kind === "bookmarks") return true;
      if (!(x.meta && x.meta.type === "show") && !x.seasonNumber && !x.season) return true;
      return (Number(x.seasonNumber) || 0) === se.season && (Number(x.episodeNumber) || 0) === se.episode;
    };
    if (method === "POST" && kind === "bookmarks") {
      const i = list.findIndex(sameEpisode);
      const entry = { ...(body || {}), tmdbId };
      if (i >= 0) list[i] = entry;
      else list.push(entry);
      return mockSend(200, { ok: true });
    }
    if (method === "PUT" && (kind === "progress" || kind === "watch-history")) {
      const i = list.findIndex(sameEpisode);
      const entry = { ...(body || {}), tmdbId, updatedAt: new Date().toISOString() };
      if (kind === "watch-history") entry.watchedAt = entry.watchedAt || new Date().toISOString();
      if (i >= 0) list[i] = entry;
      else list.push(entry);
      return mockSend(200, { ok: true });
    }
    if (method === "DELETE") {
      const matchAll = kind === "bookmarks" || !isTv || se.season === 0 && se.episode === 0;
      for (let i = list.length - 1; i >= 0; i--) {
        const x = list[i];
        if (String(x.tmdbId) !== String(tmdbId)) continue;
        if (matchAll || ((Number(x.seasonNumber) || 0) === se.season && (Number(x.episodeNumber) || 0) === se.episode)) list.splice(i, 1);
      }
      return mockSend(200, { ok: true });
    }
  }
  return mockSend(404, { error: true, statusCode: 404, message: "Not Found" });
}

const MOCK_ALTCHA = (() => {
  const salt = "zstream-mock?expires=4102444800&";
  const number = 4242;
  return { algorithm: "SHA-256", challenge: sha256(salt + number), maxnumber: 100000, salt, signature: "zstream-mock-signature" };
})();

function mockAltchaOk(payload) {
  try {
    const j = JSON.parse(Buffer.from(String(payload || ""), "base64").toString("utf8"));
    if (!j || typeof j.salt !== "string" || j.number == null || typeof j.challenge !== "string") return false;
    return sha256(j.salt + j.number) === j.challenge;
  } catch {
    return false;
  }
}

function mockMeowtv(method, sub, query, headers, body) {
  const p = sub.replace(/^\/+|\/+$/g, "").split("/");
  const seg = (i) => decodeURIComponent(p[i] ?? "");
  if (method === "GET" && p[0] === "altcha" && p[1] === "challenge") return mockSend(200, MOCK_ALTCHA);
  if (method === "POST" && p[0] === "auth" && (p[1] === "login" || p[1] === "signup")) {
    if (!body || !mockAltchaOk(body.altcha)) return mockSend(400, { error: "Captcha verification failed" });
    if (p[1] === "login") {
      const ident = String(body.identifier || "").trim().toLowerCase();
      const u = [...mocks.users.values()].find((x) => x.service === "meowtv" && (x.username.toLowerCase() === ident || String(x.email || "").toLowerCase() === ident));
      if (!u || u.password !== String(body.password || "")) return mockSend(401, { error: "Invalid credentials" });
      const token = newToken("mw_");
      mocks.tokens.set(token, { service: "meowtv", id: u.id });
      return mockSend(200, { token, user: publicMwUser(u) });
    }
    const email = String(body.email || "").trim();
    const username = String(body.username || "").trim();
    const password = String(body.password || "");
    if (!email || !username || password.length < 8) return mockSend(400, { error: "Invalid request body" });
    const dup = [...mocks.users.values()].find((x) => x.service === "meowtv" && (x.username.toLowerCase() === username.toLowerCase() || String(x.email || "").toLowerCase() === email.toLowerCase()));
    if (dup) return mockSend(409, { error: "Username or email already taken" });
    const u = { id: String(nextMockId()), service: "meowtv", username, email, password, displayName: String(body.displayName || username), watchlist: [], progress: [] };
    mocks.users.set(u.id, u);
    const token = newToken("mw_");
    mocks.tokens.set(token, { service: "meowtv", id: u.id });
    return mockSend(200, { token, user: publicMwUser(u) });
  }
  if (method === "POST" && p[0] === "auth" && p[1] === "logout") return mockSend(200, { ok: true });
  const me = mockAuth("meowtv", headers);
  if (!me) return mockSend(401, { error: "Unauthorized" });
  if (method === "GET" && p[0] === "auth" && p[1] === "me") return mockSend(200, { user: publicMwUser(me) });
  if (p[0] === "profile") {
    if (method === "PATCH") Object.assign(me, { displayName: body.displayName || me.displayName, themeId: body.themeId, showLastEpisodeOnly: body.showLastEpisodeOnly, bannerId: body.bannerId });
    return mockSend(200, { user: publicMwUser(me) });
  }
  if (p[0] === "watchlist") {
    me.watchlist = me.watchlist || [];
    if (method === "GET" && !p[1]) return mockSend(200, { items: me.watchlist });
    if (method === "POST" && !p[1]) {
      const dup = me.watchlist.find((x) => String(x.media_id) === String(body.media_id) && x.media_type === body.media_type);
      if (dup) return mockSend(409, { error: "Already in watchlist" });
      const item = { id: "w" + nextMockId(), ...body, added_at: new Date().toISOString() };
      me.watchlist.push(item);
      return mockSend(200, { id: item.id, item });
    }
    if (p[1]) {
      const id = seg(1);
      const i = me.watchlist.findIndex((x) => String(x.id) === String(id));
      if (i < 0) return mockSend(404, { error: "Not found" });
      if (method === "DELETE") {
        me.watchlist.splice(i, 1);
        return mockSend(200, { ok: true });
      }
      if (method === "PATCH") {
        me.watchlist[i] = { ...me.watchlist[i], status: body.status };
        return mockSend(200, { item: me.watchlist[i] });
      }
    }
  }
  if (p[0] === "progress") {
    me.progress = me.progress || [];
    if (method === "GET" && !p[1]) return mockSend(200, { items: me.progress });
    if (method === "POST" && !p[1]) {
      const same = (x) => String(x.media_id) === String(body.media_id) && x.media_type === body.media_type && (Number(x.season) || 0) === (Number(body.season) || 0) && (Number(x.episode) || 0) === (Number(body.episode) || 0);
      const i = me.progress.findIndex(same);
      const item = { id: (i >= 0 && me.progress[i].id) || "pg" + nextMockId(), ...body, updated_at: new Date().toISOString() };
      if (i >= 0) me.progress[i] = item;
      else me.progress.push(item);
      return mockSend(200, { id: item.id, item });
    }
    if (method === "DELETE" && p[1]) {
      const id = seg(1);
      me.progress = me.progress.filter((x) => String(x.id) !== String(id));
      return mockSend(200, { ok: true });
    }
  }
  return mockSend(404, { error: "Not Found" });
}

/** Run a mock request. `rest` is the path after /mock/<service>. */
function mockRequest(service, method, fullPath, headers, bodyText) {
  const u = new URL(fullPath, "http://mock.local");
  const rest = u.pathname.replace(/^\/mock\/[^/]+/, "") || "/";
  let body = null;
  if (bodyText) {
    try {
      body = JSON.parse(bodyText);
    } catch {
      body = null;
    }
  }
  try {
    return service === "catflix" ? mockCatflix(method, rest, u.searchParams, headers, body) : mockMeowtv(method, rest, u.searchParams, headers, body);
  } catch (e) {
    return mockSend(500, { error: String((e && e.message) || e) });
  }
}

// ---------------------------------------------------------------------------
// ElevenLabs speech-to-text proxy (subtitle auto-sync)
// ---------------------------------------------------------------------------

async function handleTranscribe(req) {
  let data;
  try {
    data = await req.json();
  } catch {
    return json({ ok: false, error: "bad_request" }, 400);
  }
  if (!data || typeof data.audio !== "string" || !data.audio) return json({ ok: false, error: "no_audio" }, 400);
  const key = String(data.key || process.env.ELEVENLABS_API_KEY || "").trim();
  if (!key) return json({ ok: false, error: "no_key" });
  try {
    const bytes = Buffer.from(data.audio, "base64");
    const form = new FormData();
    form.append("file", new Blob([bytes], { type: data.mime || "audio/webm" }), "audio.webm");
    form.append("model_id", process.env.ELEVENLABS_MODEL || "scribe_v1");
    form.append("timestamps_granularity", "word");
    if (data.language) form.append("language_code", String(data.language));
    const endpoint = process.env.ELEVENLABS_API_URL || "https://api.elevenlabs.io/v1/speech-to-text";
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "xi-api-key": key },
      body: form,
      signal: AbortSignal.timeout(90000),
    });
    const text = await res.text();
    if (!res.ok) {
      let detail = text.slice(0, 300);
      try {
        detail = JSON.parse(text).detail?.message || JSON.parse(text).detail || detail;
      } catch {}
      return json({ ok: false, error: res.status === 401 || res.status === 403 ? "bad_key" : `elevenlabs_${res.status}`, detail: String(detail) });
    }
    let out;
    try {
      out = JSON.parse(text);
    } catch {
      return json({ ok: false, error: "bad_response" });
    }
    const words = (Array.isArray(out.words) ? out.words : [])
      .filter((w) => w && typeof (w.text ?? w.word) === "string" && Number.isFinite(Number(w.start)) && (!w.type || w.type === "word"))
      .map((w) => ({ text: String(w.text ?? w.word), start: Number(w.start), end: Number.isFinite(Number(w.end)) ? Number(w.end) : Number(w.start) }));
    return json({ ok: true, words, text: out.text || "", language: out.language_code || data.language || "" });
  } catch (e) {
    return json({ ok: false, error: "elevenlabs_unreachable", detail: String((e && e.message) || e).slice(0, 200) });
  }
}

async function handleHttp(req) {
  let data;
  try {
    data = await req.json();
  } catch {
    return json({ error: "bad request" }, 400);
  }
  if (!data || typeof data.url !== "string" || !/^https?:\/\//i.test(data.url)) {
    return json({ error: "bad url" });
  }
  const headers = new Headers();
  for (const [k, v] of Object.entries(data.headers || {})) headers.set(k, String(v));
  const method = String(data.method || "GET").toUpperCase();
  let body;
  if (data.body != null && method !== "GET" && method !== "HEAD") {
    body = typeof data.body === "string" ? data.body : JSON.stringify(data.body);
  }
  // Same-server mock endpoints (/mock/catflix/..., /mock/meowtv/...) are answered in memory.
  try {
    const target = new URL(data.url);
    const mm = /^\/mock\/(catflix|meowtv)(\/|$)/.exec(target.pathname);
    // The app may be reached through a preview hostname (the dev server sees a
    // different host on the inside), so /mock/... paths always use the mocks.
    if (mm) {
      const hobj = {};
      headers.forEach((v, k) => {
        hobj[k] = v;
      });
      const r = mockRequest(mm[1], method, target.pathname + target.search, hobj, body);
      return json({ status: r.status, headers: r.headers, body: r.text, finalUrl: data.url });
    }
  } catch {}
  try {
    const res = await fetch(data.url, { method, headers, body, redirect: "follow", signal: AbortSignal.timeout(45000) });
    const text = await res.text();
    return json({
      status: res.status,
      headers: Object.fromEntries(res.headers),
      body: text,
      finalUrl: res.url,
    });
  } catch (e) {
    return json({ error: String((e && e.message) || e) });
  }
}

async function handleHls(url, req) {
  const id = url.searchParams.get("id") || "";
  let target = "";
  try {
    target = unb64url(url.searchParams.get("u") || "");
  } catch {}
  if (!target || !/^https?:\/\//i.test(target)) return new Response("bad url", { status: 400 });
  const set = headerSet(id);
  const headers = fetchHeaders(set.headers);
  const range = req.headers.get("range");
  // A filtered segment is rebuilt as a whole, so Range is not forwarded for it.
  if (range && !set.audio) headers.set("range", range);
  try {
    const res = await fetch(target, { headers, redirect: "follow", signal: AbortSignal.timeout(45000) });
    const ct = (res.headers.get("content-type") || "").toLowerCase();
    const looksM3u8 =
      ct.includes("mpegurl") || /\.m3u8(\?|$)/i.test(target) || /\.m3u8(\?|$)/i.test(res.url || "");
    if (looksM3u8) {
      const text = await res.text();
      if (text.trimStart().startsWith("#EXTM3U")) {
        return new Response(rewritePlaylist(text, res.url, id), {
          status: 200,
          headers: { "content-type": "application/vnd.apple.mpegurl", "cache-control": "no-store" },
        });
      }
      return new Response(text, {
        status: res.status,
        headers: { "content-type": ct || "text/plain; charset=utf-8" },
      });
    }
    const buf = await res.arrayBuffer();
    // Some CDNs wrap the TS packets in an image (a tiny PNG/WebP cover plus
    // the video packets). Strip the image part so hls.js gets plain TS.
    const tsBytes = unwrapImageTs(new Uint8Array(buf));
    if (tsBytes) {
      if (set.audio && res.status < 400) {
        let picked = null;
        try {
          picked = filterTs(tsBytes, set.audio);
        } catch {}
        if (picked) {
          return new Response(picked, {
            status: res.status,
            headers: { "content-type": "video/mp2t", "cache-control": "no-store" },
          });
        }
      }
      return new Response(tsBytes, {
        status: res.status,
        headers: { "content-type": "video/mp2t", "cache-control": "no-store" },
      });
    }
    // Multi-audio MPEG-TS: keep only the audio track for the wanted language.
    const wantAudio = set.audio && res.status < 400;
    if (wantAudio) {
      const bytes = new Uint8Array(buf);
      let picked = null;
      try {
        picked = filterTs(bytes, set.audio);
      } catch {}
      if (picked) {
        return new Response(picked, {
          status: res.status,
          headers: { "content-type": "video/mp2t", "cache-control": "no-store" },
        });
      }
      return new Response(bytes, {
        status: res.status,
        headers: { "content-type": ct || "application/octet-stream", "cache-control": "no-store" },
      });
    }
    const h = { "content-type": ct || "application/octet-stream", "cache-control": "no-store" };
    for (const k of ["content-range", "accept-ranges", "content-length"]) {
      const v = res.headers.get(k);
      if (v) h[k] = v;
    }
    return new Response(buf, { status: res.status, headers: h });
  } catch (e) {
    return new Response("proxy error: " + String((e && e.message) || e), { status: 502 });
  }
}

Bun.serve({
  port: PORT,
  hostname: HOST,
  idleTimeout: 120,
  async fetch(req) {
    const url = new URL(req.url);
    if (url.pathname === "/api/http" && req.method === "POST") return handleHttp(req);
    if (url.pathname === "/api/elevenlabs/transcribe" && req.method === "POST") return handleTranscribe(req);
    if (url.pathname.startsWith("/mock/") && (url.pathname.startsWith("/mock/catflix") || url.pathname.startsWith("/mock/meowtv"))) {
      const svc = url.pathname.split("/")[2];
      const hobj = {};
      req.headers.forEach((v, k) => {
        hobj[k.toLowerCase()] = v;
      });
      const r = mockRequest(svc, req.method, url.pathname + url.search, hobj, await req.text());
      return new Response(r.text, { status: r.status, headers: r.headers });
    }
    if (url.pathname === "/api/hls-register" && req.method === "POST") {
      let data;
      try {
        data = await req.json();
      } catch {
        return json({ error: "bad request" }, 400);
      }
      const id = "h" + ++headerSeq;
      headerSets.set(id, {
        headers: data && typeof data.headers === "object" && data.headers ? { ...data.headers } : {},
        audio: data && typeof data.audio === "string" ? data.audio : "",
      });
      return json({ id });
    }
    if (url.pathname === "/api/hls-audio" && req.method === "POST") {
      let data;
      try {
        data = await req.json();
      } catch {
        return json({ error: "bad request" }, 400);
      }
      if (!data || typeof data.url !== "string" || !/^https?:\/\//i.test(data.url)) {
        return json({ kind: "none", tracks: [] });
      }
      const headers = data.headers && typeof data.headers === "object" ? data.headers : {};
      return json(await streamAudioInfo(data.url, headers, data.audio || ""));
    }
    if (url.pathname === "/hls") return handleHls(url, req);
    if (url.pathname === "/favicon.ico") return new Response(null, { status: 204 });
    if (req.method === "GET" && (url.pathname === "/update.json" || url.pathname === "/YahStream.apk" || url.pathname === "/ZStream.apk")) {
      const file = path.join(DIST, url.pathname === "/update.json" ? "update.json" : "YahStream.apk");
      try {
        if (!fs.statSync(file).isFile()) throw new Error("not a file");
      } catch {
        return new Response("not found", { status: 404 });
      }
      return new Response(Bun.file(file), {
        headers: {
          "content-type": url.pathname === "/update.json" ? "application/json; charset=utf-8" : "application/vnd.android.package-archive",
          "cache-control": "no-store",
        },
      });
    }

    let rel = decodeURIComponent(url.pathname);
    if (rel === "/") rel = "/index.html";
    const file = path.resolve(ROOT, "." + rel);
    if (!file.startsWith(ROOT + path.sep) && file !== ROOT) return new Response("forbidden", { status: 403 });
    try {
      if (!fs.statSync(file).isFile()) throw new Error("not a file");
    } catch {
      return new Response("not found", { status: 404 });
    }
    return new Response(Bun.file(file), {
      headers: {
        "content-type": MIME[path.extname(file).toLowerCase()] || "application/octet-stream",
        "cache-control": "no-store",
      },
    });
  },
});

console.log(`YahStream dev server: http://${HOST === "0.0.0.0" ? "127.0.0.1" : HOST}:${PORT}/`);
