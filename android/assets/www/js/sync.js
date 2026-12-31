// Account sync engine.
// Pulls bookmarks, progress and history from the connected services (Catflix,
// MeowTV) into the active profile, merges them, and pushes local changes
// (progress, finished episodes, My List, deletes) back to every service.
// The profile's localStorage data is only an offline cache of the account.
import { store } from "./core.js";
import { account } from "./account.js";
import { AccountError } from "./account_common.js";
import { catflixAccount } from "./catflix_account.js";
import { meowtvAccount } from "./meowtv_account.js";
import { img } from "./tmdb.js";

// ---------------------------------------------------------------------------
// Item / record conversion helpers
// ---------------------------------------------------------------------------

/** TMDB reference of an item: {id, type} or null for Miruro-only titles. */
export function tmdbRef(item) {
  if (!item || typeof item !== "object") return null;
  if (item.source === "tmdb" && item.id != null && (item.type === "movie" || item.type === "tv")) {
    return { id: String(item.id), type: item.type };
  }
  const fb = item.fallbackTmdb;
  if (fb && fb.id != null) return { id: String(fb.id), type: fb.type === "movie" ? "movie" : "tv" };
  return null;
}

const keyOf = (type, id) => `tmdb:${type}:${id}`;
const numId = (id) => (/^\d+$/.test(String(id)) ? Number(id) : id);

function fullPoster(p) {
  const s = String(p || "").trim();
  if (!s) return "";
  if (/^https?:\/\//i.test(s)) return s;
  if (s.startsWith("/")) return img(s, "w342");
  return "";
}
function fullBackdrop(p) {
  const s = String(p || "").trim();
  if (!s) return "";
  if (/^https?:\/\//i.test(s)) return s;
  if (s.startsWith("/")) return img(s, "w1280");
  return "";
}
function posterPathOf(item) {
  if (!item) return "";
  if (typeof item.posterPath === "string" && item.posterPath) return item.posterPath;
  const m = /image\.tmdb\.org\/t\/p\/[^/]+\/(.+)$/i.exec(String(item.poster || ""));
  return m ? "/" + m[1] : "";
}
function backdropPathOf(item) {
  if (!item) return "";
  if (typeof item.backdropPath === "string" && item.backdropPath) return item.backdropPath;
  const m = /image\.tmdb\.org\/t\/p\/[^/]+\/(.+)$/i.exec(String(item.backdrop || ""));
  return m ? "/" + m[1] : "";
}

function remoteItem({ tmdbId, type, title, poster, posterPath, backdropPath, year, overview, local }) {
  const t = type === "tv" ? "tv" : "movie";
  const id = String(tmdbId);
  const key = keyOf(t, id);
  const base = local || {};
  const posterUrl = fullPoster(poster) || fullPoster(posterPath) || base.poster || "";
  const backdropUrl = fullBackdrop(backdropPath) || base.backdrop || "";
  return {
    key,
    source: "tmdb",
    id: numId(id),
    type: t,
    title: base.title || title || "Untitled",
    year: base.year || (Number(year) || (year ? Number(String(year).slice(0, 4)) || null : null)),
    rating: base.rating || null,
    posterPath: base.posterPath || posterPathOf({ poster: posterUrl, posterPath }) || "",
    backdropPath: base.backdropPath || backdropPath || "",
    poster: posterUrl || base.poster || "",
    backdrop: backdropUrl || base.backdrop || "",
    overview: base.overview || overview || "",
    isAnime: !!base.isAnime,
    miruro: base.miruro || null,
    tmdbTvId: undefined,
  };
}

function parseNum(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}
function parseTime(v) {
  if (!v) return 0;
  if (typeof v === "number") return v;
  const t = Date.parse(String(v));
  return Number.isFinite(t) ? t : 0;
}
/** Season / episode numbers from flat fields or nested {number} objects. */
function seOf(raw) {
  const season = parseNum((raw.seasonNumber != null ? raw.seasonNumber : (raw.season && raw.season.number != null ? raw.season && raw.season.number : typeof raw.season === "number" ? raw.season : 0)));
  const episode = parseNum((raw.episodeNumber != null ? raw.episodeNumber : (raw.episode && raw.episode.number != null ? raw.episode && raw.episode.number : typeof raw.episode === "number" ? raw.episode : 0)));
  const seasonId = (raw.seasonId != null ? raw.seasonId : (raw.season && raw.season.id != null ? raw.season && raw.season.id : null));
  const episodeId = (raw.episodeId != null ? raw.episodeId : (raw.episode && raw.episode.id != null ? raw.episode && raw.episode.id : null));
  return { season: Math.max(0, Math.floor(season)), episode: Math.max(0, Math.floor(episode)), seasonId, episodeId };
}

// The Catflix API validates tmdbId as a string in every request body.
const catId = (v) => String(v == null ? "" : v);
const metaType = (t) => (t === "show" || t === "tv" ? "tv" : "movie");
const catType = (t) => (t === "tv" ? "show" : "movie");

function catMeta(item, type) {
  return {
    title: item.title || "Untitled",
    type: catType(type),
    poster: item.poster || posterPathOf(item) || "",
    year: item.year || null,
  };
}

// ---------------------------------------------------------------------------
// Remote IDs (needed for MeowTV deletes and Catflix episode deletes)
// ---------------------------------------------------------------------------

// Each profile has its own remote ids, so queued work for a profile never reads another profile's ids.
const remoteIdsByProfile = new Map();
function remoteIdsFor(profileId) {
  const id = String(profileId || "");
  let ids = remoteIdsByProfile.get(id);
  if (!ids) {
    ids = {
      profileId: id,
      catflix: { progress: new Map(), history: new Map() }, // progressKey -> {seasonId, episodeId}
      meowtv: { watchlist: new Map(), progress: new Map() }, // key -> id ; progressId(rec) -> id
    };
    remoteIdsByProfile.set(id, ids);
  }
  return ids;
}
const mwProgId = (key, season, episode) => `${key}|s${season || 0}e${episode || 0}`;
let activeIds = null;

// Catflix bookmark group order, stored per profile so the Bookmarks page can sort its sections.
const GROUP_ORDER_KEY = "zstream.groups.v1";
let groupOrder = [];
let groupOrderPid = "";

function readGroupOrder(pid) {
  try {
    const all = JSON.parse(localStorage.getItem(GROUP_ORDER_KEY) || "{}");
    return all && Array.isArray(all[pid]) ? all[pid].filter((x) => typeof x === "string" && x.trim()) : [];
  } catch {
    return [];
  }
}

function writeGroupOrder(pid, order) {
  try {
    const all = JSON.parse(localStorage.getItem(GROUP_ORDER_KEY) || "{}");
    const next = all && typeof all === "object" && !Array.isArray(all) ? all : {};
    next[pid] = Array.isArray(order) ? order : [];
    localStorage.setItem(GROUP_ORDER_KEY, JSON.stringify(next));
  } catch {}
}

function ensureGroupOrder(pid) {
  if (groupOrderPid === pid) return;
  groupOrderPid = pid;
  groupOrder = readGroupOrder(pid);
}

// ---------------------------------------------------------------------------
// Pull + merge
// ---------------------------------------------------------------------------

/** All known local items by TMDB key (so anime flags / artwork are kept). */
function localItemsByKey() {
  const map = new Map();
  for (const it of [...store.myList, ...store.historyList().map((h) => h.item), ...store.continueList().map((c) => c.item)]) {
    if (it && it.key && !map.has(it.key)) map.set(it.key, it);
  }
  return map;
}

function mergeBookmark(out, local, remote) {
  const key = remote.key;
  if (!remote.title || remote.title === "Untitled") {
    const localIt = local.get(key);
    if (localIt) remote.title = localIt.title || remote.title;
  }
  const next = { ...remote };
  delete next._catGroups;
  delete next._catFavs;
  // Catflix bookmark groups (names): the server list wins when this pull came from Catflix.
  const remoteGroups = remote._catGroups ? (Array.isArray(remote.groups) ? remote.groups : []).filter((g) => typeof g === "string" && g.trim()) : null;
  const applyGroups = (it) => {
    if (!remoteGroups) return it;
    if (remoteGroups.length) it.groups = remoteGroups;
    else delete it.groups;
    return it;
  };
  const i = out.myList.findIndex((x) => x && x.key === key);
  if (i < 0) {
    const fresh = applyGroups(next);
    if (remote._catFavs) fresh.favEps = Array.isArray(next.favEps) ? next.favEps : [];
    out.myList.push({ ...fresh, addedAt: Date.now() });
    return;
  }
  // Keep the richer local entry (artwork, rating) but refresh basic fields.
  const cur = out.myList[i];
  const merged = { ...next, ...cur, mwStatus: next.mwStatus || cur.mwStatus, title: cur.title || next.title };
  applyGroups(merged);
  if (remote._catFavs) merged.favEps = Array.isArray(next.favEps) ? next.favEps : [];
  out.myList[i] = merged;
}

/** Merge one remote progress entry. Finished entries become Next up or are skipped. */
function mergeProgress(out, local, raw, opts) {
  const { type, tmdbId, title, poster, posterPath, backdropPath, year, watched, duration, finished, updatedAt, episodeTitle } = raw;
  const key = keyOf(type, tmdbId);
  const isTv = type === "tv";
  const item = remoteItem({ tmdbId, type, title, poster, posterPath, backdropPath, year, local: local.get(key) });
  if (finished) {
    if (isTv && raw.episode > 0) {
      // A finished episode becomes "Next up" unless local progress is newer.
      const nextEp = { t: 0, d: 0, nextUp: true, season: raw.season || 1, episode: raw.episode + 1, item, updatedAt: updatedAt || 0 };
      const cur = out.progress[key];
      const remoteTime = updatedAt || 0;
      const curTime = (cur && cur.updatedAt) || 0;
      if (!cur || (remoteTime && remoteTime >= curTime)) {
        out.progress[key] = nextEp;
      }
    }
    return;
  }
  if (!(watched > 10)) return;
  const localRec = out.progress[key];
  const remoteTime = updatedAt || 0;
  if (localRec && !localRec.nextUp && localRec.updatedAt && remoteTime && remoteTime < localRec.updatedAt) return; // local is newer
  if (localRec && !localRec.nextUp && localRec.updatedAt && !remoteTime && localRec.t > 0) return;
  // A lower remote position from long ago never replaces local Next up.
  if (localRec && localRec.nextUp && localRec.updatedAt && remoteTime && remoteTime <= localRec.updatedAt) return;
  out.progress[key] = {
    t: watched,
    d: duration,
    season: isTv ? raw.season || 0 : 0,
    episode: isTv ? raw.episode || 0 : 0,
    episodeTitle: episodeTitle || "",
    item,
    updatedAt: remoteTime || Date.now(),
  };
}

function mergeHistory(out, local, raw) {
  const { type, tmdbId, title, poster, posterPath, backdropPath, year, watched, duration, finished, updatedAt, rawSeason, rawEpisode, seasonId, episodeId, episodeTitle } = raw;
  const key = keyOf(type, tmdbId);
  const isTv = type === "tv";
  const season = isTv ? rawSeason || 0 : 0;
  const episode = isTv ? rawEpisode || 0 : 0;
  const hkey = `${key}|s${season}e${episode}`;
  const existing = out.history[hkey];
  const remoteTime = updatedAt || 0;
  if (existing && existing.updatedAt && remoteTime && remoteTime < existing.updatedAt) return;
  const item = remoteItem({ tmdbId, type, title, poster, posterPath, backdropPath, year, local: local.get(key) });
  out.history[hkey] = {
    hkey,
    key,
    item,
    season,
    episode,
    episodeTitle: episodeTitle || (existing && existing.episodeTitle) || "",
    t: finished ? duration || watched : watched,
    d: duration,
    finished: !!finished,
    updatedAt: remoteTime || (existing && existing.updatedAt) || Date.now(),
  };
  if ((seasonId || episodeId) && activeIds) activeIds.catflix.history.set(hkey, { seasonId, episodeId });
}

function capHistory(out) {
  const entries = Object.values(out.history);
  if (entries.length <= 300) return;
  entries.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  out.history = {};
  for (const e of entries.slice(0, 300)) out.history[e.hkey] = e;
}

function catflixApply(out, local, data, ids) {
  activeIds = ids || null;
  for (const b of data.bookmarks || []) {
    const tmdbId = (b.tmdbId != null ? b.tmdbId : (b.tmdb_id != null ? b.tmdb_id : (b.id != null ? b.id : b.meta && b.meta.tmdbId)));
    const meta = b.meta || b;
    if (tmdbId == null) continue;
    const type = metaType((meta.type != null ? meta.type : (b.type != null ? b.type : b.media_type)));
    const remote = remoteItem({
      tmdbId,
      type,
      title: meta.title || meta.name,
      poster: meta.poster,
      posterPath: meta.posterPath || meta.poster_path,
      backdropPath: meta.backdropPath || meta.backdrop_path,
      year: meta.year || meta.releaseYear,
      overview: meta.overview,
      local: local.get(keyOf(type, tmdbId)),
    });
    // Catflix bookmark groups: bookmark.group is a list of group names ("bookmarks" is the plain list).
    remote._catGroups = true;
    remote.groups = Array.isArray(b.group) ? b.group.filter((g) => typeof g === "string" && g.trim() && g !== "bookmarks").map((g) => g.trim()) : [];
    remote._catFavs = true;
    remote.favEps = Array.isArray(b.favoriteEpisodes) ? b.favoriteEpisodes : [];
    mergeBookmark(out, local, remote);
  }
  for (const p of data.progress || []) {
    const tmdbId = (p.tmdbId != null ? p.tmdbId : (p.tmdb_id != null ? p.tmdb_id : (p.meta && p.meta.tmdbId)));
    const meta = p.meta || p;
    if (tmdbId == null) continue;
    const type = metaType((meta.type != null ? meta.type : (p.type != null ? p.type : p.media_type)));
    const se = seOf(p);
    const watched = parseNum((p.watched != null ? p.watched : (p.position != null ? p.position : (p.currentTime != null ? p.currentTime : (p.progress != null ? p.progress : 0)))));
    const duration = parseNum((p.duration != null ? p.duration : (p.totalDuration != null ? p.totalDuration : 0)));
    const finished = p.completed === true || p.finished === true || (duration > 0 && watched >= duration - 2);
    const updatedAt = parseTime((p.updatedAt != null ? p.updatedAt : (p.watchedAt != null ? p.watchedAt : (p.updated_at != null ? p.updated_at : p.createdAt))));
    if ((se.seasonId || se.episodeId) && activeIds) activeIds.catflix.progress.set(keyOf(type, tmdbId), { seasonId: se.seasonId, episodeId: se.episodeId });
    mergeProgress(out, local, {
      type,
      tmdbId,
      title: meta.title || meta.name,
      poster: meta.poster,
      posterPath: meta.posterPath || meta.poster_path,
      backdropPath: meta.backdropPath || meta.backdrop_path,
      year: meta.year,
      watched,
      duration,
      finished,
      updatedAt,
      season: se.season,
      episode: se.episode,
      episodeTitle: p.episodeTitle || (p.episode && p.episode.title) || "",
    });
  }
  for (const h of data.history || []) {
    const tmdbId = (h.tmdbId != null ? h.tmdbId : (h.tmdb_id != null ? h.tmdb_id : h.meta && h.meta.tmdbId));
    const meta = h.meta || h;
    if (tmdbId == null) continue;
    const type = metaType((meta.type != null ? meta.type : (h.type != null ? h.type : h.media_type)));
    const se = seOf(h);
    const watched = parseNum((h.watched != null ? h.watched : (h.position != null ? h.position : (h.currentTime != null ? h.currentTime : 0))));
    const duration = parseNum((h.duration != null ? h.duration : (h.totalDuration != null ? h.totalDuration : 0)));
    const finished = h.completed === true || h.finished === true || (duration > 0 && watched >= duration - 2);
    mergeHistory(out, local, {
      type,
      tmdbId,
      title: meta.title || meta.name,
      poster: meta.poster,
      posterPath: meta.posterPath || meta.poster_path,
      backdropPath: meta.backdropPath || meta.backdrop_path,
      year: meta.year,
      watched,
      duration,
      finished,
      updatedAt: parseTime((h.watchedAt != null ? h.watchedAt : (h.updatedAt != null ? h.updatedAt : (h.finishedAt != null ? h.finishedAt : h.updated_at)))),
      rawSeason: se.season,
      rawEpisode: se.episode,
      seasonId: se.seasonId,
      episodeId: se.episodeId,
      episodeTitle: h.episodeTitle || (h.episode && h.episode.title) || "",
    });
  }
}

function meowtvApply(out, local, data, ids) {
  activeIds = ids || null;
  for (const w of data.watchlist || []) {
    const mediaId = (w.media_id != null ? w.media_id : (w.mediaId != null ? w.mediaId : w.tmdb_id));
    if (mediaId == null) continue;
    const type = metaType((w.media_type != null ? w.media_type : w.type));
    const key = keyOf(type, mediaId);
    if (activeIds) activeIds.meowtv.watchlist.set(key, w.id);
    const remote = remoteItem({
      tmdbId: mediaId,
      type,
      title: w.title,
      posterPath: w.poster_path || w.posterPath || "",
      backdropPath: w.backdrop_path || w.backdropPath || "",
      local: local.get(key),
    });
    // MeowTV keeps three lists: Watchlist ("watching"), Planned and Completed.
    // Keep the remote status so a later push does not move the title.
    remote.mwStatus = String(w.status || "watching");
    mergeBookmark(out, local, remote);
  }
  for (const p of data.progress || []) {
    const mediaId = (p.media_id != null ? p.media_id : (p.mediaId != null ? p.mediaId : p.tmdb_id));
    if (mediaId == null) continue;
    const type = metaType((p.media_type != null ? p.media_type : p.type));
    const isTv = type === "tv";
    const season = Math.max(0, parseNum(p.season));
    const episode = Math.max(0, parseNum(p.episode));
    const position = parseNum((p.position != null ? p.position : (p.watched != null ? p.watched : 0)));
    const duration = parseNum((p.duration != null ? p.duration : 0));
    const finished = p.finished === true || (duration > 0 && position >= duration - 2);
    const updatedAt = parseTime((p.updated_at != null ? p.updated_at : p.updatedAt));
    const key = keyOf(type, mediaId);
    if (activeIds) activeIds.meowtv.progress.set(mwProgId(key, season, episode), p.id);
    mergeProgress(out, local, {
      type,
      tmdbId: mediaId,
      title: p.title,
      posterPath: p.poster_path || p.posterPath || "",
      backdropPath: p.backdrop_path || p.backdropPath || "",
      watched: position,
      duration,
      finished,
      updatedAt,
      season,
      episode,
    });
  }
}

// ---------------------------------------------------------------------------
// Push queue
// ---------------------------------------------------------------------------

let status = {
  state: "idle", // idle | syncing | ok | error
  lastSync: 0,
  error: "",
  services: { catflix: "off", meowtv: "off" },
};
const statusListeners = new Set();
function emitStatus() {
  for (const fn of statusListeners) {
    try {
      fn(status);
    } catch {}
  }
}

// Pending writes survive a reload or an app restart. A failed write stays at the
// front of the queue until a later sync succeeds; it is never dropped silently.
const QUEUE_KEY = "zstream.sync.queue.v1";
function loadQueue() {
  try {
    const raw = JSON.parse(localStorage.getItem(QUEUE_KEY) || "[]");
    return Array.isArray(raw) ? raw.filter((op) => op && op.service && op.kind) : [];
  } catch {
    return [];
  }
}
function saveQueue() {
  try {
    if (queue.length) localStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
    else localStorage.removeItem(QUEUE_KEY);
  } catch {}
}
const queue = loadQueue();
let queueTimer = 0;
let draining = false;
let lastPushError = "";
let lastPushService = "";
const pendingProgress = new Map(); // "pid|key" -> {pid, key, rec, timer}

function enqueue(op, front = false) {
  queue.push(op);
  if (front) queue.splice(0, 0, queue.pop());
  saveQueue();
  scheduleDrain(350);
}
function scheduleDrain(ms) {
  if (queueTimer) return;
  queueTimer = setTimeout(() => {
    queueTimer = 0;
    drain();
  }, ms);
}

async function drain() {
  if (draining) return;
  if (!queue.length) return;
  draining = true;
  try {
    while (queue.length) {
      const op = queue[0];
      try {
        await runOp(op);
        queue.shift();
        saveQueue();
        // A later retry that empties the queue clears the old save warning.
        if (!queue.length && lastPushError) {
          if (op.profileId === account.activeId) {
            if (status.services[lastPushService] === "error") status.services[lastPushService] = "ok";
            if (status.error === lastPushError) status.error = "";
            const stillErrors = Object.values(status.services).some((v) => v === "error");
            if (status.state === "error" && !stillErrors) status.state = "ok";
            emitStatus();
          }
          lastPushError = "";
          lastPushService = "";
        }
      } catch (e) {
        const msg = (e && e.message) || String(e);
        const code = Number(e && e.status) || 0;
        // A permanent client error (for example deleting an item that is already gone)
        // must not block every later change in the queue.
        if ([400, 404, 405, 409, 410, 413, 422].includes(code)) {
          queue.shift();
          saveQueue();
          continue;
        }
        const svc = op.service || "account";
        lastPushError = msg;
        lastPushService = svc;
        if (op.profileId === account.activeId) {
          if (status.services[svc] !== undefined) status.services[svc] = "error";
          status.error = msg;
          if (status.state === "ok" || status.state === "idle") status.state = "error";
          emitStatus();
        }
        break;
      }
    }
  } finally {
    draining = false;
  }
}

/** Run one queued change against the right service. */
async function runOp(op) {
  const p = account.get(op.profileId);
  if (!p) return;
  const ids = remoteIdsFor(op.profileId);
  if (op.service === "catflix") {
    const cf = p.services.catflix;
    if (!cf) return;
    switch (op.kind) {
      case "bookmark-add":
        await catflixAccount.addBookmark(cf, op.tmdbId, op.body);
        break;
      case "bookmark-remove":
        await catflixAccount.removeBookmark(cf, op.tmdbId);
        break;
      case "progress-put":
        await catflixAccount.putProgress(cf, op.tmdbId, op.body);
        break;
      case "progress-delete":
        await catflixAccount.deleteProgress(cf, op.tmdbId, op.body || {});
        break;
      case "history-put":
        await catflixAccount.putHistory(cf, op.tmdbId, op.body);
        break;
      case "history-delete":
        await catflixAccount.deleteHistory(cf, op.tmdbId, op.body || {});
        break;
    }
    if (op.profileId === account.activeId && status.services.catflix !== "ok") {
      status.services.catflix = "ok";
      emitStatus();
    }
  } else if (op.service === "meowtv") {
    const mw = p.services.meowtv;
    if (!mw) return;
    switch (op.kind) {
      case "watchlist-add": {
        const res = await meowtvAccount.addWatchlist(mw, op.body);
        const id = res && ((res.id != null ? res.id : (res.item && res.item.id != null ? res.item && res.item.id : res.added && res.added.id)));
        if (id != null) ids.meowtv.watchlist.set(op.key, id);
        else if (!ids.meowtv.watchlist.has(op.key)) await refreshMeowWatchlistId(mw, ids, op.key, op.mediaId, op.body);
        break;
      }
      case "watchlist-remove": {
        let id = ids.meowtv.watchlist.get(op.key);
        if (id == null) id = await refreshMeowWatchlistId(mw, ids, op.key, op.mediaId, op.body);
        if (id != null) await meowtvAccount.removeWatchlist(mw, id);
        ids.meowtv.watchlist.delete(op.key);
        break;
      }
      case "progress-put": {
        const res = await meowtvAccount.saveProgress(mw, op.body);
        const id = res && ((res.id != null ? res.id : (res.item && res.item.id != null ? res.item && res.item.id : res.progress && res.progress.id)));
        if (id != null) ids.meowtv.progress.set(op.pid, id);
        break;
      }
      case "progress-delete": {
        let id = ids.meowtv.progress.get(op.pid);
        if (id == null) id = await refreshMeowProgressId(mw, ids, op.pid, op.match);
        if (id != null) await meowtvAccount.deleteProgress(mw, id);
        ids.meowtv.progress.delete(op.pid);
        break;
      }
    }
    if (op.profileId === account.activeId && status.services.meowtv !== "ok") {
      status.services.meowtv = "ok";
      emitStatus();
    }
  }
}

async function refreshMeowWatchlistId(mw, ids, key, mediaId, body) {
  try {
    const data = await meowtvAccount.pull({ token: mw.token });
    for (const w of data.watchlist || []) {
      const k = keyOf(metaType(w.media_type), w.media_id);
      ids.meowtv.watchlist.set(k, w.id);
    }
    for (const pr of data.progress || []) {
      const k = keyOf(metaType(pr.media_type), pr.media_id);
      ids.meowtv.progress.set(mwProgId(k, pr.season, pr.episode), pr.id);
    }
  } catch {}
  let id = ids.meowtv.watchlist.get(key);
  if (id == null && body) {
    // Add again (an "already exists" answer still leaves us without the id).
    try {
      const res = await meowtvAccount.addWatchlist(mw, body);
      id = res && ((res.id != null ? res.id : res.item && res.item.id));
      if (id != null) ids.meowtv.watchlist.set(key, id);
    } catch {}
  }
  return (id != null ? id : null);
}

async function refreshMeowProgressId(mw, ids, pid, match) {
  try {
    const data = await meowtvAccount.pull({ token: mw.token });
    for (const pr of data.progress || []) {
      const k = keyOf(metaType(pr.media_type), pr.media_id);
      ids.meowtv.progress.set(mwProgId(k, pr.season, pr.episode), pr.id);
    }
  } catch {}
  let id = ids.meowtv.progress.get(pid);
  if (id == null && match) {
    const found = [...ids.meowtv.progress.entries()].find(([k]) => k.startsWith(match.key + "|"));
    if (found) id = found[1];
  }
  return (id != null ? id : null);
}

// ---------------------------------------------------------------------------
// Event -> operations
// ---------------------------------------------------------------------------

function catProgressBody(rec, finished, ids) {
  const ref = tmdbRef(rec.item);
  if (!ref) return null;
  const isTv = ref.type === "tv";
  const d = parseNum(rec.d);
  const t = finished ? d || parseNum(rec.t) : parseNum(rec.t);
  const body = {
    duration: d,
    watched: t,
    tmdbId: catId(ref.id),
    meta: catMeta(rec.item, ref.type),
  };
  if (isTv) {
    body.seasonNumber = parseNum(rec.season);
    body.episodeNumber = parseNum(rec.episode);
    const rid = ids && ids.catflix.progress.get(rec.key || rec.item.key);
    if (rid) {
      if (rid.seasonId != null) body.seasonId = rid.seasonId;
      if (rid.episodeId != null) body.episodeId = rid.episodeId;
    }
  }
  return { ref, body };
}

function catHistoryBody(rec, ids) {
  const ref = tmdbRef(rec.item);
  if (!ref) return null;
  const isTv = ref.type === "tv";
  const d = parseNum(rec.d);
  const t = rec.finished ? d || parseNum(rec.t) : parseNum(rec.t);
  const body = {
    duration: d,
    watched: t,
    watchedAt: new Date(Number(rec.updatedAt) || Date.now()).toISOString(),
    completed: !!rec.finished,
    tmdbId: catId(ref.id),
    meta: catMeta(rec.item, ref.type),
  };
  if (isTv) {
    body.seasonNumber = parseNum(rec.season);
    body.episodeNumber = parseNum(rec.episode);
    const rid = ids && (ids.catflix.history.get(rec.hkey) || ids.catflix.progress.get(rec.key || rec.item.key));
    if (rid) {
      if (rid.seasonId != null) body.seasonId = rid.seasonId;
      if (rid.episodeId != null) body.episodeId = rid.episodeId;
    }
  }
  return { ref, body };
}

function mwProgressBody(rec, finished) {
  const ref = tmdbRef(rec.item);
  if (!ref) return null;
  const isTv = ref.type === "tv";
  const d = parseNum(rec.d);
  const t = finished ? d || parseNum(rec.t) : parseNum(rec.t);
  return {
    ref,
    pid: mwProgId(keyOf(ref.type, ref.id), rec.season || 0, rec.episode || 0),
    body: {
      media_id: numId(ref.id),
      media_type: ref.type,
      season: isTv ? parseNum(rec.season) : 0,
      episode: isTv ? parseNum(rec.episode) : 0,
      title: rec.item.title || "Untitled",
      poster_path: posterPathOf(rec.item) || null,
      backdrop_path: backdropPathOf(rec.item) || null,
      position: Math.round(t),
      duration: Math.round(d),
      finished: !!finished,
    },
  };
}

function opProfileId() {
  return account.activeId;
}

/** Turn one store event into queued service operations. */
export function handleStoreEvent(evt) {
  if (!evt || !evt.type) return;
  const pid = opProfileId();
  const p = account.get(pid);
  if (!p) return;
  const ids = remoteIdsFor(pid);
  const hasCf = !!p.services.catflix;
  const hasMw = !!p.services.meowtv;
  if (!hasCf && !hasMw) return;

  if (evt.type === "scope" || evt.type === "replaced") return;

  if (evt.type === "list-add" || evt.type === "list-remove") {
    const item = evt.item;
    const ref = tmdbRef(item);
    if (!ref) return;
    const key = keyOf(ref.type, ref.id);
    if (evt.type === "list-add") {
      if (hasCf) {
        enqueue({ service: "catflix", kind: "bookmark-add", profileId: pid, tmdbId: ref.id, body: { tmdbId: catId(ref.id), meta: catMeta(item, ref.type), group: Array.isArray(item.groups) ? item.groups.filter((g) => typeof g === "string" && g.trim()) : [], favoriteEpisodes: Array.isArray(item.favEps) ? item.favEps : [] } });
      }
      if (hasMw) {
        enqueue({
          service: "meowtv",
          kind: "watchlist-add",
          profileId: pid,
          key,
          mediaId: ref.id,
          body: {
            media_id: numId(ref.id),
            media_type: ref.type,
            title: item.title || "Untitled",
            poster_path: posterPathOf(item) || null,
            backdrop_path: backdropPathOf(item) || null,
            // "watching" is the normal MeowTV Watchlist. "planned" put every
            // bookmark under Planned on the website.
            status: String(item.mwStatus || "watching"),
          },
        });
      }
    } else {
      if (hasCf) enqueue({ service: "catflix", kind: "bookmark-remove", profileId: pid, tmdbId: ref.id });
      if (hasMw) enqueue({ service: "meowtv", kind: "watchlist-remove", profileId: pid, key, mediaId: ref.id });
    }
    return;
  }

  if (evt.type === "progress") {
    const rec = evt.rec;
    if (!rec || rec.nextUp) return;
    if (!tmdbRef(rec.item)) return;
    const key = evt.key;
    const pk = `${pid}|${key}`;
    const prev = pendingProgress.get(pk);
    if (prev) clearTimeout(prev.timer);
    const timer = setTimeout(() => {
      pendingProgress.delete(pk);
      flushProgressEntry(key, rec, pid);
    }, 6000);
    pendingProgress.set(pk, { pid, key, rec, timer });
    return;
  }

  if (evt.type === "progress-remove") {
    const key = evt.key;
    const rec = evt.rec || {};
    const pk = `${pid}|${key}`;
    const prev = pendingProgress.get(pk);
    if (prev) {
      clearTimeout(prev.timer);
      pendingProgress.delete(pk);
    }
    const ref = tmdbRef(rec.item);
    if (!ref) return;
    // Leaving Continue Watching after a finished movie or last episode is not a
    // delete: the finished record stays as watch history on MeowTV too.
    const finished = rec.finished === true || (Number(rec.d) > 0 && Number(rec.t) >= Number(rec.d) - 2) || store.isWatched(rec.item.key, rec.season, rec.episode);
    if (hasCf) {
      const body = {};
      const isTv = ref.type === "tv";
      if (isTv) {
        body.seasonNumber = parseNum(rec.season);
        body.episodeNumber = parseNum(rec.episode);
        const rid = ids.catflix.progress.get(key);
        if (rid) {
          if (rid.seasonId != null) body.seasonId = rid.seasonId;
          if (rid.episodeId != null) body.episodeId = rid.episodeId;
        }
      }
      enqueue({ service: "catflix", kind: "progress-delete", profileId: pid, tmdbId: ref.id, body });
    }
    if (hasMw && !finished) {
      enqueue({ service: "meowtv", kind: "progress-delete", profileId: pid, pid: mwProgId(key, rec.season || 0, rec.episode || 0), match: { key } });
    }
    return;
  }

  if (evt.type === "history") {
    const rec = evt.rec;
    if (!rec || !rec.item) return;
    // Only finished playback is written to Catflix watch history; in-progress
    // positions already go through the progress endpoint.
    if (!rec.finished) return;
    const cp = catHistoryBody(rec, ids);
    const mp = mwProgressBody(rec, true);
    if (!cp || !mp) return;
    if (hasCf) enqueue({ service: "catflix", kind: "history-put", profileId: pid, tmdbId: cp.ref.id, body: cp.body });
    if (hasMw) enqueue({ service: "meowtv", kind: "progress-put", profileId: pid, pid: mp.pid, body: mp.body });
    return;
  }

  if (evt.type === "history-remove") {
    const rec = evt.rec || {};
    const ref = tmdbRef(rec.item);
    if (!ref) return;
    const isTv = ref.type === "tv";
    const rid = isTv ? ids.catflix.history.get(rec.hkey) || ids.catflix.progress.get(rec.key || ref.key) : null;
    if (hasCf) {
      const body = {};
      if (isTv) {
        body.seasonNumber = parseNum(rec.season);
        body.episodeNumber = parseNum(rec.episode);
        if (rid) {
          if (rid.seasonId != null) body.seasonId = rid.seasonId;
          if (rid.episodeId != null) body.episodeId = rid.episodeId;
        }
      }
      enqueue({ service: "catflix", kind: "history-delete", profileId: pid, tmdbId: ref.id, body });
    }
    if (hasMw) {
      const key = keyOf(ref.type, ref.id);
      enqueue({ service: "meowtv", kind: "progress-delete", profileId: pid, pid: mwProgId(key, rec.season || 0, rec.episode || 0), match: { key } });
    }
    return;
  }

  if (evt.type === "progress-clear") {
    const prev = evt.prev || {};
    for (const [key, rec] of Object.entries(prev)) {
      const ref = tmdbRef(rec && rec.item);
      if (!ref) continue;
      if (hasCf) {
        const body = {};
        if (ref.type === "tv") {
          body.seasonNumber = parseNum(rec.season);
          body.episodeNumber = parseNum(rec.episode);
        }
        enqueue({ service: "catflix", kind: "progress-delete", profileId: pid, tmdbId: ref.id, body });
      }
      if (hasMw) enqueue({ service: "meowtv", kind: "progress-delete", profileId: pid, pid: mwProgId(key, rec.season || 0, rec.episode || 0), match: { key } });
    }
    return;
  }

  if (evt.type === "history-clear") {
    const prev = evt.prev || {};
    for (const rec of Object.values(prev)) {
      if (!rec || !rec.item) continue;
      const cp = catHistoryBody(rec, ids);
      if (cp && hasCf) enqueue({ service: "catflix", kind: "history-delete", profileId: pid, tmdbId: cp.ref.id, body: cp.body });
    }
    return;
  }

  if (evt.type === "cleared") {
    // Remote ids we knew about from the last pull are removed one by one.
    if (hasCf) {
      for (const key of ids.catflix.progress.keys()) {
        const m = /^tmdb:(?:tv|movie):(.+)$/.exec(key);
        if (m) enqueue({ service: "catflix", kind: "progress-delete", profileId: pid, tmdbId: m[1], body: {} });
      }
      for (const hkey of ids.catflix.history.keys()) {
        const m = /^tmdb:(?:tv|movie):([^|]+)/.exec(hkey);
        if (m) enqueue({ service: "catflix", kind: "history-delete", profileId: pid, tmdbId: m[1], body: {} });
      }
    }
    if (hasMw) {
      for (const [k, id] of ids.meowtv.watchlist.entries()) enqueue({ service: "meowtv", kind: "watchlist-remove", profileId: pid, key: k, body: null });
      for (const [k] of ids.meowtv.progress.entries()) enqueue({ service: "meowtv", kind: "progress-delete", profileId: pid, pid: k, match: null });
    }
  }
}

function flushProgressEntry(key, rec, pid = opProfileId()) {
  const p = account.get(pid);
  if (!p) return;
  const cp = catProgressBody(rec, false, remoteIdsFor(pid));
  const mp = mwProgressBody(rec, false);
  if (!cp || !mp) return;
  if (p.services.catflix) enqueue({ service: "catflix", kind: "progress-put", profileId: pid, tmdbId: cp.ref.id, body: cp.body });
  if (p.services.meowtv) enqueue({ service: "meowtv", kind: "progress-put", profileId: pid, pid: mp.pid, body: mp.body });
}

/**
 * Push a bookmark's group names (and favorite episodes) back to Catflix after the
 * user edits them in the app. Catflix stores groups as name strings on the bookmark.
 */
export function syncBookmarkGroups(item) {
  if (!item || !item.key) return false;
  const pid = account.activeId;
  const p = account.get(pid);
  if (!p || !p.services.catflix) return false;
  const ref = tmdbRef(item);
  if (!ref) return false;
  enqueue({
    service: "catflix",
    kind: "bookmark-add",
    profileId: pid,
    tmdbId: ref.id,
    body: {
      tmdbId: catId(ref.id),
      meta: catMeta(item, ref.type),
      group: Array.isArray(item.groups) ? item.groups.filter((g) => typeof g === "string" && g.trim()) : [],
      favoriteEpisodes: Array.isArray(item.favEps) ? item.favEps : [],
    },
  });
  return true;
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

let syncPromise = null;
let subscribed = false;

export const sync = {
  get status() {
    return status;
  },
  /** Catflix bookmark group names in the user's order (for the active profile). */
  get groupOrder() {
    return groupOrder;
  },
  onStatus(fn) {
    if (typeof fn !== "function") return () => {};
    statusListeners.add(fn);
    return () => statusListeners.delete(fn);
  },
  _emitStatus: emitStatus,

  init() {
    if (subscribed) return;
    subscribed = true;
    store.on((evt) => {
      try {
        handleStoreEvent(evt);
      } catch {}
    });
    // Retry writes that were waiting when the app last closed.
    if (queue.length) scheduleDrain(900);
  },

  /** Status -> idle after a sign-out or a profile switch. Pending progress goes to its own profile. */
  reset() {
    for (const [pk, entry] of pendingProgress.entries()) {
      clearTimeout(entry.timer);
      pendingProgress.delete(pk);
      flushProgressEntry(entry.key, entry.rec, entry.pid);
    }
    status = { state: "idle", lastSync: status.lastSync, error: "", services: { catflix: "off", meowtv: "off" } };
    emitStatus();
  },

  /** Load everything from the connected accounts and merge it into the active profile. */
  async fullSync(opts = {}) {
    const pid = account.activeId;
    const p = account.get(pid);
    if (!p || (!p.services.catflix && !p.services.meowtv)) {
      status = { ...status, state: "idle", error: "" };
      emitStatus();
      return { ok: false, skipped: true, status };
    }
    if (syncPromise && syncPromise.pid === pid) return syncPromise.promise;
    const ids = remoteIdsFor(pid);
    ensureGroupOrder(pid);
    const run = (async () => {
      status = {
        state: "syncing",
        lastSync: status.lastSync,
        error: "",
        services: {
          catflix: p.services.catflix ? "syncing" : "off",
          meowtv: p.services.meowtv ? "syncing" : "off",
        },
      };
      emitStatus();
      const local = localItemsByKey();
      const applied = [];
      const errors = [];
      let okCount = 0;
      const cf = p.services.catflix;
      const mw = p.services.meowtv;
      const jobs = [];
      if (cf) {
        jobs.push(
          catflixAccount
            .pull(cf)
            .then((data) => {
              applied.push({ svc: "catflix", data });
              if (data.groupOrderOk) {
                groupOrder = data.groupOrder.slice();
                writeGroupOrder(pid, groupOrder);
              }
              status.services.catflix = "ok";
              okCount++;
            })
            .catch((e) => {
              status.services.catflix = "error";
              errors.push("Catflix: " + ((e && e.message) || e));
            })
        );
      }
      if (mw) {
        jobs.push(
          meowtvAccount
            .pull(mw)
            .then((data) => {
              applied.push({ svc: "meowtv", data });
              status.services.meowtv = "ok";
              okCount++;
            })
            .catch((e) => {
              status.services.meowtv = "error";
              errors.push("MeowTV: " + ((e && e.message) || e));
            })
        );
      }
      await Promise.all(jobs);
      // Merge the pull results into the data as it is now, so local changes made while pulling are kept.
      if (account.activeId === pid) {
        const base = { myList: [...store.myList], progress: { ...store.progress }, history: { ...store.history } };
        for (const item of applied) {
          if (item.svc === "catflix") catflixApply(base, local, item.data, ids);
          else meowtvApply(base, local, item.data, ids);
        }
        capHistory(base);
        store.replaceData({ myList: base.myList, progress: base.progress, history: base.history });
      }
      status.error = errors.join(" · ");
      status.lastSync = Date.now();
      status.state = okCount > 0 ? (errors.length ? "ok" : "ok") : "error";
      if (okCount === 0 && errors.some((e) => /Wrong username|expired|401/i.test(e))) status.error = errors.join(" · ");
      emitStatus();
      if (!opts.silent && okCount > 0) {
        const { toast } = await import("./core.js");
        toast("Account data loaded");
      }
      return { ok: okCount > 0, partial: okCount > 0 && errors.length > 0, errors, status };
    })();
    syncPromise = { pid, promise: run };
    try {
      return await run;
    } finally {
      if (syncPromise && syncPromise.promise === run) syncPromise = null;
    }
  },

  /** Push every waiting progress/queue item now (player close, finish, manual sync). */
  async flush() {
    for (const [pk, entry] of pendingProgress.entries()) {
      clearTimeout(entry.timer);
      pendingProgress.delete(pk);
      flushProgressEntry(entry.key, entry.rec, entry.pid);
    }
    if (queueTimer) {
      clearTimeout(queueTimer);
      queueTimer = 0;
    }
    scheduleDrain(0);
    // Wait for this drain attempt to finish (bounded). A failed item stays queued.
    const t0 = Date.now();
    while (Date.now() - t0 < 15000) {
      await new Promise((r) => setTimeout(r, 60));
      if (!draining && queueTimer === 0) break;
    }
    const pending = queue.length;
    return { ok: pending === 0, pending, error: pending ? lastPushError || status.error || "network error" : "" };
  },

  /** Manual sync button: push waiting changes, then pull fresh account data. */
  async syncNow(opts = {}) {
    const pushed = await this.flush();
    // If a local change still cannot be saved, report that failure and do not pull.
    // Pulling first would bring the old remote value back and hide the lost write.
    if (!pushed.ok) {
      status.state = "error";
      status.error = `Some changes could not be saved: ${pushed.error}`;
      emitStatus();
      return { ok: false, partial: false, errors: [status.error], status, pending: pushed.pending };
    }
    return this.fullSync(opts);
  },

  _debug: {
    get remoteIds() {
      return remoteIdsFor(account.activeId);
    },
    get queueLength() {
      return queue.length;
    },
    get pending() {
      return pendingProgress.size;
    },
  },
};
