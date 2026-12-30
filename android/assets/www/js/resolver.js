// Unified source resolver.
//   Anime (Animation + Japanese, or a direct Miruro pick): Miruro first.
//   Movies and TV shows: MeowTV and Catflix are both checked.
// The other providers still load in parallel so they appear in the source
// picker, but the best stream is always taken from the first section with
// streams in priority order (anime: Miruro, MeowTV, Catflix; others: MeowTV, Catflix).
import { store, animeOrder, tvOrder } from "./core.js";
import { findMiruroForItem, findMiruroSeasonCandidates, miruroSources, seasonDisplayName } from "./miruro.js";
import { meowtvSources, introdbSegments } from "./meowtv.js";
import { catflixSources } from "./catflix.js";
import { isSdhSubtitle, pickAnimeSubtitles } from "./subtitles.js";

function emptySection(id, name, error, extra = {}) {
  return { id, name, ok: false, error: error || "No sources", streams: [], subtitles: [], episodes: [], skip: {}, ...extra };
}

const seasonMiruroCache = new Map();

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
export function sourcePlan(item) {
  const isAnime = !!item.isAnime || item.source === "miruro";
  const tmdbRef = item.source === "tmdb" ? { id: item.id, type: item.type } : item.fallbackTmdb || null;
  const order = isAnime ? animeOrder(store.settings.animeSourceFirst) : tvOrder(store.settings.tvSourceFirst);
  return order.filter((id) => {
    if (id === "miruro") return isAnime && store.settings.useMiruro !== false;
    if (id === "meowtv") return !!tmdbRef && store.settings.useMeowTV !== false;
    if (id === "catflix") return !!tmdbRef && store.settings.useCatflix !== false;
    return false;
  });
}

/** Order streams inside a section by the user's audio preferences. English streams come first. */
function sortStreams(streams, id, miruroAudio) {
  const list = [...streams];
  const rank = (s) => {
    if (id === "miruro") return (s.audioKind === miruroAudio ? 0 : 10) + (s.kind === "hls" ? 0 : 1);
    if (id === "meowtv") return (s.language === "en" ? 0 : 2) + (s.kind === "hls" ? 0 : 1);
    return s.kind === "hls" ? 0 : 1;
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
export async function resolveSources({ item, season = 1, episode = 1, miruroEpisode, audio, onSection }) {
  const isAnime = !!item.isAnime || item.source === "miruro";
  const miruroAudio = audio || store.settings.miruroAudio || "sub";
  const mEpisode = miruroEpisode != null ? Number(miruroEpisode) : Number(episode);
  // TMDB ref for MeowTV / Catflix: the item itself, or a Miruro pick's linked TMDB show.
  const tmdbRef = item.source === "tmdb" ? { id: item.id, type: item.type } : item.fallbackTmdb || null;
  const tmdbSeason = item.source === "miruro" ? 1 : Number(season) || 1;
  const order = sourcePlan(item);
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
      error: "No sources are turned on for this title. Turn a site back on in Settings > Sources.",
    };
  }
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
      return notify(emptySection(id, name, (e && e.message) || String(e)));
    }
  };

  const jobs = [];
  if (order.includes("miruro")) {
    jobs.push(
      job("miruro", "Miruro", async () => {
        const wantsTv = item.type === "tv";
        const reqEp = Number(episode) || 1;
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

        // TMDB title: look for the main show entry and, for named seasons
        // (e.g. JoJo part 6 "STEEL BALL RUN"), its own show entries.
        if (!m || !m.id || !m.slug) {
          try {
            const hit = await findMiruroForItem(item);
            if (hit && hit.id && hit.slug) m = { id: hit.id, slug: hit.slug };
          } catch {
            m = null;
          }
        }
        const seasonName = wantsTv ? seasonDisplayName(item.seasonName, season) : "";
        let seasonHits = [];
        if (seasonName) {
          const ck = `${item.key || item.id}|${seasonName}`;
          const cached = seasonMiruroCache.get(ck);
          if (cached && Date.now() - cached.ts < 30 * 60 * 1000) seasonHits = cached.list || [];
          else {
            try {
              seasonHits = await findMiruroSeasonCandidates(item, seasonName, reqEp);
              if (seasonHits.length) seasonMiruroCache.set(ck, { ts: Date.now(), list: seasonHits });
            } catch {
              seasonHits = [];
            }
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
        if (!candidates.length) return emptySection("miruro", "Miruro", "Not found on Miruro");

        let lastErr = "";
        for (const c of candidates) {
          let r;
          try {
            r = await miruroSources({ id: c.id, slug: c.slug, episode: c.ep, audio: miruroAudio });
          } catch (e) {
            lastErr = (e && e.message) || String(e);
            continue;
          }
          const got = Number(r.episodeNumber);
          // Never play a different episode than the one that was asked for.
          if (Number.isFinite(got) && got !== c.ep) {
            lastErr = `Miruro returned episode ${got} instead of episode ${c.ep}`;
            continue;
          }
          const streams = miruroAudioPick(r.streams, miruroAudio);
          if (!streams.length) {
            lastErr = r.streams.length ? `No ${miruroAudio} audio for episode ${reqEp} on Miruro` : `No playable streams for episode ${c.ep} on Miruro`;
            continue;
          }
          return {
            ok: true,
            error: null,
            streams,
            subtitles: r.subtitles,
            episodes: r.episodes,
            skip: r.skip || {},
            episodeTitle: r.episodeTitle || "",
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
        const r = await catflixSources({ type: tmdbRef.type, tmdb: tmdbRef.id, season: tmdbSeason, episode });
        return {
          ok: r.streams.length > 0,
          error: r.streams.length ? null : "No streams",
          streams: r.streams,
          subtitles: r.subtitles,
          episodes: [],
          skip: {},
        };
      })
    );
  }

  await Promise.all(jobs);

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
    if (s.streams.length) {
      best = s.streams[0];
      bestSection = s;
      break;
    }
  }
  let subtitles = mergeSubtitles(bestSection, sections);
  // Anime: SDH subtitles only. When the stream lists SDH tracks, the others
  // are dropped. When none is named, the player checks the file text and
  // keeps the track that looks like SDH.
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
  return { item, season, episode, isAnime, sections, best, bestSection, subtitles, skip, miruroAudio, sdhOnly, sdhFallback };
}

/** Index of a stream in the flat list of all sections, in section order. */
export function flattenStreams(result) {
  const out = [];
  for (const sec of result.sections || []) {
    for (let i = 0; i < (sec.streams || []).length; i++) out.push({ section: sec, index: i, stream: sec.streams[i] });
  }
  return out;
}
