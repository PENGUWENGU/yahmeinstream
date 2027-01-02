// Unified source resolver.
//   Anime (Animation + Japanese, or a direct Miruro pick): Miruro first.
//   Movies and TV shows: MeowTV and Catflix are both checked.
// The other providers still load in parallel so they appear in the source
// picker, but the best stream is always taken from the first section with
// streams in priority order (anime: Miruro, MeowTV, Catflix; others: MeowTV, Catflix).
import { store, animeOrder, tvOrder } from "./core.js";
import { findMiruroForItem, findMiruroSeasonCandidates, miruroSources, seasonDisplayName, matchEpisodeNumber } from "./miruro.js";
import { meowtvSources, introdbSegments } from "./meowtv.js";
import { catflixSources } from "./catflix.js";
import { customSites, customSiteById, customSiteName, customSiteSources } from "./custom_sites.js";
import { isSdhSubtitle, pickAnimeSubtitles, openSubtitlesEnglish } from "./subtitles.js";
import { httpRequest } from "./api.js";
import { tmdb } from "./tmdb.js";

function emptySection(id, name, error, extra = {}) {
  return { id, name, ok: false, error: error || "No sources", streams: [], subtitles: [], episodes: [], skip: {}, ...extra };
}

const seasonMiruroCache = new Map();
const miruroListCache = new Map();
const imdbCache = new Map();

/** IMDb id for TMDB-linked items; needed for the extra anime subtitle source. */
async function resolveImdbId(item, tmdbRef) {
  const own = String((item && item.imdbId) || "").trim();
  if (/^tt\d+$/i.test(own)) return own;
  if (!tmdbRef || !tmdbRef.id) return "";
  const key = `${tmdbRef.type}:${tmdbRef.id}`;
  const hit = imdbCache.get(key);
  if (hit && Date.now() - hit.ts < 30 * 60 * 1000) return hit.id;
  try {
    const ext = await withTimeout(tmdb.externalIds(tmdbRef.type, tmdbRef.id), 3500);
    const id = String((ext && ext.imdb_id) || "").trim();
    if (/^tt\d+$/i.test(id)) {
      imdbCache.set(key, { ts: Date.now(), id });
      return id;
    }
  } catch {}
  return "";
}

/** Episode list of a Miruro entry (fetched once per entry, cached for 10 minutes). */
async function miruroEpisodeList(id, slug, audio) {
  const key = `${id}|${slug}|${audio}`;
  const hit = miruroListCache.get(key);
  if (hit && Date.now() - hit.ts < 10 * 60 * 1000) return hit.list;
  const r = await miruroSources({ id, slug, episode: 1, audio });
  const list = r && Array.isArray(r.episodes) ? r.episodes : [];
  miruroListCache.set(key, { ts: Date.now(), list });
  return list;
}

function seasonEpisodeMeta(seasonEpisodes, number) {
  const list = Array.isArray(seasonEpisodes) ? seasonEpisodes : [];
  const m = list.find((e) => Number(e.number) === Number(number));
  if (!m) return null;
  return { number: Number(m.number), title: m.title || m.name || "", airDate: m.air_date || m.airDate || "", aired: m.aired !== false };
}

function airDaysApart(a, b) {
  const ta = Date.parse(String(a || "").slice(0, 10));
  const tb = Date.parse(String(b || "").slice(0, 10));
  if (!Number.isFinite(ta) || !Number.isFinite(tb)) return null;
  return Math.abs(ta - tb) / 86400000;
}

/**
 * Map one requested TMDB episode into a Miruro entry by title and air date.
 * Anime sites often split a show into separate stage/season entries with their
 * own numbering, so the raw number can be one or more episodes off. The raw
 * number is used only when the entry has no usable metadata and no sign of an offset.
 */
function resolveSiteEpisode(siteList, wanted, seasonEpisodes, reqEp, kind, fallbackNum) {
  const eps = (siteList || []).filter((e) => e && Number.isFinite(Number(e.number)));
  const raw = Number(fallbackNum);
  if (!eps.length) return Number.isFinite(raw) && raw >= 1 ? raw : reqEp;
  const nums = new Set(eps.map((e) => Number(e.number)));
  const hasMeta = !!(wanted && (wanted.title || wanted.airDate));
  if (!hasMeta) {
    if (nums.has(raw)) return raw;
    return nums.has(reqEp) ? reqEp : null;
  }
  const m = matchEpisodeNumber(eps, wanted);
  if (m != null) return m;
  // Does this entry start at a later episode than the season's first episode?
  const firstRaw = Array.isArray(seasonEpisodes) && seasonEpisodes[0] ? seasonEpisodes[0].number : 1;
  const firstMeta = seasonEpisodeMeta(seasonEpisodes, firstRaw);
  if (firstMeta) {
    const m1 = matchEpisodeNumber(eps, firstMeta);
    if (m1 != null && m1 !== 1) return null;
  }
  // Same number but clearly a different episode by air date.
  const atReq = eps.find((e) => Number(e.number) === reqEp);
  if (atReq && wanted.airDate && atReq.airDate) {
    const dd = airDaysApart(wanted.airDate, atReq.airDate);
    if (dd != null && dd > 3) return null;
  }
  if (kind === "season") return nums.has(reqEp) ? reqEp : null;
  if (nums.has(reqEp) && !nums.has(raw)) return reqEp;
  return nums.has(raw) ? raw : null;
}

// ---------------------------------------------------------------------------
// Stream probing: real audio language from HLS audio renditions + response time
// ---------------------------------------------------------------------------

const AUDIO_LANG_MAP = {
  english: "en", eng: "en", en: "en", japanese: "ja", jpn: "ja", jp: "ja", ja: "ja",
  spanish: "es", spa: "es", es: "es", french: "fr", fra: "fr", fre: "fr", fr: "fr",
  german: "de", deu: "de", ger: "de", de: "de", portuguese: "pt", por: "pt", pt: "pt",
  italian: "it", ita: "it", it: "it", russian: "ru", rus: "ru", ru: "ru", korean: "ko", kor: "ko", ko: "ko",
  chinese: "zh", chi: "zh", zho: "zh", zh: "zh", hindi: "hi", hin: "hi", hi: "hi", arabic: "ar", ara: "ar", ar: "ar",
};

// Audio labels that are not a language (for example "Audio 1", "Track 2", "Stereo").
const NOT_A_LANG = new Set([
  "audio", "track", "aud", "sub", "subs", "dub", "chan", "channel", "default", "original", "orig",
  "main", "stereo", "mono", "surround", "commentary", "descriptive", "music", "effects", "voice",
  "und", "unknown", "mul", "zxx", "auto", "none", "other", "ac3", "aac", "eac3", "truehd",
]);

function normAudioLang(v) {
  const raw = String(v || "").trim().toLowerCase();
  if (!raw) return "";
  // "English 5.1", "Spanish (Latin America)" and "en-US" all name one language.
  const head = raw.split(/[-_\s\[(,]/)[0].replace(/[^a-z]/g, "");
  if (!head || NOT_A_LANG.has(head)) return "";
  if (AUDIO_LANG_MAP[head]) return AUDIO_LANG_MAP[head];
  return /^[a-z]{2,3}$/.test(head) ? head : "";
}

/**
 * Languages named by #EXT-X-MEDIA:TYPE=AUDIO lines in a master playlist.
 * A track keeps its LANGUAGE tag when it has one; otherwise its NAME counts
 * only when it really names a language. "Audio 1" is unknown, not foreign.
 */
function manifestAudioLangs(body) {
  const out = [];
  for (const line of String(body || "").split(/\r?\n/)) {
    if (!/^#EXT-X-MEDIA:/i.test(line) || !/TYPE=AUDIO/i.test(line)) continue;
    const lm = /LANGUAGE="([^"]*)"/i.exec(line);
    const nm = /NAME="([^"]*)"/i.exec(line);
    let code = lm && lm[1] ? normAudioLang(lm[1]) : "";
    if (!code && nm && nm[1]) code = normAudioLang(nm[1]);
    if (code && !out.includes(code)) out.push(code);
  }
  return out;
}

function hostOf(url) {
  try {
    return new URL(url, "https://local.invalid/").hostname.toLowerCase();
  } catch {
    return "";
  }
}

/** First media playlist URL named by a master playlist (empty for a media playlist). */
function firstVariantUri(body) {
  const lines = String(body || "").split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    if (!/^#EXT-X-STREAM-INF/i.test(lines[i].trim())) continue;
    for (let j = i + 1; j < lines.length; j++) {
      const line = lines[j].trim();
      if (!line) continue;
      if (line.startsWith("#")) return "";
      return line;
    }
  }
  return "";
}

async function timedHttpGet(url, method, headers, ms) {
  let timer = 0;
  try {
    return await Promise.race([
      httpRequest({ url, method, headers: headers || {} }),
      new Promise((resolve) => {
        timer = setTimeout(() => resolve({ timeout: true }), Math.max(300, ms));
      }),
    ]);
  } catch {
    return { error: true };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Check that the media playlist behind a master playlist really loads. Some hosts
 * answer the master with 200 but send its variant links to a dead token endpoint.
 */
async function checkHlsVariant(variantUrl, headers, ms) {
  const head = await timedHttpGet(variantUrl, "HEAD", headers, ms);
  if (head && !head.error && !head.timeout && head.status >= 200 && head.status < 400) {
    // A redirect to another host may be a placeholder page (for example YouTube):
    // only trust it when the final host is the same as the playlist host.
    if (hostOf(head.finalUrl || variantUrl) === hostOf(variantUrl)) return { ok: true };
  } else if (head && !head.error && !head.timeout && ![403, 405, 501].includes(Number(head.status))) {
    return { ok: false, status: Number(head.status) || 0 };
  }
  // Some hosts do not answer HEAD (or redirect it): read the start of the playlist.
  const rangeHeaders = { ...(headers || {}) };
  if (!Object.keys(rangeHeaders).some((k) => k.toLowerCase() === "range")) rangeHeaders.Range = "bytes=0-1023";
  const get = await timedHttpGet(variantUrl, "GET", rangeHeaders, ms);
  if (!get || get.error) return { ok: false };
  if (get.timeout) return { ok: false, timeout: true };
  const st = Number(get.status) || 0;
  if (!(st >= 200 && st < 300)) return { ok: false, status: st };
  const text = String(get.body || "");
  if (/#EXTM3U/i.test(text)) return { ok: true };
  return { ok: false, status: st };
}

/** Total duration from the #EXTINF lines of a media playlist. */
function playlistDuration(body) {
  let total = 0;
  let segs = 0;
  for (const line of String(body || "").split(/\r?\n/)) {
    const m = /^#EXTINF:\s*([\d.]+)/i.exec(line);
    if (m) {
      total += Number(m[1]) || 0;
      segs++;
    }
  }
  return { total, segs };
}

/**
 * "short" or "long" when a playlist length cannot be the requested title.
 * Movies and episodes are never under a minute. Backend Catflix streams also
 * check against the known runtime: the backend sometimes returns an ad/promo
 * or another full video (for example a different film) instead of the title.
 * The runtime must be close to the expected one so a wrong full-length video
 * is rejected too.
 */
function wrongDuration(total, segs, stream, expectedSec) {
  if (!(total > 0) || !(segs > 0)) return "";
  if (total < 45) return "short";
  if (!(stream && stream.backend)) return "";
  if (expectedSec > 0) {
    if (total < expectedSec * 0.9) return "short";
    if (total > expectedSec * 1.06) return "long";
  } else if (total < 300) {
    return "short";
  }
  return "";
}

const runtimeCache = new Map();

function withTimeout(promise, ms) {
  let timer = 0;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error("timeout")), ms);
    }),
  ]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

/** Expected runtime in seconds for this title/episode; 0 when unknown. */
async function expectedRuntimeSec({ type, id, season, episode, runtime, seasonEpisodes }) {
  const isTv = type === "tv";
  const epNum = Number(episode) || 1;
  let mins = 0;
  if (isTv) {
    const ep = (Array.isArray(seasonEpisodes) ? seasonEpisodes : []).find((e) => Number(e.number) === epNum);
    mins = Number(ep && ep.runtime) || 0;
  }
  if (!mins) mins = Number(runtime) || 0;
  if (mins > 0) return mins * 60;
  if (!id) return 0;
  const key = `${type}:${id}:${isTv ? `${Number(season) || 1}:${epNum}` : ""}`;
  const hit = runtimeCache.get(key);
  if (hit && Date.now() - hit.ts < 30 * 60 * 1000) return hit.sec;
  let sec = 0;
  try {
    if (isTv) {
      try {
        const sd = await withTimeout(tmdb.season(id, Number(season) || 1), 4000);
        const ep = ((sd && sd.episodes) || []).find((e) => Number(e.episode_number) === epNum);
        if (ep && Number(ep.runtime) > 0) sec = Number(ep.runtime) * 60;
      } catch {}
      if (!sec) {
        const d = await withTimeout(tmdb.detail("tv", id), 4000);
        const m = Array.isArray(d && d.episode_run_time) ? Number(d.episode_run_time[0]) || 0 : 0;
        if (m > 0) sec = m * 60;
      }
    } else {
      const d = await withTimeout(tmdb.detail("movie", id), 4000);
      if (d && Number(d.runtime) > 0) sec = Number(d.runtime) * 60;
    }
  } catch {}
  runtimeCache.set(key, { ts: Date.now(), sec });
  return sec;
}

async function probeStream(stream, timeoutMs = 4000, expectedSec = 0) {
  if (!stream || !stream.url) return null;
  const isHls = stream.kind === "hls" || /\.m3u8(\?|$)/i.test(stream.url);
  if (!isHls) {
    // File streams (for example direct MP4): ask for headers only, then use the
    // status to tell a working source from a dead one.
    if (!/^https?:\/\//i.test(stream.url)) return null;
    const f0 = typeof performance !== "undefined" && performance.now ? performance.now() : Date.now();
    let ftimer = 0;
    try {
      const data = await Promise.race([
        httpRequest({ url: stream.url, method: "HEAD", headers: stream.headers || {} }),
        new Promise((resolve) => {
          ftimer = setTimeout(() => resolve({ timeout: true }), timeoutMs);
        }),
      ]);
      const felapsed = () => Math.round((typeof performance !== "undefined" && performance.now ? performance.now() : Date.now()) - f0);
      if (!data || data.timeout) return { ok: false, ms: timeoutMs, timeout: true, file: true };
      const st = Number(data.status) || 0;
      if (st >= 200 && st < 400) return { ok: true, ms: felapsed(), file: true };
      if (st === 405 || st === 501) return { ok: true, ms: felapsed(), file: true, unverified: true };
      return { ok: false, ms: felapsed(), status: st, file: true };
    } catch {
      return { ok: false, ms: timeoutMs, file: true };
    } finally {
      if (ftimer) clearTimeout(ftimer);
    }
  }
  const t0 = typeof performance !== "undefined" && performance.now ? performance.now() : Date.now();
  let timer = 0;
  try {
    const data = await Promise.race([
      httpRequest({ url: stream.url, headers: stream.headers || {} }),
      new Promise((resolve) => {
        timer = setTimeout(() => resolve({ timeout: true }), timeoutMs);
      }),
    ]);
    const elapsed = () => Math.round((typeof performance !== "undefined" && performance.now ? performance.now() : Date.now()) - t0);
    if (!data || data.timeout) return { ok: false, ms: timeoutMs, timeout: true };
    if (!(data.status >= 200 && data.status < 300)) return { ok: false, ms: elapsed(), status: data.status };
    const body = String(data.body || "");
    if (!/#EXTM3U/i.test(body)) return { ok: false, ms: elapsed() };
    const langs = manifestAudioLangs(body);
    const english = langs.length ? langs.includes("en") : null;
    const variantUri = firstVariantUri(body);
    if (!variantUri) {
      // A complete VOD playlist whose length does not match this title is a
      // preview/ad clip, not the requested movie or episode.
      if (/#EXT-X-ENDLIST/i.test(body)) {
        const { total, segs } = playlistDuration(body);
        const wrong = wrongDuration(total, segs, stream, expectedSec);
        if (wrong) {
          return {
            ok: false,
            ms: elapsed(),
            wrongDuration: true,
            short: total < 300,
            durationSec: Math.round(total),
            langs,
            english,
          };
        }
        if (stream.source === "miruro" && expectedSec > 0 && total > 0 && segs > 0) {
          return { ok: true, ms: elapsed(), langs, english, durationSec: Math.round(total) };
        }
      }
      return { ok: true, ms: elapsed(), langs, english };
    }
    const base = data.finalUrl || stream.url;
    let variantUrl = variantUri;
    try {
      variantUrl = new URL(variantUri, base).toString();
    } catch {
      return { ok: true, ms: elapsed(), langs, english };
    }
    const left = Math.max(1500, timeoutMs - elapsed());
    if (stream.source === "miruro" && expectedSec > 0) {
      // Read the episode length so a provider that points at an earlier or
      // longer video (for example a whole stage) is not picked.
      const vget = await timedHttpGet(variantUrl, "GET", stream.headers || {}, Math.min(9000, left + 3000));
      if (vget && !vget.error && !vget.timeout) {
        const vst = Number(vget.status) || 0;
        const vbody = String(vget.body || "");
        if (vst >= 200 && vst < 300 && /#EXTM3U/i.test(vbody)) {
          let durationSec = 0;
          if (/#EXT-X-ENDLIST/i.test(vbody)) {
            const { total, segs } = playlistDuration(vbody);
            if (total > 0 && segs > 0) durationSec = Math.round(total);
          }
          return { ok: true, ms: elapsed(), langs, english, durationSec };
        }
      }
      // The playlist could not be read; use the normal quick check below.
    }
    if (stream.backend) {
      // Backend streams can return a short promo or a different video. Read the
      // media playlist and check its full duration before trusting the stream.
      const vget = await timedHttpGet(variantUrl, "GET", stream.headers || {}, Math.min(6000, left + 2500));
      if (!vget || vget.error || vget.timeout) {
        return { ok: false, ms: elapsed(), variant: true, timeout: !!(vget && vget.timeout), langs, english };
      }
      const vst = Number(vget.status) || 0;
      if (!(vst >= 200 && vst < 300)) return { ok: false, ms: elapsed(), variant: true, status: vst, langs, english };
      const vbody = String(vget.body || "");
      if (!/#EXTM3U/i.test(vbody)) return { ok: false, ms: elapsed(), variant: true, status: vst, langs, english };
      if (/#EXT-X-ENDLIST/i.test(vbody)) {
        const { total, segs } = playlistDuration(vbody);
        const wrong = wrongDuration(total, segs, stream, expectedSec);
        if (wrong) {
          return {
            ok: false,
            ms: elapsed(),
            wrongDuration: true,
            short: total < 300,
            durationSec: Math.round(total),
            langs,
            english,
          };
        }
      }
      return { ok: true, ms: elapsed(), langs, english };
    }
    const check = await checkHlsVariant(variantUrl, stream.headers || {}, Math.min(2500, left));
    if (!check.ok) {
      return { ok: false, ms: elapsed(), variant: true, status: check.status || 0, timeout: !!check.timeout, langs, english };
    }
    return { ok: true, ms: elapsed(), langs, english };
  } catch {
    return { ok: false, ms: timeoutMs };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** Update the colored state of each listed provider from the real probe results. */
function applyProviderHealth(sec) {
  const providers = sec && Array.isArray(sec.providers) ? sec.providers : null;
  if (!providers || !providers.length) return;
  const byName = new Map();
  for (const st of sec.streams || []) {
    const name = st.provider || "";
    if (!byName.has(name)) byName.set(name, []);
    byName.get(name).push(st);
  }
  for (const p of providers) {
    const list = byName.get(p.name) || [];
    const wasOk = !!p.ok;
    let ok = false;
    if (list.length) {
      const probed = list.filter((s) => s.probe);
      const good = probed.some((s) => s.probe.ok === true);
      const allFailed = probed.length === list.length && probed.length > 0 && probed.every((s) => s.probe.ok === false);
      ok = good || (!allFailed && probed.length < list.length);
    }
    p.count = ok ? list.length : 0;
    if (ok) {
      p.ok = true;
      p.error = "";
      continue;
    }
    p.ok = false;
    if (!p.error) {
      const first = list.find((s) => s.probe);
      if (!list.length && wasOk) p.error = "No English audio";
      else if (first && first.probe && first.probe.wrongDuration) p.error = first.probe.short ? "Plays a short preview clip" : "Plays a different video";
      else if (first && first.probe && first.probe.short) p.error = "Plays a short preview clip";
      else if (first && first.probe && first.probe.variant) {
        p.error = first.probe.timeout ? "Video stream was too slow" : first.probe.status ? `Video stream answered ${first.probe.status}` : "Video stream is offline";
      } else if (first && first.probe && first.probe.status) p.error = `Stream answered ${first.probe.status}`;
      else if (first && first.probe && first.probe.timeout) p.error = "Stream was too slow";
      else if (first && first.probe) p.error = "Stream did not answer";
      else p.error = "Not working";
    }
  }
}

/** Probe streams of a section: mark health/latency and drop proven non-English audio. */
async function probeSectionStreams(sec, expectedSec = 0) {
  const streams = sec.streams || [];
  if (!streams.length) {
    applyProviderHealth(sec);
    return;
  }
  const batch = streams.slice(0, 16);
  const results = await Promise.all(
    batch.map((s) => probeStream(s, s.backend ? 7000 : s.source === "miruro" ? 8000 : 4000, expectedSec).catch(() => null))
  );
  batch.forEach((s, i) => {
    if (results[i]) s.probe = results[i];
  });
  // Miruro: some providers list an earlier episode or a whole stage under a
  // new episode (JoJo Steel Ball Run 2nd-3rd STAGE on Bee points to the 49-minute
  // 1st STAGE video). Drop streams whose length cannot be this episode, but keep
  // them when no stream matches, because TMDB runtimes can be off.
  if (sec.id === "miruro" && expectedSec > 0) {
    const fits = (d, ref) => d >= ref * 0.55 && d <= ref * 1.5;
    const timed = streams.filter((s) => s.probe && s.probe.ok === true && Number(s.probe.durationSec) > 0);
    const good = timed.filter((s) => fits(Number(s.probe.durationSec), expectedSec));
    if (good.length && good.length < timed.length) {
      for (const s of timed) {
        if (fits(Number(s.probe.durationSec), expectedSec)) continue;
        s.probe = { ...s.probe, ok: false, wrongDuration: true, short: Number(s.probe.durationSec) < expectedSec, durationSec: Number(s.probe.durationSec) };
      }
    } else if (!good.length && timed.length >= 3) {
      const durs = timed.map((s) => Number(s.probe.durationSec)).sort((a, b) => a - b);
      const median = durs[Math.floor(durs.length / 2)];
      for (const s of timed) {
        if (fits(Number(s.probe.durationSec), median)) continue;
        s.probe = { ...s.probe, ok: false, wrongDuration: true, short: Number(s.probe.durationSec) < median, durationSec: Number(s.probe.durationSec) };
      }
    }
  }
  // Remove streams that are provably a different video (wrong length).
  const wrongByProvider = new Map();
  const usable = [];
  for (const s of streams) {
    const p = s.probe;
    if (p && p.wrongDuration) {
      const name = s.provider || "";
      if (!wrongByProvider.has(name)) wrongByProvider.set(name, p);
      continue;
    }
    usable.push(s);
  }
  const kept = usable.filter((s) => !(s.probe && s.probe.ok && s.probe.english === false));
  // If every stream proved non-English, keep them all; the sorter puts them last.
  sec.streams = kept.length ? kept : usable;
  applyProviderHealth(sec);
  // A provider whose only streams were wrong stays listed, with the reason.
  for (const p of sec.providers || []) {
    const w = wrongByProvider.get(p.name);
    if (!w) continue;
    if ((sec.streams || []).some((s) => (s.provider || "") === p.name)) continue;
    p.ok = false;
    p.count = 0;
    p.error = w.short ? "Plays a short preview clip" : "Plays a different video";
  }
  // A section is only usable when at least one stream is alive (or not probed yet).
  let live = sec.streams.some((s) => !s.probe || s.probe.ok !== false);
  // Miruro: a probe can fail only because the device network was slow or could
  // not reach the CDN in time. Keep those mirrors as unverified and let the
  // player try them, instead of refusing to start with "No working stream".
  // A clear HTTP error (403/404) or a wrong video length still rejects a mirror.
  if (!live && sec.id === "miruro") {
    const soft = sec.streams.filter((s) => s.probe && s.probe.ok === false && !s.probe.wrongDuration && !Number(s.probe.status));
    if (soft.length) {
      for (const s of soft) s.probe = { ...s.probe, ok: true, unverified: true };
      live = true;
    }
  }
  sec.ok = live;
  if (!live) sec.error = sec.error || "No working stream";
}

function probeRank(s, id) {
  const p = s.probe || {};
  if (p.english === false) return 90;
  // MeowTV: verified English first, then labelled English, then unlabelled
  // ("Auto", from Peak and Dcloud) and finally other languages.
  const langRank = id === "meowtv" ? (p.english === true ? 0 : s.language === "en" ? 1 : s.language === "auto" ? 2 : 3) : p.english === true ? 0 : 1;
  const health = p.ok === false ? 2 : p.ok === true ? 0 : 1;
  const latency = p.ok === true ? Math.min(4, Math.floor((Number(p.ms) || 0) / 600)) : 0;
  return langRank * 30 + health * 10 + latency;
}

/** Keep only streams for the chosen Miruro track (Sub or Dub). */
function miruroAudioPick(streams, want) {
  const kind = want === "dub" ? "dub" : "sub";
  return (streams || []).filter((s) => s && (s.audioKind === "dub" ? "dub" : "sub") === kind);
}

/**
 * Which sites to check for this title, in priority order, using Settings > Sources.
 * Anime: all three sites when the title has a linked TMDB entry; otherwise only Miruro.
 * Movies and TV: MeowTV and Catflix only.
 */
/** Display name of a built-in or user-added site. */
export function sourceName(id) {
  const key = String(id || "");
  if (!key || key === "auto") return "";
  if (key === "miruro") return "Miruro";
  if (key === "meowtv") return "MeowTV";
  if (key === "catflix") return "Catflix";
  return customSiteName(key) || key;
}

export function sourcePlan(item, pick = "") {
  const isAnime = !!item.isAnime || item.source === "miruro";
  const tmdbRef = item.source === "tmdb" ? { id: item.id, type: item.type } : item.fallbackTmdb || null;
  const order = isAnime ? animeOrder(store.settings.animeSourceFirst) : tvOrder(store.settings.tvSourceFirst);
  const custom = customSites();
  const customById = new Map(custom.map((site) => [site.id, site]));
  const allowed = (id) => {
    if (id === "miruro") return isAnime && store.settings.useMiruro !== false;
    if (id === "meowtv") return !!tmdbRef && store.settings.useMeowTV !== false;
    if (id === "catflix") return !!tmdbRef && store.settings.useCatflix !== false;
    const site = customById.get(id);
    return !!(site && site.enabled !== false && site.url);
  };
  // A manual pick searches only that site; Auto keeps the saved site order.
  const want = pick && pick !== "auto" ? String(pick) : "";
  if (want) return allowed(want) ? [want] : [];
  const out = order.filter((id) => allowed(id));
  for (const site of custom) {
    if (site.enabled === false || !site.url || out.includes(site.id)) continue;
    out.push(site.id);
  }
  return out;
}

/** Order streams inside a section by the user's audio preferences. English streams come first. */
function sortStreams(streams, id, miruroAudio) {
  const list = [...streams];
  const rank = (s) => {
    if (id === "miruro") {
      const bad = s.probe && s.probe.ok === false ? 1 : 0;
      return (s.audioKind === miruroAudio ? 0 : 10) + bad * 20 + (s.kind === "hls" ? 0 : 1);
    }
    // MeowTV and Catflix: verified English audio first, then healthy and fast streams.
    return probeRank(s, id) + (s.kind === "hls" ? 0 : 2);
  };
  return list.map((s, i) => ({ s, i, r: rank(s) })).sort((a, b) => a.r - b.r || a.i - b.i).map((x) => x.s);
}

export function mergeSubtitles(primary, sections) {
  const out = [];
  const see = new Set();
  const add = (sub) => {
    if (!sub || !sub.file || see.has(sub.file)) return;
    see.add(sub.file);
    out.push({
      label: sub.label || "Subtitle",
      file: sub.file,
      language: sub.language || "",
      provider: sub.provider || "",
      sdh: sub.sdh === true || isSdhSubtitle(sub),
      headers: sub.headers || {},
    });
  };
  for (const s of [primary, ...sections]) {
    if (!s) continue;
    for (const sub of s.subtitles || []) add(sub);
  }
  return out;
}

/**
 * Resolve every provider for one play request.
 * @param {object} opts
 * @param {object} opts.item     normalized item (TMDB or Miruro)
 * @param {number} [opts.season=1]
 * @param {number} [opts.episode=1]
 * @param {"sub"|"dub"} [opts.audio]  Miruro track override
 * @param {(section:object)=>void} [opts.onSection]  called as each provider finishes
 */
export async function resolveSources({ item, season = 1, episode = 1, miruroEpisode, audio, onSection, seasonEpisodes, source = "auto" }) {
  const isAnime = !!item.isAnime || item.source === "miruro";
  const miruroAudio = audio || store.settings.miruroAudio || "sub";
  const mEpisode = miruroEpisode != null ? Number(miruroEpisode) : Number(episode);
  // TMDB ref for MeowTV / Catflix: the item itself, or a Miruro pick's linked TMDB show.
  const tmdbRef = item.source === "tmdb" ? { id: item.id, type: item.type } : item.fallbackTmdb || null;
  const tmdbSeason = item.source === "miruro" ? 1 : Number(season) || 1;
  const order = sourcePlan(item, source);
  if (!order.length) {
    return {
      item,
      season,
      episode,
      isAnime,
      sections: [],
      best: null,
      bestSection: null,
      subtitles: [],
      skip: {},
      miruroAudio,
      sourcePick: source,
      error: source && source !== "auto" ? "That site is turned off or cannot search this title. Pick another source." : "No sources are turned on for this title. Turn a site back on in Settings > Sources.",
    };
  }
  // Anime: also gather English subtitles from OpenSubtitles (several tracks,
  // including SDH / HI copies). It runs beside the normal source search and
  // never blocks or fails playback.
  const extraSubsPromise = isAnime
    ? (async () => {
        try {
          const imdbId = await resolveImdbId(item, tmdbRef);
          if (!imdbId) return [];
          const extraType = tmdbRef ? tmdbRef.type : item.type;
          const extraSeason = tmdbRef ? tmdbSeason : Number(season) || 1;
          return await withTimeout(openSubtitlesEnglish({ imdbId, type: extraType, season: extraSeason, episode }), 5000);
        } catch {
          return [];
        }
      })()
    : Promise.resolve([]);

  const byId = {};
  const notify = (sec) => {
    byId[sec.id] = sec;
    if (onSection) {
      try {
        onSection(sec);
      } catch {}
    }
    return sec;
  };

  const job = async (id, name, fn) => {
    try {
      const sec = await fn();
      return notify({ id, name, ...sec });
    } catch (e) {
      const sec = emptySection(id, name, (e && e.message) || String(e));
      if (e && Array.isArray(e.providers) && e.providers.length) sec.providers = e.providers;
      return notify(sec);
    }
  };

  const jobs = [];
  if (order.includes("miruro")) {
    jobs.push(
      job("miruro", "Miruro", async () => {
        const wantsTv = item.type === "tv";
        const reqEp = Number(episode) || 1;
        // TMDB title, air date of the wanted episode: used to map the episode into split site entries.
        const wanted = wantsTv ? seasonEpisodeMeta(seasonEpisodes, reqEp) : null;
        let m = item.miruro || null;
        if (item.source === "miruro") m = { id: item.miruroId, slug: item.slug };

        // Direct Miruro pick: ask for the matching episode and reject a wrong one.
        if (item.source === "miruro") {
          if (!m || !m.id || !m.slug) return emptySection("miruro", "Miruro", "Missing Miruro id");
          const wanted = wantsTv ? mEpisode : 1;
          const r = await miruroSources({ id: m.id, slug: m.slug, episode: wanted, audio: miruroAudio });
          const got = Number(r.episodeNumber);
          if (Number.isFinite(got) && got !== wanted) {
            return emptySection("miruro", "Miruro", `Miruro returned episode ${got} instead of episode ${wanted}`);
          }
          const streams = miruroAudioPick(r.streams, miruroAudio);
          return {
            ok: streams.length > 0,
            error: streams.length ? null : r.streams.length ? `No ${miruroAudio} audio for this episode on Miruro` : "No playable streams",
            streams,
            subtitles: r.subtitles,
            episodes: r.episodes,
            skip: r.skip || {},
            episodeTitle: r.episodeTitle || "",
            episodeNumber: reqEp,
            miruro: m,
          };
        }

        if (wantsTv && wanted && wanted.aired === false) {
          return emptySection("miruro", "Miruro", `Episode ${reqEp} has not aired yet${wanted.airDate ? ` (airs ${wanted.airDate})` : ""}`);
        }

        // TMDB title: look for the main show entry and, for named seasons
        // (e.g. JoJo part 6 "STEEL BALL RUN"), its own show entries.
        let lookupError = "";
        if (!m || !m.id || !m.slug) {
          try {
            const hit = await findMiruroForItem(item);
            if (hit && hit.id && hit.slug) m = { id: hit.id, slug: hit.slug };
          } catch (e) {
            lookupError = (e && e.message) || "";
            m = null;
          }
        }
        const namedSeason = wantsTv ? seasonDisplayName(item.seasonName, season) : "";
        const seasonNum = Number(season) || 1;
        // Named seasons ("STONE OCEAN") and plain "Season 2" entries (Fire Force)
        // are both separate Miruro shows. If a named lookup finds nothing, try
        // the numbered name before falling back to the combined entry.
        const seasonLabels = [];
        if (namedSeason) seasonLabels.push(namedSeason);
        if (wantsTv && seasonNum > 1 && !seasonLabels.includes(`Season ${seasonNum}`)) seasonLabels.push(`Season ${seasonNum}`);
        const seasonKey = `${item.key || item.id}|${seasonLabels.join("|")}`;
        let seasonHits = [];
        if (seasonLabels.length) {
          const cached = seasonMiruroCache.get(seasonKey);
          if (cached && Date.now() - cached.ts < 30 * 60 * 1000) seasonHits = cached.list || [];
          else {
            const merged = [];
            const seenIds = new Set();
            for (const label of seasonLabels) {
              try {
                const hits = await findMiruroSeasonCandidates(item, label, reqEp);
                for (const h of hits || []) {
                  if (!h || !h.id || seenIds.has(String(h.id))) continue;
                  seenIds.add(String(h.id));
                  merged.push(h);
                }
                if (merged.length) break;
              } catch {}
            }
            seasonHits = merged;
            if (seasonHits.length) seasonMiruroCache.set(seasonKey, { ts: Date.now(), list: seasonHits });
          }
        }

        // Candidate order: named-season entry with the season-relative episode,
        // then the combined show entry with the absolute episode number.
        const candidates = [];
        const add = (hit, ep, kind) => {
          if (!hit || !hit.id || !hit.slug) return;
          const n = Number(ep);
          if (!Number.isFinite(n) || n < 1) return;
          if (candidates.some((c) => c.id === hit.id && c.ep === n)) return;
          candidates.push({ id: hit.id, slug: hit.slug, ep: n, kind });
        };
        for (const h of seasonHits) add(h, reqEp, "season");
        if (m) add(m, wantsTv ? mEpisode : 1, "combined");
        if (!candidates.length) return emptySection("miruro", "Miruro", lookupError || "Not found on Miruro");

        let lastErr = "";
        for (const c of candidates) {
          // Map the TMDB episode into this entry's own numbering (title / air date first).
          let mapped = c.ep;
          if (wantsTv) {
            let list = [];
            try {
              list = await miruroEpisodeList(c.id, c.slug, miruroAudio);
            } catch {
              list = [];
            }
            if (list.length) {
              const mm = resolveSiteEpisode(list, wanted, seasonEpisodes, reqEp, c.kind, c.ep);
              if (mm == null) {
                lastErr = `Episode ${reqEp} is not in this Miruro entry`;
                continue;
              }
              mapped = Number(mm);
            }
          }
          let r;
          try {
            r = await miruroSources({ id: c.id, slug: c.slug, episode: mapped, audio: miruroAudio });
          } catch (e) {
            lastErr = (e && e.message) || String(e);
            continue;
          }
          const got = Number(r.episodeNumber);
          // Never play a different episode than the mapped episode that was asked for.
          if (Number.isFinite(got) && got !== mapped) {
            lastErr = `Miruro returned episode ${got} instead of episode ${mapped}`;
            continue;
          }
          const streams = miruroAudioPick(r.streams, miruroAudio);
          if (!streams.length) {
            lastErr = r.streams.length ? `No ${miruroAudio} audio for episode ${reqEp} on Miruro` : `No playable streams for episode ${mapped} on Miruro`;
            continue;
          }
          const siteEps = Array.isArray(r.episodes) ? r.episodes : [];
          const gotTitle = (siteEps.find((e) => Number(e.number) === mapped) || {}).title || r.episodeTitle || "";
          return {
            ok: true,
            error: null,
            streams,
            subtitles: r.subtitles,
            episodes: r.episodes,
            skip: r.skip || {},
            episodeTitle: gotTitle,
            episodeNumber: reqEp,
            miruro: { id: c.id, slug: c.slug },
          };
        }
        return emptySection("miruro", "Miruro", lastErr || `Episode ${reqEp} is not available on Miruro`);
      })
    );
  }
  // Only ask the sites that are turned on, so a disabled site never slows down the search.
  if (tmdbRef && order.includes("meowtv")) {
    jobs.push(
      job("meowtv", "MeowTV", async () => {
        const r = await meowtvSources({ type: tmdbRef.type, tmdb: tmdbRef.id, season: tmdbSeason, episode });
        let skip = {};
        if (tmdbRef.type === "tv" && item.imdbId) skip = await introdbSegments(item.imdbId, tmdbSeason, episode);
        return {
          ok: r.streams.length > 0,
          error: r.streams.length ? null : r.errors[0] || "No English streams",
          streams: r.streams,
          subtitles: r.subtitles,
          episodes: [],
          skip,
        };
      })
    );
  }
  if (tmdbRef && order.includes("catflix")) {
    jobs.push(
      job("catflix", "Catflix", async () => {
        const r = await catflixSources({
          type: tmdbRef.type,
          tmdb: tmdbRef.id,
          season: tmdbSeason,
          episode,
          title: item.title || "",
          year: item.year || null,
          imdbId: item.imdbId || "",
        });
        return {
          ok: r.streams.length > 0,
          error: r.streams.length ? null : "No streams",
          streams: r.streams,
          subtitles: r.subtitles,
          episodes: [],
          skip: {},
          providers: r.providers || [],
        };
      })
    );
  }

  // User-added sites: copy the video sources from each enabled custom site.
  for (const id of order) {
    const site = customSiteById(id);
    if (!site || site.enabled === false) continue;
    jobs.push(
      job(id, site.name, async () => {
        const r = await customSiteSources(site, {
          item,
          season,
          episode,
          type: tmdbRef ? tmdbRef.type : item.type,
          tmdbId: tmdbRef ? tmdbRef.id : item.id,
        });
        return {
          ok: r.streams.length > 0,
          error: r.streams.length ? null : r.error || "No sources found",
          streams: r.streams,
          subtitles: [],
          episodes: [],
          skip: {},
        };
      })
    );
  }

  const runtimeLookup = expectedRuntimeSec({
    type: tmdbRef ? tmdbRef.type : item.type,
    id: tmdbRef ? tmdbRef.id : item.id,
    season: tmdbSeason,
    episode,
    runtime: item.runtime,
    seasonEpisodes,
  }).catch(() => 0);

  await Promise.all(jobs);
  const expectedSec = await runtimeLookup;

  // Probe every site's playlists in parallel: real audio language, health and speed.
  await Promise.all(
    Object.keys(byId).map(async (id) => {
      try {
        await probeSectionStreams(byId[id], expectedSec);
      } catch {}
    })
  );

  const sections = [];
  for (const id of order) {
    const sec = byId[id];
    if (!sec) continue;
    sec.streams = sortStreams(sec.streams || [], id, miruroAudio);
    // Streams and sections share the same caption list.
    if (sec.subtitles && sec.subtitles.length) {
      for (const st of sec.streams) if (!st.captions || !st.captions.length) st.captions = sec.subtitles;
    }
    sections.push(sec);
  }

  let best = null;
  let bestSection = null;
  for (const s of sections) {
    if (!s.streams.length) continue;
    // Never start a stream whose probe failed when another stream can be tried.
    const pick = s.streams.find((st) => !st.probe || st.probe.ok !== false);
    if (!pick) continue;
    best = pick;
    bestSection = s;
    break;
  }
  let subtitles = mergeSubtitles(bestSection, sections);
  const extraSubs = await extraSubsPromise;
  if (extraSubs.length) {
    // Keep every provider track and add the extra OpenSubtitles tracks.
    subtitles = mergeSubtitles({ subtitles }, [{ subtitles: extraSubs }]);
  }
  // Anime: prefer SDH subtitles. Every English track stays in the list so
  // there is always a choice; SDH tracks come first and are picked by
  // default. When none is labeled, the player checks the file text.
  const sdhOnly = store.settings.subSdhOnly !== false;
  let sdhFallback = false;
  if (isAnime && sdhOnly && subtitles.length) {
    const hasLabeled = subtitles.some((sub) => sub.sdh === true);
    subtitles = pickAnimeSubtitles(subtitles, true, true);
    sdhFallback = !hasLabeled;
  }
  let skip = (bestSection && bestSection.skip) || {};
  if (!skip.intro && !skip.outro) {
    const m = byId.miruro;
    if (m && m.skip && (m.skip.intro || m.skip.outro)) skip = m.skip;
  }
  return { item, season, episode, isAnime, sections, best, bestSection, subtitles, skip, miruroAudio, sdhOnly, sdhFallback, sourcePick: source || "auto" };
}

/** Index of a stream in the flat list of all sections, in section order. */
export function flattenStreams(result) {
  const out = [];
  for (const sec of result.sections || []) {
    for (let i = 0; i < (sec.streams || []).length; i++) out.push({ section: sec, index: i, stream: sec.streams[i] });
  }
  return out;
}
