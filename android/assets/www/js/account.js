// Catflix account support.
// Accounts live on Catflix's own account server (backend.catflix.mov, namespace
// "movie-web"). The sign-in stays on this device. Video sources are not linked
// to the account: ZStream still plays anime from Miruro first, and movies and
// TV shows from MeowTV and Catflix.
import { httpRequest } from "./api.js";
import { loadJSON, saveJSON } from "./core.js";

export const ACCOUNT_BACKEND = "https://backend.catflix.mov";

const ACCOUNT_KEY = "zstream.account.v1";
const DEVICE_KEY = "zstream.device.v1";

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

export class AccountError extends Error {
  constructor(message, status) {
    super(message);
    this.name = "AccountError";
    this.status = status || 0;
  }
}

function serverMessage(body) {
  try {
    const j = JSON.parse(body);
    return String((j && (j.message || j.error)) || "");
  } catch {
    return "";
  }
}

function friendlyError(status, body) {
  const raw = serverMessage(body);
  const low = raw.toLowerCase();
  if (status === 401) return "Wrong username or password.";
  if (status === 409 || /taken|already|exists/i.test(low)) return "That username is already taken. Pick another one.";
  if (status === 429) return "Too many attempts. Wait a minute and try again.";
  if (status >= 500) return "The account server had a problem. Try again in a moment.";
  if (status === 400 && raw && !/invalid request body/i.test(raw)) return raw;
  return raw && !/invalid request body/i.test(raw) ? raw : `The account server answered with error ${status}.`;
}

async function call(path, { method = "GET", body, token } = {}) {
  const headers = { Accept: "application/json" };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (token) headers.Authorization = `Bearer ${token}`;
  let res;
  try {
    res = await httpRequest({
      url: ACCOUNT_BACKEND + path,
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new AccountError("Could not reach the account server. Check your internet connection.", 0);
  }
  let data = null;
  try {
    data = JSON.parse(res.body || "null");
  } catch {}
  if (res.status < 200 || res.status >= 300) {
    throw new AccountError(friendlyError(res.status, res.body || ""), res.status);
  }
  return data;
}

const listeners = new Set();

export const account = {
  data: null,

  load() {
    const saved = loadJSON(ACCOUNT_KEY, null);
    this.data = saved && typeof saved === "object" && saved.token ? saved : null;
    return this.data;
  },

  get loggedIn() {
    return !!(this.data && this.data.token && this.data.user);
  },
  get username() {
    return (this.data && this.data.user && this.data.user.username) || "";
  },
  get nickname() {
    return (this.data && this.data.user && (this.data.user.nickname || this.data.user.username)) || "Viewer";
  },
  get profile() {
    return (this.data && this.data.user && this.data.user.profile) || {};
  },
  get device() {
    return (this.data && this.data.session && this.data.session.device) || "";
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
    listeners.add(fn);
  },
  _emit() {
    for (const fn of listeners) {
      try {
        fn(this);
      } catch {}
    }
  },
  _save(acc) {
    this.data = acc || null;
    if (acc) saveJSON(ACCOUNT_KEY, acc);
    else {
      try {
        localStorage.removeItem(ACCOUNT_KEY);
      } catch {}
    }
    this._emit();
  },

  async _finish(res) {
    if (!res || !res.token) throw new AccountError("The account server gave an unexpected answer. Try again.", 0);
    const acc = { token: res.token, user: res.user || {}, session: res.session || {}, savedAt: Date.now() };
    try {
      // The login answer has no username; /auth/status has it.
      const st = await call("/auth/status", { token: acc.token });
      if (st && typeof st === "object") {
        if (st.username) acc.user.username = st.username;
      }
    } catch (e) {
      if (e instanceof AccountError && e.status === 401) throw e;
    }
    this._save(acc);
    return acc;
  },

  async login({ username, password, device }) {
    const u = String(username || "").trim();
    const p = String(password || "");
    const dev = String(device || "").trim();
    if (!u) throw new AccountError("Type your username.", 0);
    if (!p) throw new AccountError("Type your password.", 0);
    if (!dev) throw new AccountError("Type a device name, for example Fire TV.", 0);
    const res = await call("/auth/password/login", { method: "POST", body: { username: u, password: p, device: dev } });
    this.rememberDevice(dev);
    return this._finish(res);
  },

  async register({ username, password, device, profile }) {
    const u = String(username || "").trim();
    const p = String(password || "");
    const dev = String(device || "").trim();
    if (!u) throw new AccountError("Pick a username.", 0);
    if (!/^[A-Za-z0-9_.-]{3,32}$/.test(u)) {
      throw new AccountError("Username must be 3 to 32 characters. Use letters, numbers, dots, dashes or underscores.", 0);
    }
    if (p.length < 8) throw new AccountError("Password must be at least 8 characters.", 0);
    if (!dev) throw new AccountError("Type a device name, for example Fire TV.", 0);
    const prof = {
      colorA: (profile && profile.colorA) || "#ff8a2a",
      colorB: (profile && profile.colorB) || "#0a54ff",
      icon: (profile && profile.icon) || "cat",
    };
    const res = await call("/auth/password/register", {
      method: "POST",
      body: { namespace: "movie-web", username: u, password: p, device: dev, profile: prof },
    });
    this.rememberDevice(dev);
    return this._finish(res);
  },

  /** Check a saved sign-in. Keeps it when the server cannot be reached. */
  async restore() {
    const d = this.data;
    if (!d || !d.token) return { ok: false };
    try {
      const st = await call("/auth/status", { token: d.token });
      if (st && typeof st === "object") {
        const acc = {
          ...d,
          user: { ...d.user, username: st.username || (d.user && d.user.username) || "" },
        };
        this._save(acc);
      }
      return { ok: true };
    } catch (e) {
      if (e instanceof AccountError && e.status === 401) {
        this._save(null);
        return { ok: false, expired: true };
      }
      return { ok: false, offline: true };
    }
  },

  async logout() {
    const d = this.data;
    if (d && d.token && d.session && d.session.id) {
      try {
        await call(`/sessions/${encodeURIComponent(d.session.id)}`, { method: "DELETE", token: d.token });
      } catch {}
    }
    this._save(null);
  },
};
