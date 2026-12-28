// Catflix (catflix.mov) source via the site's own engine module.
//
// The embedded engine (assets/www/catflix/KD7yVcPu.js, plus its two imports)
// is the same Vite chunk the Catflix player uses. KO() builds the engine and
// runSourceScraper({id:"aphrodite", media}) returns stream URLs + captions.
// All network calls go through the app's local /api/http proxy, because the
// engine's fetcher contract needs headers and the source hosts need them too.
import { httpRequest } from "./api.js";

const CATFLIX_CONFIG = {
  VITE_SOURCES_API_URL: "https://edge.catflix.mov",
  VITE_BACKEND_URL: "https://backend.catflix.mov",
  VITE_ZCDN_URL: "https://zcdn1.cainbradylitq.workers.dev",
};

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
  for (const st of (res && res.stream) || []) {
    const captions = ((st && st.captions) || []).filter(keepCaption).map((c) => ({
      label: c.display || c.language || "Subtitle",
      file: c.url,
      language: String(c.language || "").toLowerCase().split(/[-_]/)[0],
    }));
    const headers = (st && st.headers) || {};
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
  const res = await engine.runSourceScraper({ id: "aphrodite", media });
  const streams = normalizeStreams(res);
  const subtitles = [];
  for (const s of streams) {
    for (const c of s.captions) {
      if (!subtitles.some((x) => x.file === c.file)) subtitles.push({ label: c.label, file: c.file, language: c.language });
    }
  }
  return { streams, subtitles };
}
