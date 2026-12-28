// Core helpers: DOM utilities, settings / My List / progress store, lists, icons.

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

export function esc(v) {
  return String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

export function fmtTime(sec) {
  sec = Math.max(0, Math.floor(Number(sec) || 0));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
}

export function loadJSON(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}
export function saveJSON(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}

// Shown in Settings -> About. Keep it equal to the versionName in tools/build_apk.sh.
export const APP_VERSION = "1.6.0";

// Built-in update link. The app checks this by itself at launch and from
// Settings; the user never has to enter a link. The value points to update.json
// (or to a folder that holds update.json and ZStream.apk).
export const DEFAULT_UPDATE_URL =
  "https://github.com/PENGUWENGU/yahmeinstream/releases/latest/download/update.json";

// ---------------------------------------------------------------------------
// Option lists (shared by Settings and the Player menus)
// ---------------------------------------------------------------------------

// Colors are also used for the theme preview tiles in Settings.
export const THEMES = [
  { id: "midnight", name: "Midnight", accent: "#ff8a2a", bg: "#070708", surface: "#15151b", surface2: "#1e1e27", text: "#f5f5f7" },
  { id: "ocean", name: "Deep Sea", accent: "#38bdf8", bg: "#03070e", surface: "#0c1a2a", surface2: "#12263b", text: "#f5f5f7" },
  { id: "violet", name: "Violet", accent: "#b58cff", bg: "#090512", surface: "#191226", surface2: "#241a38", text: "#f5f5f7" },
  { id: "emerald", name: "Emerald", accent: "#34d399", bg: "#03100b", surface: "#0c2219", surface2: "#123024", text: "#f5f5f7" },
  { id: "crimson", name: "Crimson", accent: "#fb5a6a", bg: "#100507", surface: "#241014", surface2: "#32171d", text: "#f5f5f7" },
  { id: "gold", name: "Gold", accent: "#f5b73b", bg: "#0d0a04", surface: "#211a0c", surface2: "#2e2411", text: "#f5f5f7" },
];

// Accent colors that can override the theme accent. "" = keep the theme color.
export const ACCENTS = [
  { id: "", name: "Theme default" },
  { id: "#ff8a2a", name: "Orange" },
  { id: "#38bdf8", name: "Sky blue" },
  { id: "#b58cff", name: "Violet" },
  { id: "#34d399", name: "Emerald" },
  { id: "#fb5a6a", name: "Crimson" },
  { id: "#f5b73b", name: "Gold" },
  { id: "#f472b6", name: "Pink" },
  { id: "#a3e635", name: "Lime" },
  { id: "#2dd4bf", name: "Teal" },
  { id: "#e5e7eb", name: "Silver" },
];

export const CARD_SIZES = [
  { id: "sm", name: "Small", scale: 0.85, note: "128 px wide posters" },
  { id: "md", name: "Medium", scale: 1, note: "150 px wide posters" },
  { id: "lg", name: "Large", scale: 1.15, note: "172 px wide posters" },
  { id: "xl", name: "Extra large", scale: 1.3, note: "195 px wide posters" },
];

export const UPSCALER_MODES = [
  { id: "off", name: "Off", desc: "No change. The video plays as it is." },
  { id: "auto", name: "Auto", desc: "Picks the best mode for this device." },
  { id: "smooth", name: "Smooth", desc: "Softens edges and hides small noise." },
  { id: "crisp", name: "Crisp", desc: "Clean edges and sharper text." },
  { id: "sharp", name: "Sharp", desc: "Stronger sharpening for low quality video." },
  { id: "anime", name: "Anime", desc: "Sharp lines for animation." },
  { id: "anime4k", name: "Anime 4K", desc: "Strongest line and edge boost for anime." },
  { id: "detail", name: "Detail", desc: "Brings out small details in the picture." },
  { id: "cinematic", name: "Cinematic", desc: "Film-like contrast and fine grain." },
  { id: "vivid", name: "Vivid", desc: "More color and stronger contrast." },
  { id: "ai-light", name: "AI · Light", desc: "Light multi-pass enhancement. Fast." },
  { id: "ai-high", name: "AI · High", desc: "Stronger multi-pass enhancement." },
  { id: "ai-max", name: "AI · Max", desc: "Maximum enhancement. Needs a fast GPU." },
];

export const SPATIAL_MODES = [
  { id: "off", name: "Off", desc: "Normal stereo sound." },
  { id: "spatial", name: "Spatial (Headphones)", desc: "Surround effect for headphones." },
  { id: "surround", name: "Virtual Surround 5.1", desc: "Five-speaker surround on any speakers." },
  { id: "surround71", name: "Virtual Surround 7.1", desc: "Wider seven-speaker surround." },
  { id: "cinema", name: "Cinema (Wide Stereo)", desc: "Wide stereo sound for movies." },
  { id: "concert", name: "Concert Hall", desc: "Large hall echo and space." },
  { id: "stadium", name: "Stadium", desc: "Big open echo like a stadium." },
  { id: "dialog", name: "Dialog Boost", desc: "Makes voices and speech clearer." },
  { id: "night", name: "Night Mode", desc: "Quiet sounds up, loud sounds down." },
  { id: "bass", name: "Bass Boost", desc: "More low end and punch." },
  { id: "club", name: "Club / EDM", desc: "Strong bass and bright highs." },
  { id: "vocal", name: "Vocal Focus", desc: "Pushes singing and speech forward." },
  { id: "studio", name: "Studio Reference", desc: "Flat and neutral sound." },
];

export const SUB_SIZE_STEPS = [80, 100, 125, 150];
export const SUB_BG_STEPS = [0, 0.3, 0.6, 0.85];
export const SUB_DELAY_STEPS = [-2, -1.5, -1, -0.5, 0, 0.5, 1, 1.5, 2];
export const SWITCH_WHEN_STEPS = [10, 20, 30, 45, 60];
export const SPEED_STEPS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
export const SUB_LANG_STATES = { en: "off", off: "en" };
export const SUB_LANG_NAMES = { en: "English", off: "Off" };

export const QUALITY_PREFS = [
  { id: "auto", name: "Auto", desc: "Best quality the stream offers. Adapts to your connection." },
  { id: "2160", name: "4K", desc: "Up to 2160p when the stream has it." },
  { id: "1080", name: "1080p", desc: "Full HD. Lower levels are used if needed." },
  { id: "720", name: "720p", desc: "HD. Saves data and helps on slow links." },
  { id: "480", name: "480p", desc: "Small files and low data use." },
];

export const CARD_STYLES = [
  { id: "full", name: "Full", desc: "Poster, type badge and rating." },
  { id: "minimal", name: "Minimal", desc: "Poster and title only. Less clutter." },
];

export const SUB_COLORS = [
  { id: "#ffffff", name: "White" },
  { id: "#ffe14d", name: "Yellow" },
  { id: "#66e0ff", name: "Cyan" },
  { id: "#8dff9a", name: "Green" },
];

export const SOURCE_FIRST_ANIME = [
  { id: "miruro", name: "Miruro first" },
  { id: "meowtv", name: "MeowTV first" },
  { id: "catflix", name: "Catflix first" },
];
export const SOURCE_FIRST_TV = [
  { id: "meowtv", name: "MeowTV first" },
  { id: "catflix", name: "Catflix first" },
];

export function subDelayLabel(v) {
  const n = Number(v) || 0;
  return n === 0 ? "Synced" : `${n > 0 ? "+" : ""}${n}s`;
}
export function subColorName(hex) {
  return (SUB_COLORS.find((c) => c.id === String(hex || "").toLowerCase()) || SUB_COLORS[0]).name;
}

/** Order of the three sites for anime, starting with the chosen first site. */
export function animeOrder(first) {
  const base = ["miruro", "meowtv", "catflix"];
  const f = base.includes(first) ? first : "miruro";
  return [f, ...base.filter((id) => id !== f)];
}
/** Order of the two movie/TV sites, starting with the chosen first site. */
export function tvOrder(first) {
  return first === "catflix" ? ["catflix", "meowtv"] : ["meowtv", "catflix"];
}
export const SITE_NAMES = { miruro: "Miruro", meowtv: "MeowTV", catflix: "Catflix" };

export const DEFAULT_SETTINGS = {
  theme: "midnight",
  accent: "", // "" = accent comes from the theme
  cardSize: "md", // sm | md | lg | xl
  cardStyle: "full", // full | minimal
  upscaler: "off",
  spatial: "off",
  autoSkip: false,
  autoplayNext: true,
  switchWhen: 30,
  speed: 1,
  qualityPref: "auto", // auto | 2160 | 1080 | 720 | 480
  subSize: 100,
  subBg: 0.6,
  subColor: "#ffffff",
  subOutline: true,
  subDelay: 0, // seconds; positive = subtitles show later
  subLang: "en", // preferred subtitle language: "en" | "off" (English only)
  subSdhOnly: true, // anime: use SDH (hearing-impaired) subtitles only
  subAutoSync: true, // sync subtitles to the audio automatically (ElevenLabs or audio analysis)
  elevenLabsKey: "", // optional personal ElevenLabs API key for word-level subtitle sync
  audioLang: "en", // English only; kept so saved settings stay compatible
  miruroAudio: "sub", // preferred Miruro track: "sub" | "dub"
  useMiruro: true,
  useMeowTV: true,
  useCatflix: true,
  animeSourceFirst: "miruro", // miruro | meowtv | catflix
  tvSourceFirst: "meowtv", // meowtv | catflix
};

export const SETTINGS_KEY = "zstream.settings.v1";
export const MYLIST_KEY = "zstream.mylist.v1";
export const PROGRESS_KEY = "zstream.progress.v1";
export const HISTORY_KEY = "zstream.history.v1";
export const UPDATE_KEY = "zstream.update.v1";
export const GUEST_SCOPE = "guest";
const SCOPE_PREFIX = "zstream.scope.v2.";

/** Storage keys of one account scope (guest = the old local keys). */
function scopeKeys(scope) {
  if (!scope || scope === GUEST_SCOPE) return { list: MYLIST_KEY, progress: PROGRESS_KEY, history: HISTORY_KEY };
  const p = SCOPE_PREFIX + String(scope);
  return { list: p + ".mylist", progress: p + ".progress", history: p + ".history" };
}

/** Cached (offline) data of one profile. The server data replaces it on every sync. */
export function loadScopeData(scope) {
  const k = scopeKeys(scope);
  const list = loadJSON(k.list, []);
  const progress = loadJSON(k.progress, {});
  const history = loadJSON(k.history, {});
  return {
    myList: Array.isArray(list) ? list : [],
    progress: progress && typeof progress === "object" && !Array.isArray(progress) ? progress : {},
    history: history && typeof history === "object" && !Array.isArray(history) ? history : {},
  };
}

const storeEvents = new Set();
function emitStore(evt) {
  for (const fn of storeEvents) {
    try {
      fn(evt);
    } catch {}
  }
}

/** Closest step in `steps` for a saved number; `fallback` when it is not a number. */
function nearestStep(steps, value, fallback) {
  const n = typeof value === "boolean" || value === null || value === "" || value === undefined ? NaN : Number(value);
  if (!Number.isFinite(n)) return fallback;
  if (steps.includes(n)) return n;
  return steps.reduce((a, b) => (Math.abs(b - n) < Math.abs(a - n) ? b : a));
}

/** Saved settings merged with defaults; unknown or broken values fall back to valid ones. */
function sanitizeSettings(raw) {
  const d = DEFAULT_SETTINGS;
  const s = { ...d, ...(raw && typeof raw === "object" ? raw : {}) };
  if (!THEMES.some((x) => x.id === s.theme)) s.theme = d.theme;
  if (s.accent !== "" && !ACCENTS.some((x) => x.id === s.accent)) s.accent = d.accent;
  if (!CARD_SIZES.some((x) => x.id === s.cardSize)) s.cardSize = d.cardSize;
  if (!CARD_STYLES.some((x) => x.id === s.cardStyle)) s.cardStyle = d.cardStyle;
  if (!UPSCALER_MODES.some((x) => x.id === s.upscaler)) s.upscaler = d.upscaler;
  if (!QUALITY_PREFS.some((x) => x.id === s.qualityPref)) s.qualityPref = d.qualityPref;
  if (!SPATIAL_MODES.some((x) => x.id === s.spatial)) s.spatial = d.spatial;
  s.autoSkip = !!s.autoSkip;
  s.autoplayNext = s.autoplayNext !== false;
  s.switchWhen = nearestStep(SWITCH_WHEN_STEPS, s.switchWhen, d.switchWhen);
  s.speed = nearestStep(SPEED_STEPS, s.speed, d.speed);
  s.subSize = nearestStep(SUB_SIZE_STEPS, s.subSize, d.subSize);
  s.subBg = nearestStep(SUB_BG_STEPS, s.subBg, d.subBg);
  s.subColor = String(s.subColor || "").toLowerCase();
  if (!SUB_COLORS.some((x) => x.id === s.subColor)) s.subColor = d.subColor;
  s.subOutline = s.subOutline !== false;
  s.subDelay = nearestStep(SUB_DELAY_STEPS, s.subDelay, d.subDelay);
  s.subSdhOnly = s.subSdhOnly !== false;
  s.subAutoSync = s.subAutoSync !== false;
  s.elevenLabsKey = typeof s.elevenLabsKey === "string" ? s.elevenLabsKey.trim().slice(0, 200) : "";
  if (!SUB_LANG_STATES[s.subLang]) s.subLang = d.subLang;
  s.audioLang = "en";
  if (s.miruroAudio !== "sub" && s.miruroAudio !== "dub") s.miruroAudio = d.miruroAudio;
  s.useMiruro = s.useMiruro !== false;
  s.useMeowTV = s.useMeowTV !== false;
  s.useCatflix = s.useCatflix !== false;
  if (!SOURCE_FIRST_ANIME.some((x) => x.id === s.animeSourceFirst)) s.animeSourceFirst = d.animeSourceFirst;
  if (!SOURCE_FIRST_TV.some((x) => x.id === s.tvSourceFirst)) s.tvSourceFirst = d.tvSourceFirst;
  return s;
}

export const store = {
  settings: sanitizeSettings(loadJSON(SETTINGS_KEY, {})),
  scopeId: GUEST_SCOPE,
  myList: [],
  progress: {},
  history: {},
  update: (() => {
    const raw = loadJSON(UPDATE_KEY, {});
    return {
      url: raw && typeof raw.url === "string" ? raw.url.trim() : "",
      lastCheck: Number(raw && raw.lastCheck) || 0,
      seenCode: Number(raw && raw.seenCode) || 0,
    };
  })(),

  /** Listen for data changes (used by the account sync engine). */
  on(fn) {
    if (typeof fn !== "function") return () => {};
    storeEvents.add(fn);
    return () => storeEvents.delete(fn);
  },

  /** Show the cached data of another profile scope ("guest" or a profile id). */
  switchScope(scope) {
    const next = String(scope || GUEST_SCOPE) || GUEST_SCOPE;
    if (next === this.scopeId) return;
    this.scopeId = next;
    const d = loadScopeData(next);
    this.myList = d.myList;
    this.progress = d.progress;
    this.history = d.history;
    emitStore({ type: "scope", scope: next });
  },

  /** Write account data into a scope's cache (default: the active scope). */
  replaceData(data, scope = this.scopeId) {
    const keys = scopeKeys(scope);
    const next = {
      myList: Array.isArray(data && data.myList) ? data.myList : loadScopeData(scope).myList,
      progress: data && data.progress && typeof data.progress === "object" ? data.progress : loadScopeData(scope).progress,
      history: data && data.history && typeof data.history === "object" ? data.history : loadScopeData(scope).history,
    };
    saveJSON(keys.list, next.myList);
    saveJSON(keys.progress, next.progress);
    saveJSON(keys.history, next.history);
    if (scope === this.scopeId) {
      this.myList = next.myList;
      this.progress = next.progress;
      this.history = next.history;
    }
    if (scope === this.scopeId) emitStore({ type: "replaced", scope });
  },

  saveSettings() {
    saveJSON(SETTINGS_KEY, this.settings);
    applyTheme();
  },
  saveUpdate() {
    saveJSON(UPDATE_KEY, this.update);
  },
  updateUrl() {
    return String(this.update.url || DEFAULT_UPDATE_URL || "").trim();
  },
  saveMyList() {
    saveJSON(scopeKeys(this.scopeId).list, this.myList);
  },
  saveProgress() {
    saveJSON(scopeKeys(this.scopeId).progress, this.progress);
  },

  inMyList(key) {
    return this.myList.some((x) => x.key === key);
  },
  toggleMyList(item) {
    if (!item || !item.key) return false;
    const i = this.myList.findIndex((x) => x.key === item.key);
    if (i >= 0) {
      const [removed] = this.myList.splice(i, 1);
      this.saveMyList();
      emitStore({ type: "list-remove", item: removed });
      return false;
    }
    const added = { ...item, addedAt: Date.now() };
    this.myList.unshift(added);
    this.saveMyList();
    emitStore({ type: "list-add", item: added });
    return true;
  },
  removeFromMyList(key) {
    const item = this.myList.find((x) => x.key === key) || null;
    this.myList = this.myList.filter((x) => x.key !== key);
    this.saveMyList();
    emitStore({ type: "list-remove", item: item || { key } });
  },

  setProgress(key, rec) {
    if (!key) return;
    if (rec && rec.done) {
      const prev = this.progress[key] || null;
      delete this.progress[key];
      this.saveProgress();
      emitStore({ type: "progress-remove", key, rec: prev || rec });
      return;
    }
    const stored = { ...rec, updatedAt: Date.now() };
    this.progress[key] = stored;
    this.saveProgress();
    emitStore({ type: "progress", key, rec: stored });
  },
  getProgress(key) {
    return this.progress[key] || null;
  },
  continueList() {
    return Object.entries(this.progress)
      .map(([key, v]) => ({ key, ...v }))
      .filter((x) => x && (x.nextUp || x.t > 10))
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  },
  clearProgress() {
    const prev = this.progress;
    this.progress = {};
    this.saveProgress();
    emitStore({ type: "progress-clear", prev });
  },

  // Watch history: one record per movie, or per episode of a series.
  saveHistory() {
    saveJSON(scopeKeys(this.scopeId).history, this.history);
  },
  recordHistory(rec) {
    if (!rec || !rec.hkey) return;
    const prev = this.history[rec.hkey] || {};
    // Skip tiny periodic rewrites during playback; pause, close and finish still save.
    if (
      prev.updatedAt &&
      prev.finished === !!rec.finished &&
      Math.abs((Number(prev.t) || 0) - (Number(rec.t) || 0)) < 4 &&
      Date.now() - prev.updatedAt < 25000
    ) {
      return;
    }
    const merged = { ...prev, ...rec, updatedAt: Date.now() };
    merged.finished = !!merged.finished;
    this.history[rec.hkey] = merged;
    const entries = Object.values(this.history);
    if (entries.length > 300) {
      entries.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
      this.history = {};
      for (const e of entries.slice(0, 300)) this.history[e.hkey] = e;
    }
    this.saveHistory();
    emitStore({ type: "history", rec: merged });
  },
  historyList() {
    return Object.entries(this.history)
      .map(([hkey, v]) => ({ hkey, ...v }))
      .filter((x) => x && x.item && x.item.key)
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  },
  getHistory(hkey) {
    const h = this.history[hkey];
    return h ? { hkey, ...h } : null;
  },
  removeHistory(hkey) {
    const rec = this.history[hkey];
    if (!rec) return;
    delete this.history[hkey];
    this.saveHistory();
    emitStore({ type: "history-remove", rec: { hkey, ...rec } });
  },
  clearHistory() {
    const prev = this.history;
    this.history = {};
    this.saveHistory();
    emitStore({ type: "history-clear", prev });
  },
  isWatched(itemKey, season, episode) {
    const s = Number(season) || 0;
    const e = Number(episode) || 0;
    return Object.values(this.history).some(
      (h) => h && h.key === itemKey && Number(h.season || 0) === s && Number(h.episode || 0) === e && h.finished
    );
  },

  clearAll() {
    this.myList = [];
    this.progress = {};
    this.history = {};
    this.settings = { ...DEFAULT_SETTINGS };
    this.saveMyList();
    this.saveProgress();
    this.saveHistory();
    this.saveSettings();
    emitStore({ type: "cleared" });
  },
};

// Load the starting scope (guest, or the active profile set by account.load()).
(function initStoreScope() {
  const d = loadScopeData(store.scopeId);
  store.myList = d.myList;
  store.progress = d.progress;
  store.history = d.history;
})();

// One-time import: on the first launch after the 1.5 update, copy unfinished
// Continue Watching entries (played more than 10 s) into Watch history.
(function importLegacyProgress() {
  try {
    const FLAG = "zstream.history.migrated.v1";
    if (localStorage.getItem(FLAG)) return;
    if (store.scopeId !== GUEST_SCOPE) return;
    if (Object.keys(store.history).length === 0) {
      for (const [key, p] of Object.entries(store.progress || {})) {
        if (!p || !p.item || p.nextUp || !(Number(p.t) > 10)) continue;
        const season = Number(p.season) || 0;
        const episode = Number(p.episode) || 0;
        const hkey = `${key}|s${season}e${episode}`;
        store.history[hkey] = {
          hkey,
          key,
          item: p.item,
          season,
          episode,
          episodeTitle: p.episodeTitle || "",
          t: Number(p.t) || 0,
          d: Number(p.d) || 0,
          finished: false,
          updatedAt: Number(p.updatedAt) || Date.now(),
        };
      }
      if (Object.keys(store.history).length) store.saveHistory();
    }
    localStorage.setItem(FLAG, "1");
  } catch {}
})();

/** Dark or light text color that reads well on top of `hex`. */
export function inkFor(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ""));
  if (!m) return "#101014";
  const n = parseInt(m[1], 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return lum > 0.6 ? "#101014" : "#ffffff";
}

/** Apply theme, accent color and poster size (called on every settings save). */
export function applyTheme() {
  const s = store.settings;
  const t = (THEMES.find((x) => x.id === s.theme) || THEMES[0]).id;
  const root = document.documentElement;
  root.dataset.theme = t;
  root.dataset.cards = s.cardStyle === "minimal" ? "minimal" : "full";
  const r = root.style;
  const accent = /^#[0-9a-f]{6}$/i.test(String(s.accent || "")) ? s.accent : "";
  if (accent) {
    r.setProperty("--accent", accent);
    r.setProperty("--accent-ink", inkFor(accent));
  } else {
    r.removeProperty("--accent");
    r.removeProperty("--accent-ink");
  }
  const cs = CARD_SIZES.find((x) => x.id === s.cardSize) || CARD_SIZES[1];
  r.setProperty("--card-scale", String(cs.scale));
}

/** Apply subtitle text size and background box. */
export function applySubtitleStyle() {
  const r = document.documentElement.style;
  r.setProperty("--sub-scale", String((Number(store.settings.subSize) || 100) / 100));
  r.setProperty("--sub-bg", String(Number(store.settings.subBg) || 0));
  r.setProperty("--sub-color", store.settings.subColor || "#ffffff");
  r.setProperty("--sub-shadow", store.settings.subOutline === false ? "none" : "0 2px 6px #000, 0 0 3px #000");
}

export function subBgLabel(v) {
  if (Number(v) <= 0) return "Off";
  if (Number(v) >= 0.8) return "Dark";
  if (Number(v) >= 0.5) return "Medium";
  return "Light";
}

export function cycleOption(list, currentId) {
  const i = list.findIndex((x) => x.id === currentId);
  return list[(i + 1) % list.length];
}
export function optionName(list, id) {
  return (list.find((x) => x.id === id) || list[0] || { name: String(id) }).name;
}
export function stepOption(steps, current) {
  const i = steps.indexOf(Number(current));
  return steps[(i + 1) % steps.length];
}

export function toast(msg, ms = 3000) {
  const root = document.getElementById("toast-root");
  if (!root) return;
  const el = document.createElement("div");
  el.className = "toast";
  el.textContent = String(msg);
  root.appendChild(el);
  setTimeout(() => {
    el.classList.add("out");
    setTimeout(() => el.remove(), 260);
  }, ms);
}

// ---------------------------------------------------------------------------
// Inline SVG icons (stroke style, 24x24)
// ---------------------------------------------------------------------------
const P = {
  back: '<path d="M15 5l-7 7 7 7"/>',
  play: '<path d="M7 4l13 8-13 8z" fill="currentColor" stroke="none"/>',
  pause: '<rect x="6" y="4" width="4" height="16" fill="currentColor" stroke="none"/><rect x="14" y="4" width="4" height="16" fill="currentColor" stroke="none"/>',
  home: '<path d="M3 11.5 12 4l9 7.5"/><path d="M5.5 10v10h13V10"/>',
  anime: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M10 9.5l5 2.5-5 2.5z" fill="currentColor"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M20.5 20.5 16.5 16.5"/>',
  list: '<path d="M6 4h12v16l-6-4-6 4z"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9 7 7M17 17l2.1 2.1M19.1 4.9 17 7M7 17l-2.1 2.1"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 20c1.5-3.6 4.4-5.5 8-5.5s6.5 1.9 8 5.5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  cc: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M10 10.5c-.5-.7-1.2-1-2-1-1.4 0-2.3 1.1-2.3 2.5S6.6 14.5 8 14.5c.8 0 1.5-.3 2-1M18 10.5c-.5-.7-1.2-1-2-1-1.4 0-2.3 1.1-2.3 2.5s.9 2.5 2.3 2.5c.8 0 1.5-.3 2-1"/>',
  audio: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M15.5 9c1.2 1.6 1.2 4.4 0 6M18 6.5c2.3 2.9 2.3 8.1 0 11"/>',
  hd: '<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M7 9.5v5M7 12h3M10 9.5v5M13.5 9.5h2a2.5 2.5 0 0 1 0 5h-2z"/>',
  wand: '<path d="M4 20 16 8M14 4l1 2 2 1-2 1-1 2-1-2-2-1 2-1zM19 12l.7 1.3L21 14l-1.3.7L19 16l-.7-1.3L17 14l1.3-.7z"/>',
  headphones: '<path d="M4 14v-2a8 8 0 0 1 16 0v2"/><rect x="3" y="13" width="4" height="7" rx="1.5"/><rect x="17" y="13" width="4" height="7" rx="1.5"/>',
  layers: '<path d="M12 3 3 8l9 5 9-5z"/><path d="M3 12.5 12 17.5l9-5M3 16.5 12 21.5l9-5"/>',
  episodes: '<path d="M4 6h16M4 12h16M4 18h10"/><path d="M17 15.5l4 2.5-4 2.5z" fill="currentColor"/>',
  next: '<path d="M5 5l10 7-10 7z" fill="currentColor" stroke="none"/><path d="M18 5v14"/>',
  replay: '<path d="M4 12a8 8 0 1 0 2.5-5.8"/><path d="M4 4v4.5h4.5"/>',
  star: '<path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9L12 17l-5.2 2.7 1-5.9L3.5 9.7l5.9-.8z"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5.3l3.5 2"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6.5 7l1 13h9l1-13"/>',
  refresh: '<path d="M20 12a8 8 0 1 1-2.4-5.7"/><path d="M20 4v4.5h-4.5"/>',
  film: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 4v16M17 4v16M3 9h4M3 15h4M17 9h4M17 15h4"/>',
  palette: '<path d="M12 3a9 9 0 1 0 0 18h1.4a2 2 0 0 0 1.5-3.2 2 2 0 0 1 1.6-3.3h1.7a2.6 2.6 0 0 0 2-2.6A9 9 0 0 0 12 3z"/><circle cx="7.8" cy="11.2" r="1" fill="currentColor" stroke="none"/><circle cx="10.3" cy="7.6" r="1" fill="currentColor" stroke="none"/><circle cx="14.8" cy="7.8" r="1" fill="currentColor" stroke="none"/>',
  drop: '<path d="M12 3s6 6.2 6 10.5a6 6 0 0 1-12 0C6 9.2 12 3 12 3z"/>',
  grid: '<rect x="4" y="4" width="7" height="7" rx="1.6"/><rect x="13" y="4" width="7" height="7" rx="1.6"/><rect x="4" y="13" width="7" height="7" rx="1.6"/><rect x="13" y="13" width="7" height="7" rx="1.6"/>',
  text: '<path d="M5 6h14M12 6v13M8.5 19h7"/>',
  square: '<rect x="4" y="5" width="16" height="14" rx="3"/>',
  logout: '<path d="M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4"/><path d="M15.8 8l4 4-4 4M19.8 12H9"/>',
  bookmark: '<path d="M6 4h12v16l-6-4-6 4z"/>',
  download: '<path d="M12 4v11M7.5 11 12 15.5 16.5 11M5 19.5h14"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1.2 1.2"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1.2-1.2"/>',
  volume: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M15.5 9c1.2 1.6 1.2 4.4 0 6"/>',
};

export function icon(name, cls = "") {
  return `<svg class="ico ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[name] || ""}</svg>`;
}

// Poster / backdrop fallback when there is no image.
export function placeholderPoster(title) {
  const letter = esc(String(title || "?").trim().charAt(0).toUpperCase() || "?");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 450"><rect width="300" height="450" fill="#1b1b22"/><text x="150" y="255" font-family="Arial,sans-serif" font-size="130" font-weight="700" fill="#55556a" text-anchor="middle">${letter}</text></svg>`;
  return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
}
