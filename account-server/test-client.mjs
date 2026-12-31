// Checks the app-side YahStream account client (android/assets/www/js/ys_account.js)
// against the live account server, using a Node copy of the app's /api/http proxy.
// Usage: node test-client.mjs [baseUrl]
const BASE = (process.argv[2] || "https://yahstream-accounts-qn9y7t.freebuff.site").replace(/\/+$/, "");

let failed = 0;
let passed = 0;
function check(name, cond, extra) {
  if (cond) {
    passed++;
    console.log("PASS", name);
  } else {
    failed++;
    console.log("FAIL", name, extra === undefined ? "" : JSON.stringify(extra).slice(0, 600));
  }
}

// ---- browser shims ----------------------------------------------------------
const mem = new Map();
globalThis.localStorage = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => mem.set(k, String(v)),
  removeItem: (k) => mem.delete(k),
  clear: () => mem.clear(),
  key: (i) => Array.from(mem.keys())[i] ?? null,
  get length() {
    return mem.size;
  },
};
globalThis.document = {
  documentElement: { dataset: {}, style: { setProperty() {}, removeProperty() {} } },
  querySelector() {
    return null;
  },
  addEventListener() {},
};

const realFetch = globalThis.fetch.bind(globalThis);
globalThis.fetch = async (url, opts = {}) => {
  if (url !== "/api/http") return realFetch(url, opts);
  const req = JSON.parse(opts.body);
  const target = String(req.url).startsWith("https://yahstream-accounts-qn9y7t.freebuff.site")
    ? BASE + String(req.url).slice("https://yahstream-accounts-qn9y7t.freebuff.site".length)
    : req.url;
  const r = await realFetch(target, { method: req.method || "GET", headers: req.headers || {}, body: req.body });
  const text = await r.text();
  const headers = {};
  r.headers.forEach((v, k) => {
    headers[k] = v;
  });
  return { ok: true, status: 200, json: async () => ({ status: r.status, headers, body: text, finalUrl: target }) };
};

// Raw server call (pretends to be another device).
async function raw(method, path, body, token) {
  const headers = { accept: "application/json" };
  if (body !== undefined) headers["content-type"] = "application/json";
  if (token) headers.authorization = `Bearer ${token}`;
  const r = await realFetch(BASE + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  let data = null;
  try {
    data = await r.json();
  } catch {}
  return { status: r.status, data };
}

// ---- load the web app modules ----------------------------------------------
const { store } = await import("../android/assets/www/js/core.js");
const { account } = await import("../android/assets/www/js/account.js");
const ys1 = await import("../android/assets/www/js/ys_account.js");
const ysAccount = ys1.ysAccount;

const tag = Math.random().toString(36).slice(2, 8);
const email = `client_${tag}@example.com`;
const username = `c_${tag}`;
const password = "client-pass-1";

account.load();
store.switchScope(account.scopeId());
ysAccount.init({});
const pid = account.scopeId();

function savedState() {
  return JSON.parse(mem.get("zstream.ysaccount.v1") || "{}");
}
function tokenOf() {
  return ((savedState().profiles || {})[pid] || {}).token || "";
}

// ---- 1. sign up and save local data ----------------------------------------
const su = await ysAccount.signup({ email, username, password });
check("signup works", ysAccount.signedIn && ysAccount.user.username === username && !!su.token, ysAccount.user);

store.toggleMyList({ key: "tmdb:movie:1", title: "Dune", type: "movie" });
store.setProgress("tmdb:movie:1", { t: 120, d: 7200, title: "Dune" });
store.recordHistory({ hkey: "tmdb:movie:1", key: "tmdb:movie:1", title: "Dune", t: 120, d: 7200 });
store.settings.theme = "custom:ct1";
store.settings.customThemes = [{ id: "ct1", name: "Mine", bg: "#101820", surface: "#1b2a38", surface2: "#24384a", text: "#eef4ff", accent: "#ffaa33" }];
store.settings.elevenLabsKey = "sk-local-secret";
store.saveSettings();

let r = await ysAccount.syncNow();
check("first sync ok", r.ok && ysAccount.status.state === "ok", r);
let tokA = tokenOf();
check("session saved", !!tokA);
let g = await raw("GET", "/api/data", undefined, tokA);
let T1 = g.data && g.data.updatedAt;
let docA = g.data && g.data.data;
check("server has bookmarks", docA && docA.library.myList.length === 1 && docA.library.myList[0].key === "tmdb:movie:1", docA && docA.library);
check("server has progress and history", docA && docA.library.progress["tmdb:movie:1"].t === 120 && docA.library.history["tmdb:movie:1"].t === 120, docA && docA.library);
check("server has theme and custom theme", docA && docA.settings.theme === "custom:ct1" && docA.settings.customThemes.length === 1 && docA.settings.customThemes[0].id === "ct1", docA && docA.settings && docA.settings.theme);
check("server has no local API key", docA && !docA.settings.elevenLabsKey, docA && docA.settings && docA.settings.elevenLabsKey);

// ---- 2. another device saves first (creates a conflict) ---------------------
const docB = JSON.parse(JSON.stringify(docA));
docB.library.myList.unshift({ key: "tmdb:movie:2", title: "Arrival", type: "movie", addedAt: Date.now() + 1000 });
docB.library.history["tmdb:movie:2"] = { hkey: "tmdb:movie:2", key: "tmdb:movie:2", title: "Arrival", t: 500, d: 8000, updatedAt: Date.now() + 1000 };
docB.settings.theme = "emerald";
docB.settingsAt = Date.now() + 60000;
const pB = await raw("PUT", "/api/data", { data: docB, baseUpdatedAt: T1 }, tokA);
const T2 = pB.data && pB.data.updatedAt;
check("other device saved", pB.status === 200 && T2 > T1, pB);

// ---- 3. local change + sync must merge, not overwrite ------------------------
await new Promise((res) => setTimeout(res, 5));
store.toggleMyList({ key: "tmdb:movie:3", title: "Heat", type: "movie" });
r = await ysAccount.syncNow();
check("conflict sync ok", r.ok, r);
const localKeys = store.myList.map((x) => x.key);
check("local has all bookmarks after merge", ["tmdb:movie:1", "tmdb:movie:2", "tmdb:movie:3"].every((k) => localKeys.includes(k)) && localKeys.length === 3, localKeys);
check("local has other device history", !!store.history["tmdb:movie:2"], Object.keys(store.history));
check("local took newer theme from other device", store.settings.theme === "emerald", store.settings.theme);
check("local custom theme kept", store.settings.customThemes.length === 1 && store.settings.customThemes[0].id === "ct1", store.settings.customThemes);
check("local API key kept", store.settings.elevenLabsKey === "sk-local-secret", store.settings.elevenLabsKey);
g = await raw("GET", "/api/data", undefined, tokA);
const T3 = g.data && g.data.updatedAt;
const doc3 = g.data && g.data.data;
const srvKeys = doc3 ? doc3.library.myList.map((x) => x.key) : [];
check("server has merged bookmarks", ["tmdb:movie:1", "tmdb:movie:2", "tmdb:movie:3"].every((k) => srvKeys.includes(k)) && srvKeys.length === 3, srvKeys);
check("server has merged history and theme", doc3 && !!doc3.library.history["tmdb:movie:2"] && doc3.settings.theme === "emerald", doc3 && doc3.settings.theme);
check("server version went up", T3 > T2, { T2, T3 });

// ---- 4. sign out on device A -------------------------------------------------
await ysAccount.logout();
check("signed out", !ysAccount.signedIn && ysAccount.user === null);
check("old session rejected after sign out", (await raw("GET", "/api/data", undefined, tokA)).status === 401);

// ---- 5. fresh device signs in and gets everything ---------------------------
store.replaceData({ myList: [], progress: {}, history: {} });
store.adoptSettings({ ...store.settings, theme: "midnight", customThemes: [], elevenLabsKey: "" });
mem.clear();
const ys2 = (await import("../android/assets/www/js/ys_account.js?device=b")).ysAccount;
ys2.init({});
let bad = null;
try {
  await ys2.login({ login: username, password: "the-wrong-password" });
} catch (e) {
  bad = e;
}
check("wrong password gives a clear error", bad && /Wrong email, username or password/.test(bad.message), bad && bad.message);
check("failed login leaves no session", !ys2.signedIn);
await ys2.login({ login: username, password });
check("login works", ys2.signedIn && ys2.user.email === email, ys2.user);
r = await ys2.syncNow();
check("login sync ok", r.ok, r);
const keys2 = store.myList.map((x) => x.key);
check("new device restored bookmarks", ["tmdb:movie:1", "tmdb:movie:2", "tmdb:movie:3"].every((k) => keys2.includes(k)) && keys2.length === 3, keys2);
check("new device restored progress", store.progress["tmdb:movie:1"] && store.progress["tmdb:movie:1"].t === 120, store.progress);
check("new device restored history", !!store.history["tmdb:movie:1"] && !!store.history["tmdb:movie:2"], Object.keys(store.history));
check("new device restored theme", store.settings.theme === "emerald" && store.settings.customThemes.length === 1 && store.settings.customThemes[0].id === "ct1", store.settings.theme);
g = await raw("GET", "/api/data", undefined, tokenOf());
const T4 = g.data.updatedAt;
check("account version unchanged after restore", T4 === T3, { T3, T4 });

// ---- 6. pull-only sync picks up changes from a third device ------------------
const doc4 = JSON.parse(JSON.stringify(g.data.data));
doc4.library.myList.unshift({ key: "tmdb:movie:4", title: "Fargo", type: "movie", addedAt: Date.now() + 2000 });
doc4.library.history["tmdb:movie:4"] = { hkey: "tmdb:movie:4", key: "tmdb:movie:4", title: "Fargo", t: 60, d: 7000, updatedAt: Date.now() + 2000 };
const pC = await raw("PUT", "/api/data", { data: doc4, baseUpdatedAt: T4 }, tokenOf());
const T5 = pC.data && pC.data.updatedAt;
check("third device saved", pC.status === 200 && T5 > T4, pC);
r = await ys2.syncNow();
check("pull sync ok", r.ok, r);
check("pulled new bookmark from third device", store.myList.some((x) => x.key === "tmdb:movie:4"), store.myList.map((x) => x.key));
check("pulled new history from third device", !!store.history["tmdb:movie:4"], Object.keys(store.history));
g = await raw("GET", "/api/data", undefined, tokenOf());
check("pull did not write again", g.data.updatedAt === T5, { T5, now: g.data.updatedAt });

// ---- 7. signup errors and final sign out ------------------------------------
let dup = null;
try {
  await ys2.signup({ email, username: username + "x", password });
} catch (e) {
  dup = e;
}
check("duplicate signup gives a clear error", dup && /already used/.test(dup.message), dup && dup.message);
await ys2.logout();
check("final sign out", !ys2.signedIn);
check("final session rejected", (await raw("GET", "/api/me", undefined, tokenOf())).status === 401);

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
