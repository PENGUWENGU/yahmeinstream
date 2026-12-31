// End-to-end checks for the YahStream Accounts API.
// Usage: node test.mjs [baseUrl]   (default http://127.0.0.1:8787)
const BASE = (process.argv[2] || "http://127.0.0.1:8787").replace(/\/+$/, "");
let failed = 0;
let passed = 0;

function check(name, cond, extra) {
  if (cond) {
    passed++;
    console.log("PASS", name);
  } else {
    failed++;
    console.log("FAIL", name, extra === undefined ? "" : JSON.stringify(extra));
  }
}

async function call(method, path, body, token) {
  const headers = { accept: "application/json" };
  if (body !== undefined) headers["content-type"] = "application/json";
  if (token) headers.authorization = `Bearer ${token}`;
  const res = await fetch(BASE + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  let data = null;
  try {
    data = await res.json();
  } catch {}
  return { status: res.status, data };
}

const tag = Math.random().toString(36).slice(2, 8);
const emailA = `test_${tag}@example.com`;
const userA = `t_${tag}_a`;
const passA = "secret-pass-1";
const emailB = `test_${tag}_b@example.com`;
const userB = `t_${tag}_b`;

const health = await call("GET", "/api/health");
check("health 200", health.status === 200 && health.data && health.data.ok === true, health);

check("signup bad email 400", (await call("POST", "/api/signup", { email: "nope", username: "abc", password: "123456" })).status === 400);
check("signup short password 400", (await call("POST", "/api/signup", { email: emailA, username: userA, password: "123" })).status === 400);
check("signup bad username 400", (await call("POST", "/api/signup", { email: emailA, username: "a b", password: "123456" })).status === 400);

const sA = await call("POST", "/api/signup", { email: emailA, username: userA, password: passA });
check("signup A 201", sA.status === 201 && sA.data.token && sA.data.user && sA.data.user.email === emailA && sA.data.user.username === userA, sA);
const tokenA = sA.data.token;
const idA = sA.data.user.id;

check("signup duplicate email 409", (await call("POST", "/api/signup", { email: emailA, username: userA + "x", password: passA })).status === 409);
check("signup duplicate username 409", (await call("POST", "/api/signup", { email: "x" + emailA, username: userA, password: passA })).status === 409);

check("login wrong password 401", (await call("POST", "/api/login", { login: emailA, password: "wrong-password" })).status === 401);
check("login unknown name 401", (await call("POST", "/api/login", { login: "nouser_" + tag, password: passA })).status === 401);

const lA = await call("POST", "/api/login", { login: userA, password: passA });
check("login by username 200", lA.status === 200 && lA.data.token && lA.data.user.id === idA && lA.data.data === null && lA.data.updatedAt === 0, lA);
const lA2 = await call("POST", "/api/login", { login: emailA, password: passA });
check("login by email 200", lA2.status === 200 && lA2.data.user.id === idA, lA2);

check("me without token 401", (await call("GET", "/api/me")).status === 401);
check("me with junk token 401", (await call("GET", "/api/me", undefined, "junk-token-12345678901234567890")).status === 401);

const me1 = await call("GET", "/api/me", undefined, tokenA);
check("me 200", me1.status === 200 && me1.data.user.id === idA && me1.data.data === null, me1);

const doc1 = { v: 1, settings: { theme: "rose", customThemes: [{ id: "c1", name: "Mine", bg: "#112233", surface: "#223344", surface2: "#334455", text: "#ffffff", accent: "#ff8800" }], settingsAt: 111 }, settingsAt: 111, library: { myList: [{ key: "tmdb:movie:1", title: "Dune", addedAt: 5 }], progress: { "tmdb:movie:1": { t: 120, updatedAt: 7 } }, history: {} } };
const p1 = await call("PUT", "/api/data", { data: doc1, baseUpdatedAt: 0 }, tokenA);
check("put first doc 200", p1.status === 200 && p1.data.ok === true && p1.data.updatedAt > 0, p1);
const t1 = p1.data.updatedAt;

const stale = await call("PUT", "/api/data", { data: { v: 1, x: 1 }, baseUpdatedAt: 0 }, tokenA);
check("put stale base 409 with server doc", stale.status === 409 && stale.data.error === "conflict" && stale.data.data && stale.data.data.settings.theme === "rose" && stale.data.updatedAt === t1, stale);

const doc2 = { ...doc1, settingsAt: 222, settings: { ...doc1.settings, theme: "carbon", settingsAt: 222 } };
const p2 = await call("PUT", "/api/data", { data: doc2, baseUpdatedAt: t1 }, tokenA);
check("put with right base 200", p2.status === 200 && p2.data.updatedAt > t1, p2);
const t2 = p2.data.updatedAt;

const g1 = await call("GET", "/api/data", undefined, tokenA);
check("get data returns latest", g1.status === 200 && g1.data.updatedAt === t2 && g1.data.data.settings.theme === "carbon" && g1.data.data.library.myList[0].title === "Dune", g1);

// Second account must not see the first account's data.
const sB = await call("POST", "/api/signup", { email: emailB, username: userB, password: "other-pass-2" });
check("signup B 201", sB.status === 201 && sB.data.token, sB);
const tokenB = sB.data.token;
check("B has no data", (await call("GET", "/api/data", undefined, tokenB)).data.data === null);
await call("PUT", "/api/data", { data: { v: 1, owner: "B" }, baseUpdatedAt: 0 }, tokenB);
const gB = await call("GET", "/api/data", undefined, tokenB);
check("B sees only B data", gB.data.data && gB.data.data.owner === "B" && !gB.data.data.library, gB);
const gA = await call("GET", "/api/data", undefined, tokenA);
check("A data untouched by B", gA.data.data && gA.data.data.settings.theme === "carbon" && gA.data.data.owner === undefined, gA);

// Logout kills the session.
const lo = await call("POST", "/api/logout", undefined, tokenA);
check("logout 200", lo.status === 200 && lo.data.ok === true, lo);
check("old token rejected after logout", (await call("GET", "/api/me", undefined, tokenA)).status === 401);

// Too-large document is refused.
const big = "x".repeat(2 * 1024 * 1024 + 10);
const bigRes = await call("PUT", "/api/data", { data: { v: 1, pad: big }, baseUpdatedAt: 0 }, tokenB);
check("too large doc 413", bigRes.status === 413, bigRes.status);

// Too many wrong passwords locks that login name for a while.
const userC = `t_${tag}_c`;
const emailC = `test_${tag}_c@example.com`;
await call("POST", "/api/signup", { email: emailC, username: userC, password: "correct-pass-3" });
let last = 0;
for (let i = 0; i < 9; i++) last = (await call("POST", "/api/login", { login: userC, password: "bad-pass" })).status;
check("wrong password lockout 429", last === 429, last);
const locked = await call("POST", "/api/login", { login: userC, password: "correct-pass-3" });
check("locked even with right password 429", locked.status === 429, locked);
const otherName = await call("POST", "/api/login", { login: emailC, password: "correct-pass-3" });
check("other login name still works 200", otherName.status === 200, otherName.status);

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
