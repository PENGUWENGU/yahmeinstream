// Mega account hub: several local viewer profiles, each connected to a Catflix
// account and/or a MeowTV account. One profile = one viewer ("Who's watching?").
// Sign-in tokens live here; watch data is loaded from the services by sync.js.
import { loadJSON, saveJSON, GUEST_SCOPE } from "./core.js";
import { AccountError } from "./account_common.js";
import { catflixAccount } from "./catflix_account.js";
import { meowtvAccount } from "./meowtv_account.js";

export { AccountError };

const PROFILES_KEY = "zstream.profiles.v2";
const LEGACY_ACCOUNT_KEY = "zstream.account.v1";
const DEVICE_KEY = "zstream.device.v1";
const ACTIVE_KEY = "zstream.activeProfile.v2";

// Profile icons use the icon names the Catflix account server knows.
export const PROFILE_ICONS = [
  { id: "cat", name: "Cat" },
  { id: "tv", name: "TV" },
  { id: "ghost", name: "Ghost" },
  { id: "fire", name: "Fire" },
  { id: "headphones", name: "Headphones" },
  { id: "rising_star", name: "Star" },
  { id: "saturn", name: "Planet" },
  { id: "coffee", name: "Coffee" },
];

export const PROFILE_COLORS = [
  { id: "#ff8a2a", name: "Orange" },
  { id: "#0a54ff", name: "Blue" },
  { id: "#34d399", name: "Green" },
  { id: "#b58cff", name: "Purple" },
  { id: "#f472b6", name: "Pink" },
  { id: "#38bdf8", name: "Sky" },
  { id: "#f5b73b", name: "Gold" },
  { id: "#fb5a6a", name: "Red" },
];

const ICON_SVG = {
  cat: '<path d="M5 9.5 6 4l4.2 3h3.6L18 4l1 5.5a7.5 7.5 0 1 1-14 0z"/><circle cx="9.3" cy="12" r="1" fill="currentColor" stroke="none"/><circle cx="14.7" cy="12" r="1" fill="currentColor" stroke="none"/>',
  tv: '<rect x="3" y="7" width="18" height="12" rx="2"/><path d="M8 3l4 4 4-4"/>',
  ghost: '<path d="M5 20V11a7 7 0 0 1 14 0v9l-2.3-2-2.4 2-2.3-2-2.3 2-2.4-2z"/><circle cx="9.5" cy="11" r="1" fill="currentColor" stroke="none"/><circle cx="14.5" cy="11" r="1" fill="currentColor" stroke="none"/>',
  fire: '<path d="M12 3c1 4 5 5 5 10a5 5 0 0 1-10 0c0-2 1-3 2-4 0 1 1 2 2 2 0-3 0-5 1-8z"/>',
  headphones: '<path d="M4 14v-2a8 8 0 0 1 16 0v2"/><rect x="3" y="13" width="4" height="7" rx="1.5"/><rect x="17" y="13" width="4" height="7" rx="1.5"/>',
  rising_star: '<path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9L12 17l-5.2 2.7 1-5.9L3.5 9.7l5.9-.8z"/>',
  saturn: '<circle cx="12" cy="12" r="5"/><path d="M3 15c4.5 2.2 14 0 18-4.5"/>',
  coffee: '<path d="M4 8h13v6a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5z"/><path d="M17 9h2a3 3 0 0 1 0 6h-2"/>',
};

/** SVG inner markup for an account profile icon name. */
export function profileIconMarkup(id) {
  return ICON_SVG[id] || ICON_SVG.rising_star;
}

function cleanColor(v, fallback) {
  return /^#[0-9a-f]{6}$/i.test(String(v || "")) ? String(v).toLowerCase() : fallback;
}

function cleanIcon(v) {
  return PROFILE_ICONS.some((x) => x.id === v) ? v : "rising_star";
}

function newId() {
  return "p_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

function cleanService(raw, kind) {
  if (!raw || typeof raw !== "object" || !raw.token) return null;
  const user = raw.user && typeof raw.user === "object" ? raw.user : {};
  const out = { token: String(raw.token), user, savedAt: Number(raw.savedAt) || Date.now() };
  if (kind === "catflix") out.session = raw.session && typeof raw.session === "object" ? raw.session : {};
  return out;
}

function cleanProfile(raw, index) {
  if (!raw || typeof raw !== "object") return null;
  const services = raw.services && typeof raw.services === "object" ? raw.services : {};
  return {
    id: String(raw.id || newId()),
    name: String(raw.name || "").trim() || `Viewer ${index + 1}`,
    colorA: cleanColor(raw.colorA, PROFILE_COLORS[index % PROFILE_COLORS.length].id),
    colorB: cleanColor(raw.colorB, PROFILE_COLORS[(index + 2) % PROFILE_COLORS.length].id),
    icon: cleanIcon(raw.icon),
    services: {
      catflix: cleanService(services.catflix, "catflix"),
      meowtv: cleanService(services.meowtv, "meowtv"),
    },
    createdAt: Number(raw.createdAt) || Date.now(),
    lastActiveAt: Number(raw.lastActiveAt) || 0,
  };
}

const listeners = new Set();

export const account = {
  profiles: [],
  activeId: "",
  data: null, // active profile's Catflix data, kept for older callers

  load() {
    const saved = loadJSON(PROFILES_KEY, null);
    let list = saved && Array.isArray(saved.profiles) ? saved.profiles.map(cleanProfile).filter(Boolean) : [];
    let activeId = saved && typeof saved.activeId === "string" ? saved.activeId : loadJSON(ACTIVE_KEY, "");
    // One-time migration: the single Catflix sign-in of version 1.5 becomes a profile.
    const legacy = loadJSON(LEGACY_ACCOUNT_KEY, null);
    if (!list.length && legacy && legacy.token) {
      const u = legacy.user || {};
      list = [
        cleanProfile(
          {
            id: newId(),
            name: u.nickname || u.username || "Viewer 1",
            colorA: (u.profile && u.profile.colorA) || "#ff8a2a",
            colorB: (u.profile && u.profile.colorB) || "#0a54ff",
            icon: (u.profile && u.profile.icon) || "cat",
            services: { catflix: { token: legacy.token, user: u, session: legacy.session || {}, savedAt: legacy.savedAt } },
            createdAt: Number(legacy.savedAt) || Date.now(),
            lastActiveAt: Date.now(),
          },
          0
        ),
      ].filter(Boolean);
      activeId = list[0].id;
      dataMigrationDone(list, activeId);
    } else if (saved && list.length === 0) {
      activeId = "";
    } else if (!list.length) {
      // First run: start with a local "Guest" profile so the picker is never empty.
      list = [
        cleanProfile(
          { id: newId(), name: "Guest", colorA: "#7c5cff", colorB: "#3b82f6", icon: "ghost", createdAt: Date.now(), lastActiveAt: Date.now() },
          0
        ),
      ].filter(Boolean);
      activeId = list[0] ? list[0].id : "";
      dataMigrationDone(list, activeId);
    }
    this.profiles = list;
    this.activeId = list.some((p) => p.id === activeId) ? activeId : list[0] ? list[0].id : "";
    this._persist(false);
    this._syncDataRef();
    return this.profiles;
  },

  _persist(emit = true) {
    saveJSON(PROFILES_KEY, { activeId: this.activeId, profiles: this.profiles });
    saveJSON(ACTIVE_KEY, this.activeId);
    if (emit) this._emit();
  },

  _syncDataRef() {
    const p = this.active();
    const cf = p && p.services.catflix;
    this.data = cf ? { token: cf.token, user: cf.user || {}, session: cf.session || {} } : null;
  },

  // ---- Profile list --------------------------------------------------------

  active() {
    return this.profiles.find((p) => p.id === this.activeId) || null;
  },
  get(id) {
    return this.profiles.find((p) => p.id === id) || null;
  },
  /** Scope id for the store cache: the active profile id, or "guest". */
  scopeId() {
    return this.active() ? this.activeId : GUEST_SCOPE;
  },
  /** Every profile that has at least one connected service. */
  connectedProfiles() {
    return this.profiles.filter((p) => p.services.catflix || p.services.meowtv);
  },
  get hasAny() {
    return this.profiles.some((p) => p.services.catflix || p.services.meowtv);
  },
  get loggedIn() {
    const p = this.active();
    return !!(p && (p.services.catflix || p.services.meowtv));
  },
  get catflixConnected() {
    return !!(this.active() && this.active().services.catflix);
  },
  get meowtvConnected() {
    return !!(this.active() && this.active().services.meowtv);
  },
  get catflix() {
    return (this.active() && this.active().services.catflix) || null;
  },
  get meowtv() {
    return (this.active() && this.active().services.meowtv) || null;
  },
  get username() {
    const p = this.active();
    if (!p) return "";
    const cf = p.services.catflix;
    const mw = p.services.meowtv;
    return (
      (cf && (cf.user.username || cf.user.nickname)) ||
      (mw && (mw.user.username || mw.user.displayName || mw.user.nickname)) ||
      ""
    );
  },
  get nickname() {
    const p = this.active();
    if (!p) return "Viewer";
    return p.name || (p.services.catflix && p.services.catflix.user.nickname) || this.username || "Viewer";
  },
  get profile() {
    const p = this.active();
    return p ? { colorA: p.colorA, colorB: p.colorB, icon: p.icon } : {};
  },
  get device() {
    const cf = this.catflix;
    return (cf && cf.session && cf.session.device) || "";
  },

  deviceName() {
    const d = loadJSON(DEVICE_KEY, "");
    return typeof d === "string" && d.trim() ? d.trim() : "Fire TV";
  },
  rememberDevice(name) {
    const v = String(name || "").trim();
    if (v) saveJSON(DEVICE_KEY, v);
  },

  onChange(fn) {
    if (typeof fn !== "function") return () => {};
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
  _emit(detail) {
    const evt = { type: "profiles", ...(detail || {}) };
    for (const fn of listeners) {
      try {
        fn(this, evt);
      } catch {}
    }
  },

  // ---- Profile management --------------------------------------------------

  /** Make a new empty profile. The caller then signs in a service for it. */
  addProfile(opts = {}) {
    const n = this.profiles.length;
    const p = cleanProfile(
      {
        id: newId(),
        name: String(opts.name || "").trim() || `Viewer ${n + 1}`,
        colorA: opts.colorA || PROFILE_COLORS[n % PROFILE_COLORS.length].id,
        colorB: opts.colorB || PROFILE_COLORS[(n + 2) % PROFILE_COLORS.length].id,
        icon: opts.icon || PROFILE_ICONS[n % PROFILE_ICONS.length].id,
        createdAt: Date.now(),
        lastActiveAt: Date.now(),
      },
      n
    );
    this.profiles.push(p);
    this.activeId = p.id;
    this._persist(false);
    this._syncDataRef();
    this._emit({ type: "profile-add", profileId: p.id });
    return p;
  },

  /** Pick the active profile. Returns true when the active profile changed. */
  selectProfile(id) {
    const p = this.get(id);
    if (!p) return false;
    const changed = this.activeId !== id;
    this.activeId = id;
    p.lastActiveAt = Date.now();
    this._persist(false);
    this._syncDataRef();
    this._emit({ type: "profile-select", profileId: id, changed });
    return changed;
  },

  updateProfile(id, patch = {}) {
    const p = this.get(id);
    if (!p) return null;
    if (patch.name !== undefined) {
      const name = String(patch.name || "").trim().slice(0, 24);
      if (name) p.name = name;
    }
    if (patch.colorA !== undefined) p.colorA = cleanColor(patch.colorA, p.colorA);
    if (patch.colorB !== undefined) p.colorB = cleanColor(patch.colorB, p.colorB);
    if (patch.icon !== undefined) p.icon = cleanIcon(patch.icon);
    this._persist(false);
    this._syncDataRef();
    this._emit({ type: "profile-update", profileId: id });
    return p;
  },

  removeProfile(id) {
    const i = this.profiles.findIndex((p) => p.id === id);
    if (i < 0) return false;
    this.profiles.splice(i, 1);
    try {
      localStorage.removeItem(`zstream.scope.v2.${id}.mylist`);
      localStorage.removeItem(`zstream.scope.v2.${id}.progress`);
      localStorage.removeItem(`zstream.scope.v2.${id}.history`);
    } catch {}
    if (this.activeId === id) {
      this.activeId = this.profiles[0] ? this.profiles[0].id : "";
    }
    this._persist(false);
    this._syncDataRef();
    this._emit({ type: "profile-remove", profileId: id });
    return true;
  },

  // ---- Service sign in / out ------------------------------------------------

  async signInCatflix({ profileId, mode = "login", username, password, device, colorA, colorB, icon } = {}) {
    let p = this.get(profileId || this.activeId);
    if (!p) p = this.addProfile({ colorA, colorB, icon });
    const dev = String(device || "").trim() || this.deviceName();
    if (!String(username || "").trim()) throw new AccountError("Type your username.", 0);
    if (!String(password || "")) throw new AccountError("Type your password.", 0);
    if (!dev) throw new AccountError("Type a device name, for example Fire TV.", 0);
    const u = String(username).trim();
    if (mode === "register") {
      if (!/^[A-Za-z0-9_.-]{3,32}$/.test(u)) {
        throw new AccountError("Username must be 3 to 32 characters. Use letters, numbers, dots, dashes or underscores.", 0);
      }
      if (String(password).length < 8) throw new AccountError("Password must be at least 8 characters.", 0);
    }
    const prof = { colorA: p.colorA, colorB: p.colorB, icon: p.icon };
    const res =
      mode === "register"
        ? await catflixAccount.register({ username: u, password, device: dev, profile: prof })
        : await catflixAccount.login({ username: u, password, device: dev });
    this.rememberDevice(dev);
    p.services.catflix = { token: res.token, user: res.user || { username: u }, session: res.session || {}, savedAt: Date.now() };
    if (!p.name || /^Viewer\s+\d+$/i.test(p.name)) {
      p.name = String((res.user && (res.user.nickname || res.user.username)) || u).slice(0, 24);
    }
    this._persist(false);
    this._syncDataRef();
    this._emit({ type: "service", service: "catflix", profileId: p.id, action: "in" });
    return p;
  },

  async signOutCatflix(profileId) {
    const p = this.get(profileId || this.activeId);
    const cf = p && p.services.catflix;
    if (!cf) return;
    await catflixAccount.logout(cf);
    p.services.catflix = null;
    this._persist(false);
    this._syncDataRef();
    this._emit({ type: "service", service: "catflix", profileId: p.id, action: "out" });
  },

  async signInMeowTV({ profileId, identifier, password } = {}) {
    let p = this.get(profileId || this.activeId);
    if (!p) p = this.addProfile({});
    const res = await meowtvAccount.login({ identifier, password });
    p.services.meowtv = { token: res.token, user: res.user || {}, savedAt: Date.now() };
    if (!p.name || /^Viewer\s+\d+$/i.test(p.name)) {
      p.name = String((res.user && (res.user.displayName || res.user.nickname || res.user.username)) || p.name).slice(0, 24);
    }
    this._persist(false);
    this._syncDataRef();
    this._emit({ type: "service", service: "meowtv", profileId: p.id, action: "in" });
    return p;
  },

  async signUpMeowTV({ profileId, email, username, displayName, password } = {}) {
    let p = this.get(profileId || this.activeId);
    if (!p) p = this.addProfile({});
    const res = await meowtvAccount.signup({ email, username, displayName, password });
    p.services.meowtv = { token: res.token, user: res.user || {}, savedAt: Date.now() };
    if (!p.name || /^Viewer\s+\d+$/i.test(p.name)) {
      p.name = String(displayName || (res.user && res.user.displayName) || username || p.name).slice(0, 24);
    }
    this._persist(false);
    this._syncDataRef();
    this._emit({ type: "service", service: "meowtv", profileId: p.id, action: "in" });
    return p;
  },

  async signOutMeowTV(profileId) {
    const p = this.get(profileId || this.activeId);
    const mw = p && p.services.meowtv;
    if (!mw) return;
    await meowtvAccount.logout(mw);
    p.services.meowtv = null;
    this._persist(false);
    this._syncDataRef();
    this._emit({ type: "service", service: "meowtv", profileId: p.id, action: "out" });
  },

  /**
   * Check saved sign-ins. Expired tokens (HTTP 401) are removed; a network
   * problem keeps the sign-in for an offline start.
   */
  async restore() {
    const p = this.active();
    if (!p) return { ok: false };
    const results = { ok: false, expired: false, offline: false };
    const tasks = [];
    if (p.services.catflix) {
      tasks.push(
        catflixAccount
          .restore(p.services.catflix)
          .then((acc) => {
            p.services.catflix = { ...p.services.catflix, ...acc, savedAt: Date.now() };
            results.ok = true;
          })
          .catch((e) => {
            if (e instanceof AccountError && e.status === 401) {
              p.services.catflix = null;
              results.expired = true;
            } else results.offline = true;
          })
      );
    }
    if (p.services.meowtv) {
      tasks.push(
        meowtvAccount
          .restore(p.services.meowtv)
          .then((acc) => {
            p.services.meowtv = { ...p.services.meowtv, ...acc, savedAt: Date.now() };
            results.ok = true;
          })
          .catch((e) => {
            if (e instanceof AccountError && e.status === 401) {
              p.services.meowtv = null;
              results.expired = true;
            } else results.offline = true;
          })
      );
    }
    await Promise.all(tasks);
    if (results.ok || results.expired) {
      this._persist(false);
      this._syncDataRef();
    }
    return results;
  },

  /** Sign out of every connected service on every profile. */
  async logoutAll() {
    for (const p of this.profiles) {
      if (p.services.catflix) await catflixAccount.logout(p.services.catflix);
      if (p.services.meowtv) await meowtvAccount.logout(p.services.meowtv);
      p.services.catflix = null;
      p.services.meowtv = null;
    }
    this._persist(false);
    this._syncDataRef();
    this._emit({ type: "service", service: "all", action: "out" });
  },
};

function dataMigrationDone(list, activeId) {
  saveJSON(PROFILES_KEY, { activeId, profiles: list });
  saveJSON(ACTIVE_KEY, activeId);
  try {
    localStorage.removeItem(LEGACY_ACCOUNT_KEY);
  } catch {}
}
