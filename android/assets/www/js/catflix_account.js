// Catflix account adapter (backend.catflix.mov, namespace "movie-web").
// Handles sign in, sign up, session check and all watch data:
// bookmarks, playback progress and watch history.
import { endpoint } from "./endpoints.js";
import { AccountError, serviceCall } from "./account_common.js";

const base = () => endpoint("catflix");

function normalizeUser(raw) {
  const u = raw && typeof raw === "object" ? raw : {};
  return {
    id: String(u.id || u.userId || u._id || ""),
    username: String(u.username || ""),
    nickname: String(u.nickname || u.name || u.username || "Viewer"),
    profile: u.profile && typeof u.profile === "object" ? u.profile : {},
    raw: u,
  };
}

// GET /users/@me with the session token. The backend answers { user, session };
// older builds answered with the user object only, so accept both shapes.
async function fetchMe(token) {
  let rawUser = null;
  let session = null;
  try {
    const me = await serviceCall(base(), "/users/@me", { token });
    const u = me && typeof me === "object" ? me.user || me.account || me : null;
    if (u && (u.id || u.nickname || u.username)) rawUser = { ...u };
    if (me && me.session && typeof me.session === "object") session = me.session;
  } catch (e) {
    if (e instanceof AccountError && e.status === 401) throw e;
  }
  if (!rawUser) {
    try {
      const status = await serviceCall(base(), "/auth/status", { token });
      const u = status && typeof status === "object" ? status.user || status : null;
      if (u && (u.id || u.nickname || u.username)) rawUser = { ...u };
      if (status && status.session && typeof status.session === "object") session = session || status.session;
    } catch (e) {
      if (e instanceof AccountError && e.status === 401) throw e;
    }
  }
  if (!rawUser) throw new AccountError("Could not load your Catflix profile.", 0);
  if (!session) {
    try {
      const st = await serviceCall(base(), "/auth/status", { token });
      if (st && st.session && typeof st.session === "object") session = st.session;
    } catch {}
  }
  return { user: normalizeUser(rawUser), session };
}

/** Merge the fresh user/session from /users/@me into a sign-in result. */
function applyMe(out, me) {
  const { raw: _raw, ...clean } = (me && me.user) || {};
  out.user = { ...out.user, ...clean, raw: undefined };
  if (me && me.session) out.session = { ...out.session, ...me.session };
  return out;
}

function finishLogin(res, extra = {}) {
  if (!res || !res.token) throw new AccountError("The account server gave an unexpected answer. Try again.", 0);
  const user = normalizeUser(res.user || res.account || {});
  const session = res.session && typeof res.session === "object" ? res.session : {};
  return { token: String(res.token), user, session, ...extra };
}

/** GET a paginated list endpoint: {items, nextCursor}. */
async function pullPaged(path, token) {
  const out = [];
  let cursor = "";
  for (let page = 0; page < 25; page++) {
    const sep = cursor ? `&cursor=${encodeURIComponent(cursor)}` : "";
    const data = await serviceCall(base(), `${path}?limit=100${sep}`, { token });
    const items = Array.isArray(data)
      ? data
      : (data && (data.items || data.results || data.bookmarks || data.progress || data.history || data.data)) || [];
    if (Array.isArray(items)) out.push(...items);
    const next = data && (data.nextCursor || data.next_cursor || data.cursor);
    if (!next || typeof next !== "string" || next === cursor || !Array.isArray(items) || !items.length) break;
    cursor = next;
  }
  return out;
}

export const catflixAccount = {
  id: "catflix",
  name: "Catflix",

  async login({ username, password, device, profile }) {
    const body = { username: String(username || "").trim(), password: String(password || ""), device: String(device || "").trim() || "Fire TV" };
    if (profile) body.profile = profile;
    const res = await serviceCall(base(), "/auth/password/login", { method: "POST", body });
    const out = finishLogin(res);
    try {
      applyMe(out, await fetchMe(out.token));
    } catch {}
    return out;
  },

  async register({ username, password, device, profile }) {
    const body = {
      namespace: "movie-web",
      username: String(username || "").trim(),
      password: String(password || ""),
      device: String(device || "").trim() || "Fire TV",
      profile: profile || { colorA: "#ff8a2a", colorB: "#0a54ff", icon: "cat" },
    };
    const res = await serviceCall(base(), "/auth/password/register", { method: "POST", body, nameTaken: true });
    const out = finishLogin(res);
    try {
      applyMe(out, await fetchMe(out.token));
    } catch {}
    return out;
  },

  /** Verify a saved token and refresh the user. */
  async restore(acc) {
    if (!acc || !acc.token) throw new AccountError("Not signed in.", 401);
    const me = await fetchMe(acc.token);
    const out = { ...acc, session: { ...(acc.session || {}), ...(me.session || {}) } };
    return applyMe(out, me);
  },

  async logout(acc) {
    if (!acc || !acc.token) return;
    const sid = acc.session && acc.session.id;
    if (sid) {
      try {
        await serviceCall(base(), `/sessions/${encodeURIComponent(sid)}`, { method: "DELETE", token: acc.token });
      } catch {}
    }
  },

  /** Everything the account knows about this user's watch activity. */
  async pull(acc) {
    const userId = acc && acc.user && acc.user.id;
    if (!userId) return { bookmarks: [], progress: [], history: [] };
    const uid = encodeURIComponent(userId);
    const token = acc.token;
    const [b, p, h, g] = await Promise.allSettled([
      pullPaged(`/users/${uid}/bookmarks`, token),
      pullPaged(`/users/${uid}/progress`, token),
      pullPaged(`/users/${uid}/watch-history`, token),
      serviceCall(base(), `/users/${uid}/group-order`, { token }),
    ]);
    const val = (r) => (r.status === "fulfilled" && Array.isArray(r.value) ? r.value : []);
    const errs = [b, p, h].filter((r) => r.status === "rejected").map((r) => r.reason);
    if (errs.length === 3) {
      const first = errs[0];
      if (first instanceof AccountError && first.status === 401) throw first;
      throw errs[0];
    }
    // Bookmark group order (the names of the user's Catflix bookmark groups, in their order).
    let groupOrder = [];
    let groupOrderOk = false;
    if (g.status === "fulfilled" && g.value && Array.isArray(g.value.groupOrder)) {
      groupOrder = g.value.groupOrder.filter((x) => typeof x === "string" && x.trim());
      groupOrderOk = true;
    }
    return { bookmarks: val(b), progress: val(p), history: val(h), groupOrder, groupOrderOk };
  },

  /** Save the order of the Catflix bookmark groups. */
  async putGroupOrder(acc, order) {
    const uid = encodeURIComponent(acc.user.id);
    const list = Array.isArray(order) ? order.filter((x) => typeof x === "string" && x.trim()) : [];
    return serviceCall(base(), `/users/${uid}/group-order`, { method: "PUT", token: acc.token, body: { groupOrder: list } });
  },

  async addBookmark(acc, tmdbId, input) {
    const uid = encodeURIComponent(acc.user.id);
    return serviceCall(base(), `/users/${uid}/bookmarks/${encodeURIComponent(tmdbId)}`, { method: "POST", token: acc.token, body: input });
  },
  async removeBookmark(acc, tmdbId) {
    const uid = encodeURIComponent(acc.user.id);
    return serviceCall(base(), `/users/${uid}/bookmarks/${encodeURIComponent(tmdbId)}`, { method: "DELETE", token: acc.token });
  },
  async putProgress(acc, tmdbId, input) {
    const uid = encodeURIComponent(acc.user.id);
    return serviceCall(base(), `/users/${uid}/progress/${encodeURIComponent(tmdbId)}`, { method: "PUT", token: acc.token, body: input });
  },
  async deleteProgress(acc, tmdbId, body) {
    const uid = encodeURIComponent(acc.user.id);
    return serviceCall(base(), `/users/${uid}/progress/${encodeURIComponent(tmdbId)}`, { method: "DELETE", token: acc.token, body });
  },
  async putHistory(acc, tmdbId, input) {
    const uid = encodeURIComponent(acc.user.id);
    return serviceCall(base(), `/users/${uid}/watch-history/${encodeURIComponent(tmdbId)}`, { method: "PUT", token: acc.token, body: input });
  },
  async deleteHistory(acc, tmdbId, body) {
    const uid = encodeURIComponent(acc.user.id);
    return serviceCall(base(), `/users/${uid}/watch-history/${encodeURIComponent(tmdbId)}`, { method: "DELETE", token: acc.token, body });
  },
};
