// YahStream account: an app-only account that keeps bookmarks, Continue Watching,
// watch history, themes and settings in the cloud for each profile.
// Server: account-server/worker.js (Freebuff Sites + D1).
import { store, loadJSON, saveJSON } from "./core.js";
import { account } from "./account.js";
import { httpRequest } from "./api.js";

export const YS_ACCOUNT_URL = "https://yahstream-accounts-qn9y7t.freebuff.site";
const KEY = "zstream.ysaccount.v1";
const DOC_VERSION = 1;
const HISTORY_CAP = 300;
const PUSH_DELAY = 7000; // wait this long after a change before saving to the account
const PULL_EVERY = 60000; // check the account for changes from other devices this often

// ---- small helpers ---------------------------------------------------------
function isObj(v) {
  return !!v && typeof v === "object" && !Array.isArray(v);
}
function tx(v) {
  return Number(v && v.updatedAt) || 0;
}
function cleanUser(u) {
  return {
    id: String((u && u.id) || ""),
    email: String((u && u.email) || ""),
    username: String((u && u.username) || ""),
  };
}

/** Keep only well-formed library data. */
export function cleanLibrary(lib) {
  const l = isObj(lib) ? lib : {};
  return {
    myList: Array.isArray(l.myList) ? l.myList.filter((x) => isObj(x) && typeof x.key === "string" && x.key) : [],
    progress: isObj(l.progress) ? l.progress : {},
    history: isObj(l.history) ? l.history : {},
  };
}

function mergeMap(local, remote) {
  const out = {};
  for (const [k, v] of Object.entries(remote)) if (isObj(v)) out[k] = v;
  for (const [k, v] of Object.entries(local)) {
    if (!isObj(v)) continue;
    const prev = out[k];
    if (!prev || tx(v) >= tx(prev)) out[k] = v;
  }
  return out;
}

function capHistory(map) {
  const entries = Object.entries(map).sort((a, b) => tx(b[1]) - tx(a[1]));
  const out = {};
  for (const [k, v] of entries.slice(0, HISTORY_CAP)) out[k] = v;
  return out;
}

/** Merge bookmarks, Continue Watching and history of two devices. */
export function mergeLibrary(localLib, remoteLib) {
  const a = cleanLibrary(localLib);
  const b = cleanLibrary(remoteLib);
  const list = new Map();
  for (const it of b.myList) list.set(it.key, it);
  for (const it of a.myList) {
    const prev = list.get(it.key);
    if (!prev) {
      list.set(it.key, it);
      continue;
    }
    const ta = Number(it.updatedAt || it.addedAt) || 0;
    const tb = Number(prev.updatedAt || prev.addedAt) || 0;
    if (ta >= tb) list.set(it.key, it);
  }
  const myList = Array.from(list.values()).sort((x, y) => (Number(y.addedAt) || 0) - (Number(x.addedAt) || 0) || String(x.key).localeCompare(String(y.key)));
  return {
    myList,
    progress: mergeMap(a.progress, b.progress),
    history: capHistory(mergeMap(a.history, b.history)),
  };
}

/** Merge the local and the account copy of the data. */
export function mergeDocs(localDoc, remoteDoc) {
  const local = isObj(localDoc) ? localDoc : {};
  const localAt = Number(local.settingsAt) || 0;
  const localLib = cleanLibrary(local.library);
  const localSettings = isObj(local.settings) ? local.settings : null;
  if (!isObj(remoteDoc)) {
    return { v: DOC_VERSION, settings: localSettings, settingsAt: localAt, library: localLib };
  }
  const remoteAt = Number(remoteDoc.settingsAt) || 0;
  const remoteSettings = isObj(remoteDoc.settings) ? remoteDoc.settings : null;
  // Themes and settings follow the side that changed them last.
  const useLocal = !!localSettings && (!remoteSettings || localAt >= remoteAt);
  return {
    v: DOC_VERSION,
    settings: useLocal ? localSettings : remoteSettings,
    settingsAt: useLocal ? localAt : remoteAt,
    library: mergeLibrary(localLib, remoteDoc.library),
  };
}

// Stable text for a value (object keys sorted), so equal data compares equal.
function stable(v) {
  if (Array.isArray(v)) return "[" + v.map(stable).join(",") + "]";
  if (isObj(v)) return "{" + Object.keys(v).sort().map((k) => JSON.stringify(k) + ":" + stable(v[k])).join(",") + "}";
  return JSON.stringify(v === undefined ? null : v);
}
function sameDoc(a, b) {
  return stable(a) === stable(b);
}

// ---- saved login state per profile ----------------------------------------
function loadState() {
  const raw = loadJSON(KEY, null);
  const st = { profiles: {}, libChangedAt: {}, settingsAt: 0 };
  if (isObj(raw)) {
    if (isObj(raw.profiles)) {
      for (const [pid, s] of Object.entries(raw.profiles)) {
        if (isObj(s) && typeof s.token === "string" && s.token) {
          st.profiles[pid] = {
            token: s.token,
            user: cleanUser(s.user),
            baseUpdatedAt: Number(s.baseUpdatedAt) || 0,
            lastSyncAt: Number(s.lastSyncAt) || 0,
          };
        }
      }
    }
    if (isObj(raw.libChangedAt)) {
      for (const [k, v] of Object.entries(raw.libChangedAt)) if (Number(v) > 0) st.libChangedAt[k] = Number(v);
    }
    st.settingsAt = Number(raw.settingsAt) || 0;
  }
  return st;
}

let state = loadState();
let status = { state: "idle", error: "", expired: false, lastSync: 0 };
let hooks = {};
let inited = false;
let pushTimer = 0;
let pullTimer = 0;
let current = null;
let again = false;

function persist() {
  saveJSON(KEY, state);
}
function curPid() {
  return account.scopeId();
}
function session() {
  return state.profiles[curPid()] || null;
}
function notifyStatus() {
  if (typeof hooks.onStatus === "function") {
    try {
      hooks.onStatus(status);
    } catch {}
  }
}
function setStatus(name, error = "", expired = false) {
  status = { state: name, error, expired, lastSync: status.lastSync };
  notifyStatus();
}
function ensureLibClock(pid) {
  if (!state.libChangedAt[pid]) {
    state.libChangedAt[pid] = Date.now();
    persist();
  }
}
function clearPush() {
  if (pushTimer) {
    clearTimeout(pushTimer);
    pushTimer = 0;
  }
}
function schedulePush() {
  if (!session()) return;
  clearPush();
  pushTimer = setTimeout(() => {
    pushTimer = 0;
    if (session()) syncNow({ silent: true });
  }, PUSH_DELAY);
  if (pushTimer && typeof pushTimer.unref === "function") pushTimer.unref();
}

// ---- talk to the account server -------------------------------------------
async function api(path, { method = "GET", body, token } = {}) {
  const headers = { Accept: "application/json" };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (token) headers.Authorization = `Bearer ${token}`;
  let res;
  try {
    res = await httpRequest({ url: YS_ACCOUNT_URL + path, method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  } catch {
    const err = new Error("Could not reach the YahStream account server. Check your internet connection and try again.");
    err.network = true;
    throw err;
  }
  let data = null;
  try {
    data = res && res.body ? JSON.parse(res.body) : null;
  } catch {
    data = null;
  }
  if (!res || res.status < 200 || res.status >= 300) {
    const code = res ? res.status : 0;
    const err = new Error((data && (data.message || data.error)) || `The account server answered with error ${code}.`);
    err.status = code;
    err.code = (data && data.error) || "";
    err.payload = data;
    throw err;
  }
  return data || {};
}

async function putDoc(token, doc, baseUpdatedAt) {
  try {
    const res = await api("/api/data", { method: "PUT", token, body: { data: doc, baseUpdatedAt } });
    return { conflict: false, updatedAt: Number(res.updatedAt) || 0 };
  } catch (e) {
    if (e && e.status === 409) {
      return { conflict: true, updatedAt: Number(e.payload && e.payload.updatedAt) || 0, data: e.payload && e.payload.data };
    }
    throw e;
  }
}

// ---- build, apply, merge documents ----------------------------------------
function buildLocalDoc() {
  return {
    v: DOC_VERSION,
    settings: store.cloudSettings(),
    settingsAt: state.settingsAt,
    library: cleanLibrary({ myList: store.myList, progress: store.progress, history: store.history }),
  };
}

function applyDoc(pid, doc) {
  if (pid !== curPid()) return;
  const lib = cleanLibrary(doc && doc.library);
  store.replaceData({ myList: lib.myList, progress: lib.progress, history: lib.history });
  if (isObj(doc.settings)) {
    // Keep the local clock from jumping ahead when another device's clock is fast.
    state.settingsAt = Math.min(Number(doc.settingsAt) || 0, Date.now());
    store.adoptSettings(doc.settings);
  }
  if (typeof hooks.onApply === "function") {
    try {
      hooks.onApply();
    } catch {}
  }
}

/** Save local changes first. If another device saved before us, merge and save again. */
async function pushWithMerge(pid, sess, baseOverride) {
  // Never build a document from another profile's data after a profile switch.
  if (pid !== curPid()) return { ok: true, skipped: true };
  let base = baseOverride != null ? Number(baseOverride) || 0 : sess.baseUpdatedAt || 0;
  let doc = buildLocalDoc();
  for (let attempt = 0; attempt < 3; attempt++) {
    const put = await putDoc(sess.token, doc, base);
    if (!put.conflict) {
      sess.baseUpdatedAt = put.updatedAt || base;
      sess.lastSyncAt = Date.now();
      state.libChangedAt[pid] = 0;
      persist();
      return { ok: true };
    }
    // Another device saved first: merge both sides, keep the merged data here and send it again.
    base = put.updatedAt || 0;
    const remoteDoc = isObj(put.data) && put.data.v === DOC_VERSION ? put.data : null;
    doc = remoteDoc ? mergeDocs(doc, remoteDoc) : doc;
    applyDoc(pid, doc);
    state.libChangedAt[pid] = 0;
    if (remoteDoc && sameDoc(doc, remoteDoc)) {
      // The account already has everything we wanted to save.
      sess.baseUpdatedAt = base;
      sess.lastSyncAt = Date.now();
      persist();
      return { ok: true };
    }
    persist();
  }
  return { ok: false, error: "Another device keeps changing your account. Try Sync now again." };
}

async function syncOnce() {
  const pid = curPid();
  const sess = session();
  if (!sess) return { ok: true, skipped: true };
  setStatus("syncing");
  try {
    const last = sess.lastSyncAt || 0;
    const dirty = (state.libChangedAt[pid] || 0) > last || state.settingsAt > last;
    let res;
    if (dirty) {
      res = await pushWithMerge(pid, sess);
    } else {
      const remote = await api("/api/data", { token: sess.token });
      if (pid !== curPid()) return { ok: true, skipped: true };
      const remoteAt = Number(remote.updatedAt) || 0;
      const remoteDoc = isObj(remote.data) && remote.data.v === DOC_VERSION ? remote.data : null;
      if (!remoteDoc) {
        const local = buildLocalDoc();
        if (local.library.myList.length || Object.keys(local.library.progress).length || Object.keys(local.library.history).length || state.settingsAt > 0) {
          res = await pushWithMerge(pid, sess, remoteAt);
        } else {
          sess.baseUpdatedAt = remoteAt;
          sess.lastSyncAt = Date.now();
          persist();
          res = { ok: true };
        }
      } else if (remoteAt !== (sess.baseUpdatedAt || 0)) {
        const merged = mergeDocs(buildLocalDoc(), remoteDoc);
        applyDoc(pid, merged);
        state.libChangedAt[pid] = 0;
        sess.baseUpdatedAt = remoteAt;
        persist();
        if (!sameDoc(merged, remoteDoc)) {
          // The account was missing some of this profile's data; send the union up.
          const put = await putDoc(sess.token, merged, remoteAt);
          if (put.conflict) again = true;
          else sess.baseUpdatedAt = put.updatedAt || remoteAt;
        }
        sess.lastSyncAt = Date.now();
        persist();
        res = { ok: true };
      } else {
        sess.lastSyncAt = Date.now();
        persist();
        res = { ok: true };
      }
    }
    if (!res.ok) {
      setStatus("error", res.error || "Sync failed.");
      return { ok: false, error: status.error };
    }
    status = { state: "ok", error: "", expired: false, lastSync: Date.now() };
    notifyStatus();
    return { ok: true };
  } catch (e) {
    if (e && e.status === 401) {
      // The session is no longer valid (signed out on the server, or expired).
      delete state.profiles[pid];
      persist();
      clearPush();
      setStatus("error", "Your account session ended. Sign in again.", true);
    } else {
      setStatus("error", (e && e.message) || "Sync failed.");
    }
    return { ok: false, error: status.error, expired: status.expired };
  }
}

/** Sync now. Overlapping calls share one run and repeat it once when new changes came in. */
function syncNow(opts = {}) {
  if (!session()) return Promise.resolve({ ok: false, error: "Not signed in.", skipped: true });
  if (current) {
    again = true;
    return current;
  }
  clearPush();
  const p = (async () => {
    let res = { ok: false };
    for (let i = 0; i < 3; i++) {
      again = false;
      res = await syncOnce();
      if (!again || !res.ok) break;
    }
    return res;
  })();
  current = p;
  p.then(() => {
    if (current === p) current = null;
  });
  return p;
}

function start(res) {
  const pid = curPid();
  state.profiles[pid] = { token: res.token, user: cleanUser(res.user), baseUpdatedAt: 0, lastSyncAt: 0 };
  ensureLibClock(pid);
  persist();
  status = { state: "idle", error: "", expired: false, lastSync: 0 };
  notifyStatus();
  return res;
}

async function signup({ email, username, password }) {
  const res = await api("/api/signup", { method: "POST", body: { email, username, password } });
  if (!res.token || !isObj(res.user)) throw new Error("The account server gave an unexpected answer. Try again.");
  return start(res);
}

async function login({ login: name, password }) {
  const res = await api("/api/login", { method: "POST", body: { login: name, password } });
  if (!res.token || !isObj(res.user)) throw new Error("The account server gave an unexpected answer. Try again.");
  return start(res);
}

async function logout() {
  const pid = curPid();
  const s = state.profiles[pid];
  if (s) {
    try {
      await api("/api/logout", { method: "POST", token: s.token });
    } catch {}
    delete state.profiles[pid];
  }
  state.libChangedAt[pid] = Date.now();
  persist();
  clearPush();
  status = { state: "idle", error: "", expired: false, lastSync: 0 };
  notifyStatus();
}

/** Drop the saved YahStream sign-in of a deleted profile and end its server session. */
function forgetProfile(pid) {
  const id = String(pid || "");
  if (!id) return;
  const s = state.profiles[id];
  if (s) {
    try {
      api("/api/logout", { method: "POST", token: s.token }).catch(() => {});
    } catch {}
    delete state.profiles[id];
  }
  delete state.libChangedAt[id];
  persist();
  if (id === curPid()) {
    clearPush();
    status = { state: "idle", error: "", expired: false, lastSync: 0 };
    notifyStatus();
  }
}

function init(opts = {}) {
  hooks = { ...hooks, ...(opts || {}) };
  if (inited) return;
  inited = true;
  ensureLibClock(curPid());
  store.onSettings((evt) => {
    if (evt && evt.remote) return;
    state.settingsAt = Date.now();
    persist();
    schedulePush();
  });
  store.on((evt) => {
    if (!evt) return;
    if (evt.type === "scope") {
      clearPush();
      ensureLibClock(curPid());
      const s = session();
      if (s) {
        setTimeout(() => {
          const now = session();
          if (now && now.token === s.token) syncNow({ silent: true });
        }, 600);
      }
      return;
    }
    if (evt.type === "replaced") return;
    ensureLibClock(curPid());
    persist();
    schedulePush();
  });
  if (typeof document !== "undefined" && document.addEventListener) {
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState !== "visible") return;
      const s = session();
      if (!s || status.expired) return;
      if (Date.now() - (s.lastSyncAt || 0) < 20000) return;
      syncNow({ silent: true });
    });
  }
  pullTimer = setInterval(() => {
    const s = session();
    if (!s || status.expired) return;
    if (typeof document !== "undefined" && document.visibilityState && document.visibilityState !== "visible") return;
    if (Date.now() - (s.lastSyncAt || 0) < PULL_EVERY - 5000) return;
    syncNow({ silent: true });
  }, PULL_EVERY);
  if (pullTimer && typeof pullTimer.unref === "function") pullTimer.unref();
  if (session()) {
    setTimeout(() => {
      if (session()) syncNow({ silent: true });
    }, 700);
  }
}

export const ysAccount = {
  get status() {
    return status;
  },
  get signedIn() {
    return !!session();
  },
  get user() {
    const s = session();
    return s ? s.user : null;
  },
  get url() {
    return YS_ACCOUNT_URL;
  },
  get pullEvery() {
    return PULL_EVERY;
  },
  init,
  signup,
  login,
  logout,
  forgetProfile,
  syncNow,
};
