// YahStream Accounts: a small account and sync API for the YahStream app.
// Runs on Cloudflare Workers with D1 (binding DB). No npm packages needed.
//
//   POST /api/signup  { email, username, password } -> { token, user }
//   POST /api/login   { login, password } -> { token, user, data, updatedAt }
//   POST /api/logout  (Bearer) -> { ok: true }
//   GET  /api/me      (Bearer) -> { user, data, updatedAt }
//   GET  /api/data    (Bearer) -> { data, updatedAt }
//   PUT  /api/data    (Bearer) { data, baseUpdatedAt } -> { ok, updatedAt }
//                     (409 { error: "conflict", data, updatedAt } when another
//                      device saved first; the app merges and sends again)
//
// Passwords are hashed with PBKDF2-SHA256 (100k rounds, per-user salt).
// Sessions are random 256-bit tokens; only their SHA-256 hash is stored.

const SESSION_DAYS = 180;
const PBKDF2_ITER = 100000;
const MAX_DOC_BYTES = 2 * 1024 * 1024;
const LOGIN_MAX_FAILS = 8;
const LOGIN_LOCK_MS = 15 * 60 * 1000;
const enc = new TextEncoder();

const SCHEMA = [
  "CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, username TEXT NOT NULL UNIQUE, salt TEXT NOT NULL, hash TEXT NOT NULL, created_at INTEGER NOT NULL)",
  "CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL)",
  "CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id)",
  "CREATE TABLE IF NOT EXISTS user_data (user_id TEXT PRIMARY KEY, doc TEXT NOT NULL, updated_at INTEGER NOT NULL)",
  "CREATE TABLE IF NOT EXISTS login_attempts (key TEXT PRIMARY KEY, fails INTEGER NOT NULL, reset_at INTEGER NOT NULL)",
];

let schemaJob = null;
function ensureSchema(env) {
  if (!schemaJob) {
    schemaJob = env.DB.batch(SCHEMA.map((sql) => env.DB.prepare(sql))).catch((err) => {
      schemaJob = null;
      throw err;
    });
  }
  return schemaJob;
}

function json(value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    },
  });
}

function hex(buffer) {
  return Array.from(new Uint8Array(buffer), (b) => b.toString(16).padStart(2, "0")).join("");
}

function randomHex(bytes = 32) {
  const a = new Uint8Array(bytes);
  crypto.getRandomValues(a);
  return hex(a);
}

async function sha256(text) {
  return hex(await crypto.subtle.digest("SHA-256", enc.encode(text)));
}

function saltBytes(saltHex) {
  const out = new Uint8Array(saltHex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(saltHex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

async function pbkdf2(password, saltHex) {
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: saltBytes(saltHex), iterations: PBKDF2_ITER, hash: "SHA-256" },
    key,
    256
  );
  return hex(bits);
}

function safeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function byteLength(text) {
  return enc.encode(text).byteLength;
}

/** Read a JSON object body with a size cap. */
async function readJson(request, maxBytes) {
  const declared = Number(request.headers.get("content-length") || 0);
  if (declared > maxBytes + 1024) return { tooBig: true };
  const text = await request.text();
  if (byteLength(text) > maxBytes) return { tooBig: true };
  try {
    const body = JSON.parse(text);
    if (!body || typeof body !== "object" || Array.isArray(body)) return { error: "bad_json" };
    return { body };
  } catch {
    return { error: "bad_json" };
  }
}

function userOut(row) {
  return { id: row.id, email: row.email, username: row.username };
}

async function newSession(env, userId) {
  const token = randomHex(32);
  const hash = await sha256(token);
  const now = Date.now();
  await env.DB.batch([
    env.DB.prepare("INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)").bind(
      hash,
      userId,
      now,
      now + SESSION_DAYS * 86400000
    ),
    env.DB.prepare("DELETE FROM sessions WHERE expires_at < ?").bind(now),
  ]);
  return token;
}

/** Signed-in user from the Authorization: Bearer <token> header, or null. */
async function auth(request, env) {
  const header = String(request.headers.get("authorization") || "").trim();
  const m = /^Bearer\s+([A-Za-z0-9._-]{20,200})$/i.exec(header);
  if (!m) return null;
  const tokenHash = await sha256(m[1]);
  const row = await env.DB.prepare(
    "SELECT s.user_id, s.expires_at, u.email, u.username FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?"
  )
    .bind(tokenHash)
    .first();
  if (!row) return null;
  if (Number(row.expires_at) < Date.now()) {
    await env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(tokenHash).run();
    return null;
  }
  return { id: row.user_id, email: row.email, username: row.username, tokenHash };
}

async function readDoc(env, userId) {
  const row = await env.DB.prepare("SELECT doc, updated_at FROM user_data WHERE user_id = ?").bind(userId).first();
  if (!row) return { data: null, updatedAt: 0 };
  let data = null;
  try {
    data = JSON.parse(row.doc);
  } catch {
    data = null;
  }
  return { data, updatedAt: Number(row.updated_at) || 0 };
}

async function signup(request, env) {
  const r = await readJson(request, 4096);
  if (r.tooBig) return json({ error: "bad_request", message: "The request is too large." }, 413);
  if (r.error) return json({ error: "bad_request", message: "Send your email, username and password as JSON." }, 400);
  const email = String(r.body.email || "").trim().toLowerCase();
  const username = String(r.body.username || "").trim().toLowerCase();
  const password = String(r.body.password || "");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    return json({ error: "bad_email", message: "Enter a valid email address." }, 400);
  }
  if (!/^[a-z0-9_.-]{3,20}$/.test(username)) {
    return json({ error: "bad_username", message: "Use 3 to 20 letters, numbers, dots, dashes or underscores for the username." }, 400);
  }
  if (password.length < 6 || password.length > 128) {
    return json({ error: "bad_password", message: "Use a password with 6 to 128 characters." }, 400);
  }
  const existing = await env.DB.prepare("SELECT id FROM users WHERE email = ? OR username = ?").bind(email, username).first();
  if (existing) return json({ error: "taken", message: "That email or username is already used. Sign in instead." }, 409);
  const id = crypto.randomUUID();
  const salt = randomHex(16);
  const hash = await pbkdf2(password, salt);
  try {
    await env.DB.prepare("INSERT INTO users (id, email, username, salt, hash, created_at) VALUES (?, ?, ?, ?, ?, ?)")
      .bind(id, email, username, salt, hash, Date.now())
      .run();
  } catch {
    return json({ error: "taken", message: "That email or username is already used. Sign in instead." }, 409);
  }
  const token = await newSession(env, id);
  return json({ token, user: { id, email, username } }, 201);
}

async function login(request, env) {
  const r = await readJson(request, 4096);
  if (r.tooBig) return json({ error: "bad_request", message: "The request is too large." }, 413);
  if (r.error) return json({ error: "bad_request", message: "Send your email or username and password as JSON." }, 400);
  const loginName = String(r.body.login || "").trim().toLowerCase();
  const password = String(r.body.password || "");
  if (!loginName || !password) {
    return json({ error: "bad_request", message: "Enter your email or username and your password." }, 400);
  }
  if (loginName.length > 254 || password.length > 128) {
    return json({ error: "bad_login", message: "Wrong email, username or password." }, 401);
  }
  const ip = request.headers.get("cf-connecting-ip") || "unknown";
  const key = `${ip}|${loginName}`.slice(0, 220);
  const now = Date.now();
  const lim = await env.DB.prepare("SELECT fails, reset_at FROM login_attempts WHERE key = ?").bind(key).first();
  if (lim && Number(lim.reset_at) > now && Number(lim.fails) >= LOGIN_MAX_FAILS) {
    return json({ error: "too_many", message: "Too many tries. Wait 15 minutes and try again." }, 429);
  }
  const user = await env.DB.prepare("SELECT id, email, username, salt, hash FROM users WHERE email = ? OR username = ?")
    .bind(loginName, loginName)
    .first();
  let ok = false;
  if (user) {
    ok = safeEqual(await pbkdf2(password, user.salt), user.hash);
  } else {
    // Do the same work for unknown names so response time does not show which accounts exist.
    await pbkdf2(password, "00000000000000000000000000000000");
  }
  if (!ok) {
    const fails = lim && Number(lim.reset_at) > now ? Number(lim.fails) + 1 : 1;
    await env.DB.prepare(
      "INSERT INTO login_attempts (key, fails, reset_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET fails = excluded.fails, reset_at = excluded.reset_at"
    )
      .bind(key, fails, now + LOGIN_LOCK_MS)
      .run();
    return json({ error: "bad_login", message: "Wrong email, username or password." }, 401);
  }
  if (lim) await env.DB.prepare("DELETE FROM login_attempts WHERE key = ?").bind(key).run();
  const token = await newSession(env, user.id);
  const doc = await readDoc(env, user.id);
  return json({ token, user: userOut(user), data: doc.data, updatedAt: doc.updatedAt });
}

async function logout(request, env) {
  const me = await auth(request, env);
  if (me) await env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(me.tokenHash).run();
  return json({ ok: true });
}

async function me(request, env) {
  const user = await auth(request, env);
  if (!user) return json({ error: "unauthorized", message: "Sign in again." }, 401);
  const doc = await readDoc(env, user.id);
  return json({ user: userOut(user), data: doc.data, updatedAt: doc.updatedAt });
}

async function getData(request, env) {
  const user = await auth(request, env);
  if (!user) return json({ error: "unauthorized", message: "Sign in again." }, 401);
  const doc = await readDoc(env, user.id);
  return json({ data: doc.data, updatedAt: doc.updatedAt });
}

async function putData(request, env) {
  const user = await auth(request, env);
  if (!user) return json({ error: "unauthorized", message: "Sign in again." }, 401);
  const r = await readJson(request, MAX_DOC_BYTES);
  if (r.tooBig) return json({ error: "too_big", message: "Your data is too large to save." }, 413);
  if (r.error) return json({ error: "bad_request", message: "Send your data as JSON." }, 400);
  const data = r.body.data;
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return json({ error: "bad_request", message: "Send your data as JSON." }, 400);
  }
  let text;
  try {
    text = JSON.stringify(data);
  } catch {
    return json({ error: "bad_request", message: "Send your data as JSON." }, 400);
  }
  if (byteLength(text) > MAX_DOC_BYTES) return json({ error: "too_big", message: "Your data is too large to save." }, 413);
  const base = Number(r.body.baseUpdatedAt) || 0;
  const current = await env.DB.prepare("SELECT doc, updated_at FROM user_data WHERE user_id = ?").bind(user.id).first();
  const curAt = current ? Number(current.updated_at) || 0 : 0;
  if (current && curAt !== base) {
    let curData = null;
    try {
      curData = JSON.parse(current.doc);
    } catch {
      curData = null;
    }
    return json({ error: "conflict", message: "Another device saved first.", data: curData, updatedAt: curAt }, 409);
  }
  const updatedAt = Math.max(Date.now(), curAt + 1);
  // Write only if the row still has the version we read, so two devices saving at
  // the same time cannot silently overwrite each other.
  let res;
  if (current) {
    res = await env.DB.prepare("UPDATE user_data SET doc = ?, updated_at = ? WHERE user_id = ? AND updated_at = ?")
      .bind(text, updatedAt, user.id, curAt)
      .run();
  } else {
    res = await env.DB.prepare("INSERT OR IGNORE INTO user_data (user_id, doc, updated_at) VALUES (?, ?, ?)")
      .bind(user.id, text, updatedAt)
      .run();
  }
  if (!res || !res.meta || !res.meta.changes) {
    const fresh = await env.DB.prepare("SELECT doc, updated_at FROM user_data WHERE user_id = ?").bind(user.id).first();
    const at = fresh ? Number(fresh.updated_at) || 0 : 0;
    let curData = null;
    try {
      curData = fresh ? JSON.parse(fresh.doc) : null;
    } catch {
      curData = null;
    }
    return json({ error: "conflict", message: "Another device saved first.", data: curData, updatedAt: at }, 409);
  }
  return json({ ok: true, updatedAt });
}

export default {
  async fetch(request, env) {
    try {
      if (!env || !env.DB) return json({ error: "server_misconfigured", message: "The account server has no database." }, 500);
      await ensureSchema(env);
      const url = new URL(request.url);
      const path = url.pathname.replace(/\/+$/, "") || "/";
      const method = request.method.toUpperCase();
      if (method === "GET" && (path === "/" || path === "/api" || path === "/api/health")) {
        return json({ ok: true, name: "YahStream Accounts" });
      }
      if (method === "POST" && path === "/api/signup") return await signup(request, env);
      if (method === "POST" && path === "/api/login") return await login(request, env);
      if (method === "POST" && path === "/api/logout") return await logout(request, env);
      if (method === "GET" && path === "/api/me") return await me(request, env);
      if (method === "GET" && path === "/api/data") return await getData(request, env);
      if (method === "PUT" && path === "/api/data") return await putData(request, env);
      return json({ error: "not_found", message: "Unknown route." }, 404);
    } catch {
      return json({ error: "server_error", message: "The account server had a problem. Try again." }, 500);
    }
  },
};
