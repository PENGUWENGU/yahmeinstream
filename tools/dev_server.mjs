#!/usr/bin/env bun
// Dev server for the ZStream web app (browser testing only).
// It serves android/assets/www and mirrors the Android app's LocalServer API:
//   POST /api/http            {url, method, headers, body} -> {status, headers, body, finalUrl}
//   POST /api/hls-register    {headers, audio}           -> {id}
//   POST /api/hls-audio       {url, headers, audio}      -> audio tracks in a stream
//   GET  /hls?id=<id>&u=<b64url>                           -> proxied media / rewritten m3u8
//   GET  /update.json and /ZStream.apk                     -> files from dist/ (for in-app update tests)
import fs from "node:fs";
import path from "node:path";
import { filterTs, isTs, tsAudioInfo } from "./ts_audio.mjs";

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
    if (!isTs(buf)) return { kind: "none", tracks: [] };
    const t = tsAudioInfo(buf, pref);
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
    if (req.method === "GET" && (url.pathname === "/update.json" || url.pathname === "/ZStream.apk")) {
      const file = path.join(DIST, url.pathname === "/update.json" ? "update.json" : "ZStream.apk");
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

console.log(`ZStream dev server: http://${HOST === "0.0.0.0" ? "127.0.0.1" : HOST}:${PORT}/`);
