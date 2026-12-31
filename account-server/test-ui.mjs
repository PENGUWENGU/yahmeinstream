// Checks the Account page panel and its button handlers in Node (no browser).
// The account server is the live one; /api/http is emulated.
const BASE = "https://yahstream-accounts-qn9y7t.freebuff.site";
let failed = 0;
let passed = 0;
function check(name, cond, extra) {
  if (cond) {
    passed++;
    console.log("PASS", name);
  } else {
    failed++;
    console.log("FAIL", name, extra === undefined ? "" : JSON.stringify(extra).slice(0, 500));
  }
}

const mem = new Map();
globalThis.localStorage = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => mem.set(k, String(v)),
  removeItem: (k) => mem.delete(k),
  clear: () => mem.clear(),
};
const fields = {};
globalThis.document = {
  getElementById: () => null,
  querySelector: (sel) => (sel in fields ? { value: fields[sel] } : null),
  addEventListener() {},
  documentElement: { dataset: {}, style: { setProperty() {}, removeProperty() {} } },
};
const realFetch = globalThis.fetch.bind(globalThis);
globalThis.fetch = async (url, opts = {}) => {
  if (url !== "/api/http") return realFetch(url, opts);
  const req = JSON.parse(opts.body);
  const r = await realFetch(req.url, { method: req.method || "GET", headers: req.headers || {}, body: req.body });
  const text = await r.text();
  return { ok: true, status: 200, json: async () => ({ status: r.status, headers: {}, body: text, finalUrl: req.url }) };
};

const { store } = await import("../android/assets/www/js/core.js");
const { account } = await import("../android/assets/www/js/account.js");
const pages = await import("../android/assets/www/js/pages.js");
const { ysAccount } = await import("../android/assets/www/js/ys_account.js");

account.load();
store.switchScope(account.scopeId());
ysAccount.init({});
const pid = account.scopeId();

let renders = 0;
const app = {
  state: { accountUi: null },
  render() {
    renders++;
  },
};
const u = () => app.state.accountUi;

// ---- signed-out panel -------------------------------------------------------
let html = pages.renderAccount(app);
check("panel renders while signed out", /YahStream Account/.test(html) && /Not signed in/.test(html) && /Sign in to YahStream/.test(html) && /Create account/.test(html), html.slice(0, 200));
check("panel comes before the profiles panel", html.indexOf("YahStream Account") < html.indexOf("Who’s watching"));
check("no sign-out button while signed out", !/data-act="ys-signout"/.test(html));

// ---- validation in create mode ---------------------------------------------
await pages.handleAccountAction("ys-mode", { dataset: { mode: "register" } }, app);
check("create mode selected", u().ysMode === "register" && u().ysDraft === null);
await pages.handleAccountAction("ys-submit", {}, app);
check("empty email is caught", /Type your email address/.test(u().ysError), u().ysError);
check("create form shows email, username and password fields", /id="ys-email"/.test(pages.renderAccount(app)) && /id="ys-user"/.test(pages.renderAccount(app)) && /id="ys-pass2"/.test(pages.renderAccount(app)));
Object.assign(fields, { "#ys-email": "not-an-email", "#ys-user": "ab", "#ys-pass": "123", "#ys-pass2": "123" });
await pages.handleAccountAction("ys-submit", {}, app);
check("bad email is caught", /valid email/.test(u().ysError), u().ysError);
Object.assign(fields, { "#ys-email": `ui_${Math.random().toString(36).slice(2, 8)}@example.com` });
await pages.handleAccountAction("ys-submit", {}, app);
check("short username is caught", /3 to 20/.test(u().ysError), u().ysError);
Object.assign(fields, { "#ys-user": `u_${Math.random().toString(36).slice(2, 8)}` });
await pages.handleAccountAction("ys-submit", {}, app);
check("short password is caught", /at least 6/.test(u().ysError), u().ysError);
Object.assign(fields, { "#ys-pass": "ui-pass-1", "#ys-pass2": "ui-pass-2" });
await pages.handleAccountAction("ys-submit", {}, app);
check("password mismatch is caught", /do not match/.test(u().ysError), u().ysError);
check("draft keeps typed values after an error", u().ysDraft && u().ysDraft.email === fields["#ys-email"] && u().ysDraft.user === fields["#ys-user"], u().ysDraft);

// ---- create account for real ------------------------------------------------
Object.assign(fields, { "#ys-pass2": "ui-pass-1" });
const email = fields["#ys-email"];
const username = fields["#ys-user"];
const rendersBefore = renders;
await pages.handleAccountAction("ys-submit", {}, app);
check("account created from the panel", ysAccount.signedIn && ysAccount.user.username === username, { err: u().ysError, user: ysAccount.user });
check("panel re-rendered", renders > rendersBefore);
html = pages.renderAccount(app);
check("signed-in panel shows user and buttons", html.includes(username) && html.includes(email) && /data-act="ys-signout"/.test(html) && /data-act="ys-sync"/.test(html) && /Signed in/.test(html), html.slice(html.indexOf("YahStream Account"), html.indexOf("YahStream Account") + 300));

// ---- local changes + Sync now button ---------------------------------------
store.toggleMyList({ key: "tmdb:movie:77", title: "Test Movie", type: "movie" });
store.settings.theme = "ocean";
store.saveSettings();
const before = renders;
await pages.handleAccountAction("ys-sync", {}, app);
check("sync button finishes", u().busy === false && u().busySvc === "");
check("sync button re-rendered the page", renders > before);
const token = ((JSON.parse(mem.get("zstream.ysaccount.v1")).profiles || {})[pid] || {}).token;
const raw = await realFetch(BASE + "/api/data", { headers: { authorization: `Bearer ${token}` } });
const gd = await raw.json();
const doc = gd.data;
check("button sync saved bookmark and theme", !!(doc && doc.library.myList.some((x) => x.key === "tmdb:movie:77") && doc.settings.theme === "ocean"), doc && doc.settings && doc.settings.theme);
check("panel shows last sync", /Last synced/.test(pages.renderAccount(app)));

// ---- sign out, wrong password, sign in again --------------------------------
await pages.handleAccountAction("ys-signout", {}, app);
check("sign out button works", !ysAccount.signedIn && !/data-act="ys-signout"/.test(pages.renderAccount(app)));
await pages.handleAccountAction("ys-mode", { dataset: { mode: "login" } }, app);
check("login mode selected", u().ysMode === "login" && u().ysError === "");
Object.assign(fields, { "#ys-login": username, "#ys-pass": "wrong-password" });
await pages.handleAccountAction("ys-submit", {}, app);
check("wrong password error is shown", /Wrong email, username or password/.test(u().ysError) && !ysAccount.signedIn, u().ysError);
check("error is in the page", /Wrong email, username or password/.test(pages.renderAccount(app)));
Object.assign(fields, { "#ys-pass": "ui-pass-1" });
await pages.handleAccountAction("ys-submit", {}, app);
check("sign in again works", ysAccount.signedIn && u().ysError === "");
html = pages.renderAccount(app);
check("everything came back after sign in", store.myList.some((x) => x.key === "tmdb:movie:77") && store.settings.theme === "ocean", { list: store.myList.map((x) => x.key), theme: store.settings.theme });
await pages.handleAccountAction("ys-signout", {}, app);
check("final sign out", !ysAccount.signedIn);

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
