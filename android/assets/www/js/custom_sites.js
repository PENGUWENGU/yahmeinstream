// User-added sites. Each site has a name and an address pattern. YahStream
// opens the address for a title, copies the video sources it finds there
// (HLS .m3u8 / .mp4 links and one level of embedded players), and adds a
// section to the source picker. A direct .m3u8 or .mp4 link also works.
import { store } from "./core.js";
import { httpRequest } from "./api.js";

const MAX_SITES = 20;
const MAX_STREAMS = 8;
const MAX_PAGES = 5;

export { MAX_SITES };

/** Enabled and disabled user sites, in the order the viewer added them. */
export function customSites() {
  const list = store.settings && Array.isArray(store.settings.customSites) ? store.settings.customSites : [];
  return list.filter((s) => s && typeof s === "object" && s.id && s.name && s.url);
}

export function customSiteById(id) {
  const key = String(id || "");
  if (!key) return null;
  return customSites().find((s) => s.id === key) || null;
}

export function customSiteName(id) {
  const site = customSiteById(id);
  return site ? site.name : "";
}

export function newCustomSiteId() {
  const used = new Set(customSites().map((s) => s.id));
  let id = "";
  do {
    id = `cs${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
  } while (used.has(id));
  return id;
}

/** Put the title and episode values into the site address pattern. */
export function fillCustomUrl(site, ctx = {}) {
  const item = ctx.item || {};
  const title = String(item.title || "");
  const season = ctx.season != null ? Number(ctx.season) || 0 : 0;
  const episode = ctx.episode != null ? Number(ctx.episode) || 0 : 0;
  const tmdb = ctx.tmdbId != null ? ctx.tmdbId : item.id;
  const values = {
    title: encodeURIComponent(title),
    title_raw: title.replace(/\s+/g, "+"),
    season: String(season),
    episode: String(episode),
    tmdb: String(tmdb == null ? "" : tmdb),
    id: String(tmdb == null ? "" : tmdb),
    imdb: encodeURIComponent(String(item.imdbId || "")),
    type: String(ctx.type || item.type || ""),
    year: String(item.year || ""),
  };
  return String((site && site.url) || "").replace(/\{(\w+)\}/g, (match, key) => {
    const k = String(key || "").toLowerCase();
    return Object.prototype.hasOwnProperty.call(values, k) ? values[k] : match;
  });
}

function decodeText(raw) {
  return String(raw || "")
    .replace(/\\u002F/gi, "/")
    .replace(/\\u0026/gi, "&")
    .replace(/\\\//g, "/")
    .replace(/&amp;/gi, "&")
    .replace(/&#0*38;/gi, "&")
    .replace(/&#x2F;|&#47;/gi, "/")
    .replace(/&quot;/gi, '"')
    .replace(/&#0*39;|&apos;/gi, "'");
}

function cleanToken(raw) {
  return String(raw || "")
    .trim()
    .replace(/^[("'`]+/, "")
    .replace(/[)"'`,;]+$/, "");
}

function isDirectMedia(url) {
  return /^https?:\/\/[^\s]+\.(?:m3u8|mp4)(?:[?#][^\s]*)?$/i.test(String(url || ""));
}

/** All .m3u8 and .mp4 addresses in a page, script or JSON body. */
export function extractMediaUrls(body, baseUrl) {
  const text = decodeText(body);
  const out = [];
  const seen = new Set();
  const add = (raw) => {
    const token = cleanToken(raw);
    if (!token) return;
    let abs = "";
    try {
      abs = new URL(token, baseUrl).toString();
    } catch {
      return;
    }
    if (!/^https?:\/\//i.test(abs) || !/\.(?:m3u8|mp4)(?:[?#]|$)/i.test(abs)) return;
    if (seen.has(abs)) return;
    seen.add(abs);
    out.push({ url: abs, kind: /\.m3u8(?:[?#]|$)/i.test(abs) ? "hls" : "stream" });
  };
  let m;
  const absRe = /(?:https?:)?\/\/[^\s"'<>`\\)]+?\.(?:m3u8|mp4)(?:\?[^\s"'<>`\\)]*)?/gi;
  while ((m = absRe.exec(text))) add(m[0]);
  const relRe = /["'`(=\s]((?:\/|\.\/|\.\.\/)[^\s"'<>`\\)]+?\.(?:m3u8|mp4)(?:\?[^\s"'<>`\\)]*)?)/gi;
  while ((m = relRe.exec(text))) add(m[1]);
  return out;
}

/** Embedded player pages in iframes / embeds (one level is opened later). */
export function extractEmbeds(body, baseUrl) {
  const text = decodeText(body);
  const out = [];
  const seen = new Set();
  const add = (raw) => {
    const token = cleanToken(raw);
    if (!token || /^(?:javascript|about|data):/i.test(token)) return;
    let abs = "";
    try {
      abs = new URL(token, baseUrl).toString();
    } catch {
      return;
    }
    if (!/^https?:\/\//i.test(abs) || isDirectMedia(abs) || seen.has(abs)) return;
    seen.add(abs);
    out.push(abs);
  };
  let m;
  for (const attr of ["src", "data-src", "data-lazy-src", "data-embed", "data-url"]) {
    const re = new RegExp(`<iframe[^>]*\\b${attr}\\s*=\\s*["']([^"']+)["']`, "gi");
    while ((m = re.exec(text))) add(m[1]);
  }
  const frameRe = /<(?:embed|frame)[^>]*\bsrc\s*=\s*["']([^"']+)["']/gi;
  while ((m = frameRe.exec(text))) add(m[1]);
  return out;
}

async function fetchPage(url, timeoutMs = 9000) {
  let timer = 0;
  try {
    const res = await Promise.race([
      httpRequest({
        url,
        method: "GET",
        headers: { Accept: "text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8" },
      }),
      new Promise((resolve) => {
        timer = setTimeout(() => resolve({ timeout: true }), timeoutMs);
      }),
    ]);
    if (!res || res.timeout) return { error: "The site took too long to answer." };
    if (res.error) return { error: String(res.error) };
    const status = Number(res.status) || 0;
    if (status < 200 || status >= 300) return { error: `The site answered HTTP ${status}.` };
    return { body: String(res.body || ""), finalUrl: res.finalUrl || url };
  } catch (e) {
    return { error: (e && e.message) || "Network error." };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** Copy the playable sources from one custom site for a title or episode. */
export async function customSiteSources(site, ctx = {}) {
  const name = String((site && site.name) || "Custom site");
  const rawUrl = fillCustomUrl(site || {}, ctx);
  if (!/^https?:\/\//i.test(rawUrl)) return { streams: [], error: "The site address is not valid." };
  const seen = new Set();
  const streams = [];
  const addStream = (url, kind, referer) => {
    if (!url || seen.has(url) || streams.length >= MAX_STREAMS) return;
    seen.add(url);
    let host = "";
    try {
      host = new URL(url).hostname.replace(/^www\./i, "");
    } catch {}
    streams.push({
      url,
      kind: kind === "hls" || /\.m3u8(?:[?#]|$)/i.test(url) ? "hls" : "stream",
      source: "custom",
      provider: name,
      label: host || `Source ${streams.length + 1}`,
      headers: referer ? { Referer: referer } : {},
    });
  };
  if (isDirectMedia(rawUrl)) {
    addStream(rawUrl, /\.m3u8(?:[?#]|$)/i.test(rawUrl) ? "hls" : "stream", "");
    return { streams, error: "" };
  }

  const visited = new Set();
  const queue = [{ url: rawUrl, depth: 0, referer: "" }];
  let lastError = "";
  while (queue.length && visited.size < MAX_PAGES && streams.length < MAX_STREAMS) {
    const job = queue.shift();
    if (!job || visited.has(job.url)) continue;
    visited.add(job.url);
    if (isDirectMedia(job.url)) {
      addStream(job.url, /\.m3u8(?:[?#]|$)/i.test(job.url) ? "hls" : "stream", job.referer);
      continue;
    }
    const page = await fetchPage(job.url);
    if (page.error) {
      lastError = page.error;
      continue;
    }
    const base = page.finalUrl || job.url;
    for (const media of extractMediaUrls(page.body, base)) {
      addStream(media.url, media.kind, base);
      if (streams.length >= MAX_STREAMS) break;
    }
    if (job.depth < 1) {
      for (const embed of extractEmbeds(page.body, base)) {
        if (!visited.has(embed)) queue.push({ url: embed, depth: job.depth + 1, referer: base });
      }
    }
  }
  if (!streams.length) {
    return {
      streams: [],
      error: lastError ? `Could not copy sources: ${lastError}` : "No video sources found on this page.",
    };
  }
  return { streams, error: "" };
}
