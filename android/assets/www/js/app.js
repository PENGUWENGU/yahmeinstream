// YahStream 2.0: classic Cinecat-style hub for Miruro, MeowTV and Catflix.
import {
  store,
  esc,
  icon,
  toast,
  fmtTime,
  applyTheme,
  applySubtitleStyle,
  APP_VERSION,
  HOME_SECTION_DEFS,
  placeholderPoster,
  loadJSON,
  saveJSON,
} from "./core.js";
import { account } from "./account.js";
import { sync } from "./sync.js";
import { tmdb, normalizeList, normalizeItem, seasonsOf, img } from "./tmdb.js";
import { resolveSources, sourcePlan } from "./resolver.js";
import { findMiruroForItem } from "./miruro.js";
import { spatial } from "./spatial.js";
import { Player } from "./player.js";
import {
  renderAccount,
  handleAccountAction,
  renderSettings,
  handleSettingsAction,
  handleSettingRange,
  renderLive,
  handleLiveAction,
  handleModalAction,
  checkUpdates,
  initUpdates,
  timeAgo,
} from "./pages.js";

const viewsEl = document.getElementById("views");
const mainEl = document.getElementById("main");
const topbarEl = document.getElementById("topbar");
const bottomnavEl = document.getElementById("bottomnav");
const modalRoot = document.getElementById("modal-root");

const NAV = [
  { id: "home", name: "Home", icon: "home" },
  { id: "anime", name: "Anime", icon: "anime" },
  { id: "live", name: "Live TV", icon: "tv" },
  { id: "mylist", name: "My List", icon: "bookmark" },
  { id: "account", name: "Account", icon: "user" },
];

const state = {
  tab: "home",
  prevTab: "home",
  settingsTab: "appearance",
  detail: null,
  detailToken: 0,
  modal: null,
  itemMap: new Map(),
  mylistTab: "continue",
  search: { q: "", filter: "all", results: [], loading: false, error: "", token: 0, recent: loadJSON("zstream.search.recent", []) },
  anime: { filter: "popular", items: [], loading: false, error: "", token: 0 },
  discover: { type: "movie", genre: 0, year: "", rating: "", sort: "popular", page: 1, items: [], genres: [], loading: false, error: "", more: false, token: 0 },
  home: { token: 0, error: "" },
  live: null,
  accountUi: null,
  updates: null,
  modalFocus: "",
};
let player = null;
let renderToken = 0;
let finding = { cancelled: false, item: null, season: 0, episode: 0, retry: null };
let detailReturn = null;
let pendingRestore = null;
const railCache = new Map();
const detailCache = new Map();
const SEARCH_RECENT_KEY = "zstream.search.recent";

// ---------------------------------------------------------------------------
// View helpers
// ---------------------------------------------------------------------------

function focusSignature(el) {
  if (!el || el === document.body || !viewsEl.contains(el)) return null;
  const attrs = ["data-act", "data-key", "data-tab", "data-id", "data-value", "data-season", "data-hkey", "data-person", "data-mode", "data-filter", "data-setting-range", "id"];
  const sig = {};
  for (const name of attrs) {
    if (el.hasAttribute(name)) sig[name] = el.getAttribute(name) || "";
  }
  const names = Object.keys(sig);
  if (!names.length) return null;
  const sel = names.map((name) => `[${name}="${CSS.escape(String(sig[name]))}"]`).join("");
  const all = $$(sel, viewsEl);
  return { sel, index: Math.max(0, all.indexOf(el)) };
}

function restoreFocus(sig) {
  if (!sig) return false;
  const all = $$(sig.sel, viewsEl);
  const el = all[sig.index] || all[0];
  if (!el) return false;
  return spatial.focus(el, { scroll: false, instant: true });
}

function applyPendingRestore() {
  const r = pendingRestore;
  pendingRestore = null;
  if (!r) return false;
  if (typeof r.scrollTop === "number") mainEl.scrollTop = r.scrollTop;
  if (typeof r.windowScrollY === "number") window.scrollTo(0, r.windowScrollY);
  return restoreFocus(r.focus);
}

function setView(html) {
  const keep = focusSignature(document.activeElement);
  viewsEl.innerHTML = html;
  requestAnimationFrame(updateRailNavs);
  // Re-renders (sync merges, settings toggles, season loads) should not drop focus.
  if (keep) restoreFocus(keep);
}

function updateRailNav(wrap) {
  if (!wrap) return;
  const rail = wrap.querySelector(".rail");
  if (!rail) return;
  const prev = wrap.querySelector(".rail-nav.prev");
  const next = wrap.querySelector(".rail-nav.next");
  const max = rail.scrollWidth - rail.clientWidth;
  if (prev) prev.hidden = rail.scrollLeft <= 6;
  if (next) next.hidden = max <= 6 || rail.scrollLeft >= max - 6;
}

function updateRailNavs() {
  $$(".rail-wrap", viewsEl).forEach(updateRailNav);
}

function registerItems(items) {
  for (const it of items || []) {
    if (it && it.key) state.itemMap.set(it.key, it);
  }
}

function findItem(key) {
  return state.itemMap.get(key) || null;
}

function mediaTypeLabel(item) {
  if (item.isAnime) return "Anime";
  return item.type === "tv" ? "TV" : "Movie";
}

function cardHtml(item, opts = {}) {
  registerItems([item]);
  const poster = item.poster || placeholderPoster(item.title);
  const rate = item.rating ? `★ ${Number(item.rating).toFixed(1)}` : "";
  const meta = store.settings.cardStyle === "minimal" ? "" : `<span class="card-badge">${mediaTypeLabel(item)}</span>${rate ? `<span class="card-rate">${rate}</span>` : ""}`;
  return (
    `<div class="card-wrap">` +
    `<button type="button" class="card" data-act="${opts.act || "open"}" data-key="${esc(item.key)}" aria-label="${esc(item.title)}">` +
    `<span class="poster"><img loading="lazy" src="${esc(poster)}" alt="" onerror="this.style.visibility='hidden'">${meta}</span>` +
    `<span class="card-name">${esc(item.title)}</span></button>` +
    (opts.chip
      ? `<button type="button" class="chip-btn" data-act="${opts.chip.act}" data-key="${esc(item.key)}" aria-label="${esc(opts.chip.label)}" title="${esc(opts.chip.label)}">${opts.chip.icon || icon("close")}</button>`
      : "") +
    `</div>`
  );
}

function wideCard({ item, act, key, hkey = "", sub = "", pct = null, tag = "", chip = null }) {
  registerItems([item]);
  const imgSrc = item.backdrop || item.poster || placeholderPoster(item.title);
  return (
    `<div class="wcard-wrap">` +
    `<button type="button" class="wcard" data-act="${esc(act)}" data-key="${esc(key)}"${hkey ? ` data-hkey="${esc(hkey)}"` : ""} aria-label="${esc(item.title)}">` +
    `<span class="wthumb"><img loading="lazy" src="${esc(imgSrc)}" alt="" onerror="this.style.visibility='hidden'">` +
    `<span class="wplay">${icon("play")}</span>${tag ? `<span class="wtag">${esc(tag)}</span>` : ""}` +
    (pct != null ? `<span class="wbar"><i style="width:${Math.max(2, Math.min(100, pct))}%"></i></span>` : "") +
    `</span>` +
    `<span class="wmeta"><span class="wtitle">${esc(item.title)}</span>${sub ? `<span class="wsub">${esc(sub)}</span>` : ""}</span></button>` +
    (chip
      ? `<button type="button" class="chip-btn" data-act="${esc(chip.act)}" data-key="${esc(key)}"${hkey ? ` data-hkey="${esc(hkey)}"` : ""} aria-label="${esc(chip.label)}" title="${esc(chip.label)}">${chip.icon || icon("close")}</button>`
      : "") +
    `</div>`
  );
}

function railHtml(id, innerHtml, opts = {}) {
  return (
    `<section class="rail-section" data-rail-section="${esc(id)}">` +
    `<div class="rail-head"><h2>${esc(opts.title || id)}</h2>${opts.side ? `<span class="rail-side">${esc(opts.side)}</span>` : ""}` +
    (opts.action ? `<button type="button" class="rail-action" data-act="${esc(opts.action.act)}" ${opts.action.attrs || ""}>${esc(opts.action.label)}</button>` : "") +
    `</div>` +
    (opts.grid || /^<div class="rail-empty"/.test(innerHtml)
      ? `<div class="rail-plain">${innerHtml}</div>`
      : `<div class="rail-wrap"><span class="rail-nav prev" data-act="rail-scroll" data-rail="${esc(id)}" data-dir="-1" role="button" aria-label="Scroll left">‹</span><div class="rail" data-rail="${esc(id)}">${innerHtml}</div><span class="rail-nav next" data-act="rail-scroll" data-rail="${esc(id)}" data-dir="1" role="button" aria-label="Scroll right">›</span></div>`) +
    `</section>`
  );
}

function emptyRailCard(title, text, actLabel, act, actIcon) {
  return (
    `<div class="rail-empty"><div class="rail-empty-ico">${icon(actIcon || "info")}</div><div class="rail-empty-text"><b>${esc(title)}</b><span>${esc(text)}</span></div>` +
    (act ? `<button type="button" class="btn small" data-act="${esc(act)}">${esc(actLabel)}</button>` : "") +
    `</div>`
  );
}

function continueSub(rec) {
  const tv = rec.item && rec.item.type === "tv";
  if (rec.nextUp) return tv ? `Next up · S${rec.season || 1} E${rec.episode || 1}` : "Next up";
  const pct = rec.d > 0 ? Math.round((Number(rec.t) / Number(rec.d)) * 100) : 0;
  const left = rec.d > 0 ? Math.max(1, Math.round((Number(rec.d) - Number(rec.t)) / 60)) : 0;
  const base = tv ? `S${rec.season || 1} E${rec.episode || 1}` : "";
  return [base, rec.nextUp ? "" : `${pct}% watched${left ? ` · ${left} min left` : ""}`].filter(Boolean).join(" · ");
}

function dedupeHistory(list) {
  const seen = new Set();
  const out = [];
  for (const h of list) {
    const k = h.key || (h.item && h.item.key);
    if (!k || seen.has(k)) continue;
    seen.add(k);
    out.push(h);
  }
  return out;
}

function visibleHomeIds() {
  const s = store.settings;
  const hidden = new Set(s.homeHidden || []);
  return (s.homeSections || []).filter((id) => !hidden.has(id) && HOME_SECTION_DEFS.some((d) => d.id === id));
}

// ---------------------------------------------------------------------------
// Chrome (top bar + bottom nav)
// ---------------------------------------------------------------------------

function renderChrome() {
  const activeTab = state.tab === "detail" ? state.prevTab || "home" : state.tab;
  const active = account.active();
  const hasUpdate = !!(state.updates && state.updates.available);
  topbarEl.innerHTML =
    `<button type="button" class="brand" data-act="nav" data-tab="home" aria-label="YahStream home">` +
    `<img class="brand-logo" src="img/icon.png" alt=""><span class="brand-name">Yah<em>Stream</em></span></button>` +
    `<div class="topnav" role="tablist">` +
    NAV.map((n) => `<button type="button" class="tn-item${activeTab === n.id ? " active" : ""}" data-act="nav" data-tab="${n.id}" role="tab" aria-selected="${activeTab === n.id}">${icon(n.icon)}<span>${esc(n.name)}</span></button>`).join("") +
    `</div>` +
    `<div class="top-actions">` +
    `<button type="button" class="icon-btn${state.tab === "discover" ? " active" : ""}" data-act="nav" data-tab="discover" aria-label="Browse">${icon("compass")}</button>` +
    `<button type="button" class="icon-btn${state.tab === "search" ? " active" : ""}" data-act="nav" data-tab="search" aria-label="Search">${icon("search")}</button>` +
    `<button type="button" class="icon-btn${state.tab === "settings" ? " active" : ""}" data-act="nav" data-tab="settings" aria-label="Settings">${icon("settings")}${hasUpdate ? `<span class="gear-dot" aria-label="Update ready"></span>` : ""}</button>` +
    `<button type="button" class="avatar-btn${activeTab === "account" ? " active" : ""}" data-act="nav" data-tab="account" aria-label="Account">` +
    (active
      ? `<span class="avatar" style="width:34px;height:34px;background:linear-gradient(135deg, ${esc(active.colorA)}, ${esc(active.colorB)})">${profileAvatarSvg(active)}</span>`
      : `<span class="avatar guest">${icon("user")}</span>`) +
    `</button></div>`;
  bottomnavEl.innerHTML = NAV.map(
    (n) => `<button type="button" class="bn-item${activeTab === n.id ? " active" : ""}" data-act="nav" data-tab="${n.id}"${activeTab === n.id ? ' aria-current="page"' : ""}>${icon(n.icon)}<span>${esc(n.name)}</span></button>`
  ).join("");
}

function profileAvatarSvg(profile) {
  // Tiny copy of the profile icon markup (kept local so chrome stays in sync).
  const ICONS = {
    cat: '<path d="M5 9.5 6 4l4.2 3h3.6L18 4l1 5.5a7.5 7.5 0 1 1-14 0z"/><circle cx="9.3" cy="12" r="1" fill="currentColor" stroke="none"/><circle cx="14.7" cy="12" r="1" fill="currentColor" stroke="none"/>',
    tv: '<rect x="3" y="7" width="18" height="12" rx="2"/><path d="M8 3l4 4 4-4"/>',
    ghost: '<path d="M5 20V11a7 7 0 0 1 14 0v9l-2.3-2-2.4 2-2.3-2-2.3 2-2.4-2z"/>',
    fire: '<path d="M12 3c1 4 5 5 5 10a5 5 0 0 1-10 0c0-2 1-3 2-4 0 1 1 2 2 2 0-3 0-5 1-8z"/>',
    headphones: '<path d="M4 14v-2a8 8 0 0 1 16 0v2"/><rect x="3" y="13" width="4" height="7" rx="1.5"/><rect x="17" y="13" width="4" height="7" rx="1.5"/>',
    rising_star: '<path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9L12 17l-5.2 2.7 1-5.9L3.5 9.7l5.9-.8z"/>',
    saturn: '<circle cx="12" cy="12" r="5"/><path d="M3 15c4.5 2.2 14 0 18-4.5"/>',
    coffee: '<path d="M4 8h13v6a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5z"/><path d="M17 9h2a3 3 0 0 1 0 6h-2"/>',
  };
  const ic = Math.round(34 * 0.56);
  return `<svg viewBox="0 0 24 24" width="${ic}" height="${ic}" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[profile.icon] || ICONS.rising_star}</svg>`;
}

// ---------------------------------------------------------------------------
// Home
// ---------------------------------------------------------------------------

const RAIL_FETCH = {
  trending: () => tmdb.trending(1),
  trendingToday: () => tmdb.trendingDay(1),
  popularMovies: () => tmdb.popularMovies(1),
  popularTv: () => tmdb.popularTv(1),
  nowPlaying: () => tmdb.nowPlaying(1),
  topRated: () => tmdb.topRatedMovies(1),
  upcoming: () => tmdb.upcomingMovies(1),
  anime: () => tmdb.animeTv(1),
};

async function loadRailItems(id) {
  const cached = railCache.get(id);
  if (cached && Date.now() - cached.ts < 5 * 60 * 1000) return cached;
  const fn = RAIL_FETCH[id];
  if (!fn) return { ts: Date.now(), items: [] };
  const res = await fn();
  const items = normalizeList(res);
  registerItems(items);
  const entry = { ts: Date.now(), items };
  railCache.set(id, entry);
  return entry;
}

const RAIL_TITLES = {
  continue: "Continue Watching",
  bookmarks: "Bookmarks",
  trending: "Trending This Week",
  trendingToday: "Trending Today",
  popularMovies: "Popular Movies",
  popularTv: "Popular TV",
  nowPlaying: "In Cinemas",
  topRated: "Top Rated",
  upcoming: "Coming Soon",
  anime: "Anime Spotlight",
  history: "Watch History",
};

function greetingLine() {
  const p = account.active();
  const st = sync.status || { services: {} };
  const hour = new Date().getHours();
  const hi = hour < 5 ? "Good night" : hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  const who = p ? p.name : "Guest";
  const connected = [];
  if (p && p.services.catflix) connected.push("Catflix");
  if (p && p.services.meowtv) connected.push("MeowTV");
  let sub;
  if (!p) sub = "Pick a profile to load your bookmarks and Continue Watching.";
  else if (!connected.length) sub = "No account connected yet. Connect Catflix or MeowTV to sync your library.";
  else if (st.state === "syncing") sub = "Syncing your library…";
  else if (st.error) sub = `Synced with some errors · ${st.error}`;
  else sub = st.lastSync ? `Synced with ${connected.join(" and ")} · ${timeAgo(st.lastSync)}` : `Connected: ${connected.join(", ")} · waiting for the first sync`;
  return { hi: `${hi}, ${who}`, sub, warn: !!st.error, needsAccount: !p || !connected.length };
}

function homeRailsHtml() {
  const s = store.settings;
  const grid = s.viewMode === "grid";
  const cont = store.continueList();
  const list = store.myList || [];
  const hist = store.historyList();
  const histTop = dedupeHistory(hist);
  const greeting = greetingLine();

  const errorHtml = state.home.error
    ? `<div class="home-error" role="alert"><div class="home-error-text"><b>Some home rows could not load</b><span>${esc(state.home.error)} Check your connection, then try again.</span></div><button type="button" class="btn small primary" data-act="retry-home">${icon("refresh")} Try again</button></div>`
    : "";
  let html = `<section class="home-head"><div><h1 class="home-hi">${esc(greeting.hi)}</h1><p class="home-sub${greeting.warn ? " warn" : ""}">${esc(greeting.sub)}</p></div>` +
    `<div class="home-head-actions">${greeting.needsAccount ? `<button type="button" class="btn small primary" data-act="nav" data-tab="account">Connect account</button>` : `<button type="button" class="btn small" data-act="sync-now">${icon("refresh")} Sync now</button>`}<button type="button" class="btn small" data-act="nav" data-tab="discover">${icon("compass")} Browse</button><button type="button" class="btn small" data-act="nav" data-tab="settings">${icon("settings")} Customize</button></div></section>` +
    errorHtml;

  // Hero from trending (or the first rail with backdrops).
  let hero = null;
  for (const rid of ["trending", "popularTv", "anime", "nowPlaying"]) {
    const c = railCache.get(rid);
    const hit = c && (c.items || []).find((i) => i.backdrop);
    if (hit) {
      hero = hit;
      break;
    }
  }
  if (hero) {
    registerItems([hero]);
    const rate = hero.rating ? `★ ${hero.rating}` : "";
    html +=
      `<section class="hero" style="--hero-img:url('${esc(hero.backdrop)}')">` +
      `<div class="hero-bg" aria-hidden="true"></div><div class="hero-shade" aria-hidden="true"></div>` +
      `<div class="hero-body"><div class="hero-kicker">Featured today · ${mediaTypeLabel(hero)}</div><h2 class="hero-title">${esc(hero.title)}</h2>` +
      `<div class="hero-meta">${[hero.year, rate, hero.isAnime ? "Anime" : hero.type === "tv" ? "TV Series" : "Movie"].filter(Boolean).map((x) => `<span>${esc(x)}</span>`).join("")}</div>` +
      `<p class="hero-ov">${esc(hero.overview || "")}</p>` +
      `<div class="hero-actions"><button type="button" class="btn primary big" data-act="hero-play" data-key="${esc(hero.key)}">${icon("play")} Play</button><button type="button" class="btn big" data-act="open" data-key="${esc(hero.key)}">${icon("info")} More info</button><button type="button" class="btn big" data-act="toggle-list" data-key="${esc(hero.key)}">${icon("bookmark")} ${store.inMyList(hero.key) ? "In Bookmarks" : "Bookmark"}</button></div></div></section>`;
  }

  const ids = visibleHomeIds();
  for (const id of ids) {
    if (id === "continue") {
      html += cont.length
        ? railHtml(
            "continue",
            cont
              .map((rec) => {
                const pct = !rec.nextUp && rec.d > 0 ? Math.round((Number(rec.t) / Number(rec.d)) * 100) : 0;
                return wideCard({ item: rec.item, act: "resume", key: rec.key, sub: continueSub(rec), pct: rec.nextUp ? 0 : pct, tag: rec.item.type === "tv" ? "TV" : "Movie", chip: { act: "remove-progress", label: "Remove from Continue Watching" } });
              })
              .join(""),
            { title: RAIL_TITLES.continue, side: `${cont.length} title${cont.length === 1 ? "" : "s"}`, grid }
          )
        : railHtml(
            "continue",
            emptyRailCard(
              "Nothing in progress yet",
              greeting.needsAccount ? "Connect Catflix or MeowTV and your unfinished titles appear here from your account." : "Start a movie or episode; your position is saved here and to your connected accounts.",
              greeting.needsAccount ? "Connect account" : "Open home",
              greeting.needsAccount ? "nav-account" : "nav-home",
              "play"
            ),
            { title: RAIL_TITLES.continue }
          );
      continue;
    }
    if (id === "bookmarks") {
      html += list.length
        ? railHtml(
            "bookmarks",
            list.map((it) => cardHtml(it, { chip: { act: "remove-bookmark", label: "Remove bookmark", icon: icon("bookmark") } })).join(""),
            { title: RAIL_TITLES.bookmarks, side: `${list.length} title${list.length === 1 ? "" : "s"}`, action: { act: "nav-mylist", label: "See all" }, grid }
          )
        : railHtml(
            "bookmarks",
            emptyRailCard("No bookmarks yet", greeting.needsAccount ? "Sign in to Catflix or MeowTV to load your bookmarks, or tap Bookmark on any title." : "Tap Bookmark on any movie or show; it is saved here and to your accounts.", "Browse anime", "nav-anime", "bookmark"),
            { title: RAIL_TITLES.bookmarks }
          );
      continue;
    }
    if (id === "history") {
      if (!histTop.length) continue;
      html += railHtml(
        "history",
        histTop
          .slice(0, 20)
          .map((h) => {
            const pct = !h.finished && h.d > 0 ? Math.round((Number(h.t) / Number(h.d)) * 100) : null;
            const sub = [h.item.type === "tv" ? `S${h.season || 1} E${h.episode || 1}` : "Movie", h.finished ? "Finished" : pct != null ? `${pct}% watched` : "", h.updatedAt ? timeAgo(h.updatedAt) : ""].filter(Boolean).join(" · ");
            return wideCard({ item: h.item, act: "open", key: h.key || h.item.key, sub, pct, tag: h.finished ? "Finished" : "", chip: { act: "remove-history", label: "Remove from history" }, hkey: h.hkey });
          })
          .join(""),
        { title: RAIL_TITLES.history, side: `${hist.length} entr${hist.length === 1 ? "y" : "ies"}`, action: { act: "nav-mylist-history", label: "See all" }, grid }
      );
      continue;
    }
    const c = railCache.get(id);
    const items = (c && c.items) || [];
    if (!items.length) continue;
    html += railHtml(id, items.map((it) => cardHtml(it)).join(""), { title: RAIL_TITLES[id] || id, grid });
  }
  return html;
}

async function renderHome(opts = {}) {
  const token = ++state.home.token;
  renderChrome();
  const visible = visibleHomeIds();
  const need = visible.filter((id) => RAIL_FETCH[id]);
  if (!need.every((id) => railCache.has(id))) {
    setView(`<section class="view home-view"><div class="state-card"><div class="spinner"></div><p>Loading your home…</p></div></section>`);
  }
  const errors = [];
  await Promise.all(
    need.map(async (id) => {
      try {
        await loadRailItems(id);
      } catch (e) {
        errors.push((e && e.message) || "Network error");
      }
    })
  );
  if (token !== state.home.token || state.tab !== "home") return;
  state.home.error = errors.length ? String(errors[0]) : "";
  setView(`<section class="view home-view">${homeRailsHtml()}<div class="footer-space"></div></section>`);
  if (opts.focus) {
    const el = viewsEl.querySelector(opts.focus) || viewsEl.querySelector('.home-head .btn, [data-act="hero-play"], .card');
    if (el) spatial.focus(el, { scroll: false, instant: true });
  }
  if (!opts.focus) applyPendingRestore();
}

// ---------------------------------------------------------------------------
// Anime
// ---------------------------------------------------------------------------

const ANIME_FILTERS = [
  { id: "popular", name: "Popular" },
  { id: "top", name: "Top rated" },
  { id: "movies", name: "Anime movies" },
];

function animeGridHtml() {
  const a = state.anime;
  let body = "";
  if (a.loading && !a.items.length) body = `<div class="state-card"><div class="spinner"></div><p>Loading anime…</p></div>`;
  else if (a.error && !a.items.length) body = `<div class="state-card"><div class="state-ico">${icon("anime")}</div><h3>Could not load anime</h3><p>${esc(a.error)}</p><div class="row-actions"><button type="button" class="btn primary" data-act="retry-anime">${icon("refresh")} Try again</button></div></div>`;
  else if (!a.items.length) body = `<div class="state-card"><p>No anime found here yet.</p></div>`;
  else body = `<div class="poster-grid">${a.items.map((it) => cardHtml(it)).join("")}</div>`;
  return (
    `<section class="view page anime-view">` +
    `<div class="page-head"><h1 class="page-title">Anime</h1><p class="page-lead">Anime opens on Miruro first when it is available, with MeowTV and Catflix as backup sources.</p></div>` +
    `<div class="chips">` +
    ANIME_FILTERS.map((f) => `<button type="button" class="chip${a.filter === f.id ? " active" : ""}" data-act="anime-filter" data-filter="${f.id}">${esc(f.name)}</button>`).join("") +
    `</div>${body}<div class="footer-space"></div></section>`
  );
}

async function loadAnime() {
  const a = state.anime;
  const token = ++a.token;
  a.loading = true;
  a.error = "";
  if (state.tab === "anime") setView(animeGridHtml());
  try {
    const fn = a.filter === "top" ? tmdb.animeTop : a.filter === "movies" ? tmdb.animeMovies : tmdb.animeTv;
    const res = await fn(1);
    if (token !== a.token) return;
    a.items = normalizeList(res);
    if (state.tab === "detail" && state.detail && state.detail.item && state.detail.item.isAnime) registerItems(a.items);
    registerItems(a.items);
  } catch (e) {
    if (token !== a.token) return;
    a.error = (e && e.message) || "Network error";
    a.items = [];
  }
  a.loading = false;
  if (state.tab === "anime" && token === a.token) {
    setView(animeGridHtml());
    syncChromeActive();
    applyPendingRestore();
  }
}

function syncChromeActive() {
  // Chrome was rendered for this tab already; nothing else needed.
}

function renderAnime() {
  const a = state.anime;
  a.items = [];
  setView(animeGridHtml());
  loadAnime();
}

// ---------------------------------------------------------------------------
// Search
// ---------------------------------------------------------------------------

const SEARCH_FILTERS = [
  { id: "all", name: "All" },
  { id: "movie", name: "Movies" },
  { id: "tv", name: "TV Shows" },
  { id: "anime", name: "Anime" },
];

function filteredSearchResults() {
  const s = state.search;
  const f = s.filter;
  return s.results.filter((it) => {
    if (f === "movie") return it.type === "movie" && !it.isAnime;
    if (f === "tv") return it.type === "tv" && !it.isAnime;
    if (f === "anime") return it.isAnime;
    return true;
  });
}

function searchResultsHtml() {
  const s = state.search;
  if (s.loading) return `<div class="state-card"><div class="spinner"></div><p>Searching…</p></div>`;
  if (s.error) return `<div class="state-card"><div class="state-ico">${icon("search")}</div><h3>Search failed</h3><p>${esc(s.error)}</p><div class="row-actions"><button type="button" class="btn primary" data-act="retry-search">${icon("refresh")} Try again</button></div></div>`;
  const q = s.q.trim();
  if (q.length < 2) {
    const recent = s.recent || [];
    return (
      `<div class="search-empty"><div class="state-ico">${icon("search")}</div><h3>What do you want to watch?</h3><p>Search movies, TV shows and anime. Miruro, MeowTV and Catflix are checked when you press Play.</p>` +
      (recent.length
        ? `<div class="recent-box"><div class="recent-head"><span>Recent searches</span><button type="button" class="link-btn" data-act="recent-clear">Clear</button></div><div class="chips">${recent.map((r) => `<button type="button" class="chip" data-act="recent-search" data-q="${esc(r)}">${esc(r)}</button>`).join("")}</div></div>`
        : `<div class="chips suggest">${["One Piece", "Breaking Bad", "Dune", "Frieren", "The Batman", "Solo Leveling"].map((r) => `<button type="button" class="chip" data-act="recent-search" data-q="${esc(r)}">${esc(r)}</button>`).join("")}</div>`) +
      `</div>`
    );
  }
  const items = filteredSearchResults();
  if (!s.results.length) return `<div class="state-card"><div class="state-ico">${icon("search")}</div><h3>No results for “${esc(q)}”</h3><p>Check the spelling or try another title.</p></div>`;
  if (!items.length) return `<div class="state-card"><p>No ${esc(SEARCH_FILTERS.find((f) => f.id === s.filter).name)} results for “${esc(q)}”. Try the All tab.</p></div>`;
  return `<div class="poster-grid">${items.map((it) => cardHtml(it)).join("")}</div>`;
}

function renderSearchResults() {
  const box = document.getElementById("search-results");
  if (box) box.innerHTML = searchResultsHtml();
}

function renderSearchView() {
  const s = state.search;
  setView(
    `<section class="view page search-view">` +
      `<div class="page-head"><h1 class="page-title">Search</h1><p class="page-lead">Movies, TV shows and anime. The same search works across all three sites.</p></div>` +
      `<div class="search-bar"><span class="search-ico">${icon("search")}</span><input id="search-input" class="search-input" type="search" placeholder="Search movies, TV shows, anime…" value="${esc(s.q)}" autocomplete="off" spellcheck="false" enterkeyhint="search" aria-label="Search"><button type="button" class="search-clear${s.q ? "" : " hidden"}" id="search-clear" data-act="search-clear" aria-label="Clear search">${icon("close")}</button></div>` +
      `<div class="chips">${SEARCH_FILTERS.map((f) => `<button type="button" class="chip${s.filter === f.id ? " active" : ""}" data-act="search-filter" data-filter="${f.id}">${esc(f.name)}</button>`).join("")}</div>` +
      `<div id="search-results">${searchResultsHtml()}</div><div class="footer-space"></div></section>`
  );
  spatial.focus(document.getElementById("search-input"), { scroll: false });
}

async function runSearch() {
  const s = state.search;
  const q = s.q.trim();
  const token = ++s.token;
  if (q.length < 2) {
    s.results = [];
    s.loading = false;
    s.error = "";
    renderSearchResults();
    return;
  }
  s.loading = true;
  s.error = "";
  renderSearchResults();
  try {
    const res = await tmdb.search(q);
    if (token !== s.token) return;
    s.results = normalizeList(res);
    registerItems(s.results);
  } catch (e) {
    if (token !== s.token) return;
    s.results = [];
    s.error = (e && e.message) || "Network error";
  }
  s.loading = false;
  if (token !== s.token) return;
  // Remember the search.
  const rec = [q, ...(s.recent || []).filter((x) => x.toLowerCase() !== q.toLowerCase())].slice(0, 8);
  s.recent = rec;
  saveJSON(SEARCH_RECENT_KEY, rec);
  renderSearchResults();
}

let searchTimer = 0;
function scheduleSearch() {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => runSearch(), 380);
}

// ---------------------------------------------------------------------------
// Discover (browse with filters, like Catflix Discover and MeowTV genres)
// ---------------------------------------------------------------------------

const DISCOVER_TYPES = [
  { id: "movie", name: "Movies" },
  { id: "tv", name: "TV Shows" },
  { id: "anime", name: "Anime" },
];
const DISCOVER_SORTS = [
  { id: "popular", name: "Popular", movie: "popularity.desc", tv: "popularity.desc" },
  { id: "newest", name: "Newest", movie: "primary_release_date.desc", tv: "first_air_date.desc" },
  { id: "oldest", name: "Oldest", movie: "primary_release_date.asc", tv: "first_air_date.asc" },
  { id: "top", name: "Top rated", movie: "vote_average.desc", tv: "vote_average.desc" },
];
const DISCOVER_RATINGS = [
  { id: "", name: "Any rating" },
  { id: "6", name: "6+" },
  { id: "7", name: "7+" },
  { id: "8", name: "8+" },
];
const DISCOVER_YEARS = ["", "2026", "2025", "2024", "2023", "2022", "2021", "2020", "2019", "2018", "2017", "2016", "2015", "2014", "2012", "2010", "2008", "2005", "2000"];
const GENRE_CACHE = new Map();

async function discoverGenres(type) {
  const apiType = type === "movie" ? "movie" : "tv";
  if (GENRE_CACHE.has(apiType)) return GENRE_CACHE.get(apiType);
  const res = await tmdb.genres(apiType);
  const list = ((res && res.genres) || []).filter((g) => g && g.id && g.name);
  GENRE_CACHE.set(apiType, list);
  return list;
}

function discoverHasFilters(d) {
  return !!(d.genre || d.year || d.rating || d.sort !== "popular" || d.type !== "movie");
}

/** TMDB discover parameters for the current filters. */
function discoverParams(d, page) {
  const apiType = d.type === "movie" ? "movie" : "tv";
  const sort = DISCOVER_SORTS.find((x) => x.id === d.sort) || DISCOVER_SORTS[0];
  const minVotes = d.sort === "newest" || d.sort === "oldest" ? 15 : d.type === "anime" ? 30 : 60;
  const params = { page, sort_by: apiType === "movie" ? sort.movie : sort.tv, "vote_count.gte": minVotes };
  const genres = [];
  if (d.type === "anime") genres.push(16);
  if (d.genre) genres.push(Number(d.genre));
  const uniq = [...new Set(genres)].filter(Boolean);
  if (uniq.length) params.with_genres = uniq.join(",");
  if (d.type === "anime") params.with_original_language = "ja";
  if (d.year) {
    if (apiType === "movie") params.primary_release_year = d.year;
    else params.first_air_date_year = d.year;
  }
  if (d.rating) params["vote_average.gte"] = Number(d.rating);
  return params;
}

function discoverSummary(d) {
  const t = DISCOVER_TYPES.find((x) => x.id === d.type);
  const s = DISCOVER_SORTS.find((x) => x.id === d.sort);
  const g = (d.genres || []).find((x) => Number(x.id) === Number(d.genre));
  const r = DISCOVER_RATINGS.find((x) => x.id === String(d.rating || ""));
  return [t && t.name, g && g.name, d.year || "", r && r.id ? `${r.name} rating` : "", s ? `${s.name} first` : ""].filter(Boolean).join(" · ");
}

function discoverChip(act, value, label, active) {
  return `<button type="button" class="chip${active ? " active" : ""}" data-act="${act}" data-value="${esc(value)}">${esc(label)}</button>`;
}

function discoverHtml() {
  const d = state.discover;
  const genres = (d.genres || []).filter((g) => !(d.type === "anime" && Number(g.id) === 16));
  let results = "";
  if (d.loading && !d.items.length) {
    results = `<div class="state-card"><div class="spinner"></div><p>Loading titles…</p></div>`;
  } else if (d.error && !d.items.length) {
    results = `<div class="state-card"><div class="state-ico">${icon("compass")}</div><h3>Could not load titles</h3><p>${esc(d.error)}</p><div class="row-actions"><button type="button" class="btn primary" data-act="discover-retry">${icon("refresh")} Try again</button></div></div>`;
  } else if (!d.items.length && !d.loading) {
    results = `<div class="state-card"><div class="state-ico">${icon("compass")}</div><h3>No titles match these filters</h3><p>Try another genre, year or rating. Reset filters shows the full catalog again.</p><div class="row-actions"><button type="button" class="btn primary" data-act="discover-reset">Reset filters</button></div></div>`;
  } else {
    results =
      `<div class="poster-grid">${d.items.map((it) => cardHtml(it)).join("")}</div>` +
      (d.more
        ? `<div class="row-actions disc-more"><button type="button" class="btn" data-act="discover-more"${d.loading ? " disabled" : ""}>${d.loading ? `<span class="spinner tiny"></span> Loading…` : `Show more titles`}</button></div>`
        : d.items.length
        ? `<p class="panel-note disc-end">That is the end of the list. Change a filter to see more.</p>`
        : "");
  }
  return (
    `<section class="view page discover-view">` +
    `<div class="page-head"><div><h1 class="page-title">${icon("compass")} Browse</h1><p class="page-lead">Find something new. Filter the catalog by type, genre, year, rating and order, like Discover on Catflix and the genre pages on MeowTV.</p></div>` +
    (discoverHasFilters(d) ? `<button type="button" class="btn small" data-act="discover-reset">${icon("close")} Reset filters</button>` : "") +
    `</div>` +
    `<div class="disc-panel">` +
    `<div class="disc-row"><span class="disc-label">Type</span><div class="chips disc-opts">${DISCOVER_TYPES.map((t) => discoverChip("discover-type", t.id, t.name, d.type === t.id)).join("")}</div></div>` +
    `<div class="disc-row"><span class="disc-label">Order</span><div class="chips disc-opts">${DISCOVER_SORTS.map((s) => discoverChip("discover-sort", s.id, s.name, d.sort === s.id)).join("")}</div></div>` +
    `<div class="disc-row"><span class="disc-label">Genre</span><div class="chips disc-opts">${discoverChip("discover-genre", "0", "Any genre", !d.genre)}${genres.map((g) => discoverChip("discover-genre", String(g.id), g.name, Number(d.genre) === Number(g.id))).join("")}</div></div>` +
    `<div class="disc-row"><span class="disc-label">Year</span><div class="chips disc-opts">${DISCOVER_YEARS.map((y) => discoverChip("discover-year", y, y || "Any year", String(d.year || "") === y)).join("")}</div></div>` +
    `<div class="disc-row"><span class="disc-label">Rating</span><div class="chips disc-opts">${DISCOVER_RATINGS.map((r) => discoverChip("discover-rating", r.id, r.name, String(d.rating || "") === r.id)).join("")}</div></div>` +
    `</div>` +
    `<div class="disc-summary"><span>${esc(discoverSummary(d))}</span>${d.items.length ? `<span class="disc-count">${d.items.length} title${d.items.length === 1 ? "" : "s"} loaded</span>` : ""}</div>` +
    `<div id="discover-results">${results}</div><div class="footer-space"></div></section>`
  );
}

async function loadDiscover({ append = false, focus = "" } = {}) {
  const d = state.discover;
  const token = ++d.token;
  d.loading = true;
  d.error = "";
  if (state.tab === "discover") setView(discoverHtml());
  try {
    const [g, res] = await Promise.all([
      discoverGenres(d.type).catch(() => []),
      tmdb.discover(d.type === "movie" ? "movie" : "tv", discoverParams(d, append ? d.page + 1 : 1)),
    ]);
    if (token !== d.token) return;
    if (Array.isArray(g) && g.length) d.genres = g;
    const items = normalizeList(res);
    registerItems(items);
    if (append) {
      const seen = new Set(d.items.map((x) => x.key));
      d.items = d.items.concat(items.filter((x) => !seen.has(x.key)));
      d.page += 1;
    } else {
      d.items = items;
      d.page = 1;
    }
    d.more = items.length > 0 && d.page < Math.min(Number(res.total_pages) || 1, 20);
  } catch (e) {
    if (token !== d.token) return;
    d.error = (e && e.message) || "Network error";
    if (!append) d.items = [];
  }
  d.loading = false;
  if (token !== d.token) return;
  if (state.tab === "discover") {
    setView(discoverHtml());
    if (focus) {
      const el = viewsEl.querySelector(focus);
      if (el) spatial.focus(el, { scroll: false, instant: true });
    }
  }
}

function renderDiscoverPage() {
  setView(discoverHtml());
  loadDiscover();
}

/** Open Browse with optional filters (genre chips on a detail page, or a clean start). */
function openDiscover(opts = {}) {
  const d = state.discover;
  if (opts.type && DISCOVER_TYPES.some((x) => x.id === opts.type) && opts.type !== d.type) {
    d.type = opts.type;
    d.genre = 0;
  }
  if (opts.genre != null) d.genre = Number(opts.genre) || 0;
  if (opts.reset) {
    d.year = "";
    d.rating = "";
    d.sort = "popular";
    if (opts.keepGenre !== true && opts.genre == null) d.genre = 0;
  }
  if (opts.year != null) d.year = String(opts.year);
  if (opts.rating != null) d.rating = String(opts.rating);
  if (opts.sort) d.sort = opts.sort;
  go("discover");
}

// ---------------------------------------------------------------------------
// Actor profile sheet (filmography from TMDB, like the person pages on the sites)
// ---------------------------------------------------------------------------

async function openPerson(id, name) {
  if (!id) return;
  const label = name || "Actor";
  modal.open(
    `<div class="kicker">Cast</div><h2 class="modal-title">${esc(label)}</h2><p class="modal-status" id="person-status">Loading profile and filmography…</p><div class="modal-actions"><button type="button" class="btn" data-act="upd-close">Close</button></div>`,
    { kind: "person", focus: '[data-act="upd-close"]' }
  );
  try {
    const p = await tmdb.person(id);
    if (!state.modal || state.modal.kind !== "person") return;
    const photo = p.profile_path ? img(p.profile_path, "w300") : "";
    const known = p.known_for_department || "Acting";
    const facts = [known, p.birthday ? `Born ${p.birthday}` : "", p.place_of_birth || ""].filter(Boolean);
    const bio = String(p.biography || "").trim();
    const seenCredit = new Set();
    const credits = ((p.combined_credits && p.combined_credits.cast) || [])
      .filter((c) => c && c.id && (c.media_type === "movie" || c.media_type === "tv" || c.title || c.name))
      .slice()
      .sort((a, b) => (Number(b.popularity) || 0) - (Number(a.popularity) || 0))
      .filter((c) => {
        const k = `${c.media_type || (c.name || c.first_air_date ? "tv" : "movie")}:${c.id}`;
        if (seenCredit.has(k)) return false;
        seenCredit.add(k);
        return true;
      })
      .slice(0, 12);
    const creditsHtml = credits.length
      ? `<div class="credit-grid">` +
        credits
          .map((c) => {
            const type = c.media_type === "tv" || (!c.media_type && (c.name || c.first_air_date)) ? "tv" : "movie";
            const title = c.title || c.name || "Untitled";
            const year = String(c.release_date || c.first_air_date || "").slice(0, 4);
            const poster = c.poster_path ? img(c.poster_path, "w185") : placeholderPoster(title);
            const rating = c.vote_average ? Math.round(Number(c.vote_average) * 10) / 10 : "";
            return (
              `<button type="button" class="credit-card" data-act="person-title" data-person-type="${type}" data-credit-id="${c.id}" data-title="${esc(title)}" data-year="${esc(year)}" data-poster="${esc(c.poster_path || "")}" data-rating="${esc(rating)}">` +
              `<span class="credit-poster"><img loading="lazy" src="${esc(poster)}" alt="" onerror="this.style.visibility='hidden'"></span>` +
              `<span class="credit-title">${esc(title)}</span><span class="credit-sub">${esc([year, type === "tv" ? "TV" : "Movie"].filter(Boolean).join(" · "))}</span></button>`
            );
          })
          .join("") +
        `</div>`
      : `<p class="modal-status">No filmography is listed for this person yet.</p>`;
    const box = modalRoot.querySelector(".modal");
    if (!box) return;
    box.innerHTML =
      `<div class="kicker">Cast · ${esc(known)}</div>` +
      `<div class="person-head">${photo ? `<span class="person-photo"><img src="${esc(photo)}" alt=""></span>` : ""}<div><h2 class="modal-title">${esc(p.name || label)}</h2><p class="person-facts">${facts.map((x) => esc(x)).join(" · ")}</p></div></div>` +
      (bio ? `<p class="person-bio">${esc(bio.length > 520 ? `${bio.slice(0, 520).trimEnd()}…` : bio)}</p>` : "") +
      `<h3 class="person-sec">Known for</h3>${creditsHtml}` +
      `<div class="modal-actions"><button type="button" class="btn" data-act="upd-close">Close</button></div>`;
    box.scrollTop = 0;
    const closeBtn = box.querySelector(".modal-actions .btn");
    if (closeBtn) spatial.focus(closeBtn, { scroll: false, instant: true });
  } catch (e) {
    if (!state.modal || state.modal.kind !== "person") return;
    const st = document.getElementById("person-status");
    if (st) st.textContent = `Could not load this profile (${(e && e.message) || "network error"}).`;
  }
}

// ---------------------------------------------------------------------------
// My List
// ---------------------------------------------------------------------------

function myListCounts() {
  return { cont: store.continueList().length, bookmarks: (store.myList || []).length, history: store.historyList().length };
}

function myListBodyHtml() {
  const tab = state.mylistTab;
  const st = sync.status || { services: {} };
  const counts = myListCounts();
  let body = "";
  if (tab === "continue") {
    const cont = store.continueList();
    body = cont.length
      ? `<div class="wgrid">${cont
          .map((rec) => {
            const pct = !rec.nextUp && rec.d > 0 ? Math.round((Number(rec.t) / Number(rec.d)) * 100) : 0;
            return wideCard({ item: rec.item, act: "resume", key: rec.key, sub: continueSub(rec), pct: rec.nextUp ? 0 : pct, tag: rec.item.type === "tv" ? "TV" : "Movie", chip: { act: "remove-progress", label: "Remove from Continue Watching" } });
          })
          .join("")}</div>`
      : `<div class="state-card"><div class="state-ico">${icon("play")}</div><h3>No Continue Watching yet</h3><p>Start a movie or episode. Your position is saved for this profile and pushed to your connected accounts.</p><div class="row-actions"><button type="button" class="btn primary" data-act="nav-home">Browse home</button></div></div>`;
  } else if (tab === "bookmarks") {
    const list = store.myList || [];
    body = list.length
      ? `<div class="poster-grid">${list.map((it) => cardHtml(it, { chip: { act: "remove-bookmark", label: "Remove bookmark", icon: icon("bookmark") } })).join("")}</div>`
      : `<div class="state-card"><div class="state-ico">${icon("bookmark")}</div><h3>No bookmarks yet</h3><p>Tap Bookmark on any title, or add it on catflix.mov or meowtv.ru and sync.</p><div class="row-actions"><button type="button" class="btn primary" data-act="nav-home">Find something to watch</button></div></div>`;
  } else {
    const hist = store.historyList();
    body = hist.length
      ? `<div class="history-list">${hist
          .map((h) => {
            const pct = !h.finished && h.d > 0 ? Math.round((Number(h.t) / Number(h.d)) * 100) : null;
            const sub = [h.item.type === "tv" ? `S${h.season || 1} E${h.episode || 1}${h.episodeTitle ? ` · ${h.episodeTitle}` : ""}` : "Movie", h.finished ? "Finished" : pct != null ? `${pct}% watched` : "", h.updatedAt ? timeAgo(h.updatedAt) : ""].filter(Boolean).join(" · ");
            return wideCard({ item: h.item, act: "open", key: h.key || h.item.key, sub, pct, tag: h.finished ? "Finished" : "", chip: { act: "remove-history", label: "Remove from history" }, hkey: h.hkey });
          })
          .join("")}</div>`
      : `<div class="state-card"><div class="state-ico">${icon("clock")}</div><h3>History is empty</h3><p>Finished and unfinished movies and episodes show here, and load from your connected accounts.</p><div class="row-actions"><button type="button" class="btn primary" data-act="nav-home">Browse home</button></div></div>`;
  }
  return (
    `<div class="mylist-top"><div class="seg-row" role="tablist">` +
    `<button type="button" class="seg-btn${tab === "continue" ? " active" : ""}" data-act="mylist-tab" data-tab="continue" role="tab">Continue Watching <em>${counts.cont}</em></button>` +
    `<button type="button" class="seg-btn${tab === "bookmarks" ? " active" : ""}" data-act="mylist-tab" data-tab="bookmarks" role="tab">Bookmarks <em>${counts.bookmarks}</em></button>` +
    `<button type="button" class="seg-btn${tab === "history" ? " active" : ""}" data-act="mylist-tab" data-tab="history" role="tab">History <em>${counts.history}</em></button>` +
    `</div><div class="mylist-sync"><span class="mylist-sync-text">${account.loggedIn ? (st.state === "syncing" ? "Syncing…" : st.lastSync ? `Synced ${timeAgo(st.lastSync)}` : "Ready to sync") : "Not connected · data stays on this device"}</span><button type="button" class="btn small" data-act="sync-now"${st.state === "syncing" ? " disabled" : ""}>${icon("refresh")} Sync</button></div></div>` +
    body
  );
}

function renderMyList() {
  renderChrome();
  setView(
    `<section class="view page mylist-view">` +
      `<div class="page-head"><h1 class="page-title">My List</h1><p class="page-lead">Continue Watching, Bookmarks and history for the active profile. Connect Catflix or MeowTV to keep them in sync.</p></div>` +
      `<div id="mylist-body">${myListBodyHtml()}</div><div class="footer-space"></div></section>`
  );
}

function refreshMyList() {
  const box = document.getElementById("mylist-body");
  if (box && state.tab === "mylist") box.innerHTML = myListBodyHtml();
  renderChrome();
}

// ---------------------------------------------------------------------------
// Detail page
// ---------------------------------------------------------------------------

function shapeTmdbEpisodes(sdata) {
  return ((sdata && sdata.episodes) || [])
    .map((e) => ({
      number: Number(e.episode_number),
      title: e.name || "",
      overview: e.overview || "",
      air_date: e.air_date || "",
      still: img(e.still_path, "w300"),
      runtime: Number(e.runtime) || 0,
    }))
    .filter((e) => Number.isFinite(e.number));
}

function runtimeText(min) {
  const m = Number(min) || 0;
  if (!m) return "";
  const h = Math.floor(m / 60);
  const r = m % 60;
  return h ? `${h}h ${r ? `${r}m` : ""}`.trim() : `${r}m`;
}

async function getDetailCached(type, id) {
  const k = `${type}:${id}`;
  const c = detailCache.get(k);
  if (c && Date.now() - c.ts < 10 * 60 * 1000) return c.data;
  const data = await tmdb.detail(type, id);
  detailCache.set(k, { ts: Date.now(), data });
  return data;
}

async function openDetail(item) {
  if (!item || !item.id) return;
  if (state.tab !== "detail") {
    state.prevTab = state.tab;
    detailReturn = {
      tab: state.tab,
      scrollTop: mainEl.scrollTop,
      windowScrollY: window.scrollY || 0,
      focus: focusSignature(document.activeElement),
    };
  }
  const token = ++state.detailToken;
  state.tab = "detail";
  state.detail = { item, loading: true, token, season: 1, seasons: [], episodes: [], epShown: 24, loadingEpisodes: false, episodesError: "", data: null, error: "", miruro: null, focusPending: true };
  mainEl.scrollTop = 0;
  renderChrome();
  renderDetail();
  try {
    const d = await getDetailCached(item.type, item.id);
    if (token !== state.detailToken) return;
    const full = { ...item };
    full.title = d.title || d.name || item.title;
    full.overview = d.overview || item.overview || "";
    full.backdrop = img(d.backdrop_path, "w1280") || item.backdrop;
    full.poster = img(d.poster_path, "w500") || item.poster;
    full.rating = d.vote_average ? Math.round(d.vote_average * 10) / 10 : item.rating;
    const dateStr = d.release_date || d.first_air_date || "";
    full.year = full.year || (dateStr ? Number(String(dateStr).slice(0, 4)) || null : null);
    full.runtime = Number(d.runtime) || (Array.isArray(d.episode_run_time) ? Number(d.episode_run_time[0]) || 0 : 0);
    full.genres = (d.genres || []).filter((g) => g && g.name).map((g) => ({ id: g.id, name: g.name }));
    full.cast = ((d.credits && d.credits.cast) || [])
      .filter((c) => c && c.id && c.name)
      .slice(0, 14)
      .map((c) => ({ id: c.id, name: c.name, character: c.character || "", profile: c.profile_path ? img(c.profile_path, "w185") : "" }));
    if (item.type === "tv" && !full.cast.length) {
      // TMDB sometimes returns a short or empty cast list for TV; the aggregate cast is complete.
      try {
        const agg = await tmdb.aggregateCredits(item.id);
        full.cast = ((agg && agg.cast) || [])
          .filter((c) => c && c.id && c.name)
          .slice(0, 14)
          .map((c) => ({ id: c.id, name: c.name, character: (c.roles && c.roles[0] && c.roles[0].character) || "", profile: c.profile_path ? img(c.profile_path, "w185") : "" }));
      } catch (_) {
        /* keep the empty cast row hidden */
      }
      if (token !== state.detailToken) return;
    }
    full.recs = (((d.recommendations && d.recommendations.results) || []).map((r) => normalizeItem(r, item.type)).filter(Boolean)).slice(0, 14);
    registerItems(full.recs);
    full.isAnime = !!item.isAnime || (Array.isArray(d.genres) && d.genres.some((g) => g.id === 16) && String(d.original_language || "").toLowerCase() === "ja");
    const seasons = d.seasons ? seasonsOf(d) : [];
    let season = seasons[0] ? seasons[0].number : 1;
    const saved = store.getProgress(item.key);
    if (saved && saved.season != null && seasons.some((s) => Number(s.number) === Number(saved.season))) season = Number(saved.season);
    state.detail = { ...state.detail, item: full, data: d, seasons, season, loading: false, epShown: 24 };
    renderDetail();
    if (full.type === "tv") await loadDetailSeason(season, token);
    if (full.isAnime) {
      findMiruroForItem(full)
        .then((hit) => {
          if (token !== state.detailToken || !state.detail) return;
          state.detail.miruro = hit || null;
          const el = document.getElementById("detail-miruro");
          if (el) el.innerHTML = hit ? `<span class="ok">${icon("check")} Miruro match found</span>` : `<span>No direct Miruro match (other sites still available)</span>`;
        })
        .catch(() => {});
    }
  } catch (e) {
    if (token !== state.detailToken) return;
    state.detail = { ...state.detail, loading: false, error: (e && e.message) || "Could not load this title." };
    renderDetail();
  }
}

async function loadDetailSeason(season, token) {
  const d = state.detail;
  if (!d) return;
  d.season = Number(season) || 1;
  d.loadingEpisodes = true;
  d.episodesError = "";
  d.episodes = [];
  d.epShown = 24;
  renderDetail();
  try {
    const sd = await tmdb.season(d.item.id, d.season);
    if (token !== state.detailToken || !state.detail) return;
    state.detail.episodes = shapeTmdbEpisodes(sd);
  } catch (e) {
    if (token !== state.detailToken || !state.detail) return;
    state.detail.episodesError = (e && e.message) || "Could not load episodes.";
  }
  if (token !== state.detailToken || !state.detail) return;
  state.detail.loadingEpisodes = false;
  renderDetail();
}

function detailPlayTarget(d) {
  const saved = store.getProgress(d.item.key);
  if (d.item.type === "tv") {
    if (saved && !saved.nextUp && Number(saved.episode) > 0) return { season: Number(saved.season) || 1, episode: Number(saved.episode), startAt: Number(saved.t) || 0, label: `Resume S${saved.season || 1} E${saved.episode}` };
    if (saved && saved.nextUp && Number(saved.episode) > 0) return { season: Number(saved.season) || 1, episode: Number(saved.episode), startAt: 0, label: `Play S${saved.season || 1} E${saved.episode}` };
    const s0 = d.seasons && d.seasons[0] ? Number(d.seasons[0].number) : 1;
    return { season: s0, episode: 1, startAt: 0, label: d.seasons && d.seasons.length > 1 ? `Play S${s0} E1` : "Play episode 1" };
  }
  if (saved && Number(saved.t) > 10) return { season: 0, episode: 0, startAt: Number(saved.t), label: `Resume · ${fmtTime(saved.t)}` };
  return { season: 0, episode: 0, startAt: 0, label: "Play movie" };
}

function renderDetail() {
  const d = state.detail;
  if (!d || state.tab !== "detail") return;
  if (d.loading) {
    setView(`<section class="view detail-view"><div class="state-card"><div class="spinner"></div><p>Loading title…</p></div></section>`);
    return;
  }
  if (d.error) {
    setView(
      `<section class="view detail-view"><div class="detail-top"><button type="button" class="btn small" data-act="detail-back">${icon("back")} Back</button></div>` +
        `<div class="state-card"><div class="state-ico">${icon("info")}</div><h3>Could not open this title</h3><p>${esc(d.error)}</p><div class="row-actions"><button type="button" class="btn" data-act="detail-back">Back</button><button type="button" class="btn primary" data-act="detail-retry">${icon("refresh")} Try again</button></div></div></section>`
    );
    if (d.focusPending) {
      d.focusPending = false;
      const retry = viewsEl.querySelector('[data-act="detail-retry"]');
      if (retry) spatial.focus(retry, { scroll: false, instant: true });
    }
    return;
  }
  const item = d.item;
  const saved = store.getProgress(item.key);
  const target = detailPlayTarget(d);
  const inList = store.inMyList(item.key);
  const meta = [item.year, item.type === "tv" ? "TV Series" : "Movie", item.rating ? `★ ${item.rating}` : "", item.isAnime ? "Anime" : "", runtimeText(item.runtime), item.type === "tv" && d.seasons.length ? `${d.seasons.length} season${d.seasons.length === 1 ? "" : "s"}` : ""].filter(Boolean);

  let heroMeta = "";
  if (saved && (saved.t > 10 || saved.nextUp)) {
    heroMeta = `<div class="detail-resume">${icon("clock")} <span>${esc(saved.nextUp ? `Next up: S${saved.season || 1} E${saved.episode || 1}` : item.type === "tv" ? `You stopped at S${saved.season || 1} E${saved.episode || 1} · ${fmtTime(saved.t)}${saved.d > 0 ? ` of ${fmtTime(saved.d)}` : ""}` : `${fmtTime(saved.t)}${saved.d > 0 ? ` of ${fmtTime(saved.d)}` : ""} watched`)}</span></div>`;
  }

  let seasonsHtml = "";
  if (item.type === "tv" && d.seasons.length > 1) {
    seasonsHtml = `<div class="season-bar"><span class="season-label">Season</span><div class="chips">${d.seasons
      .map((s) => `<button type="button" class="chip${Number(s.number) === Number(d.season) ? " active" : ""}" data-act="season" data-season="${s.number}">${esc(s.name)}</button>`)
      .join("")}</div></div>`;
  } else if (item.type === "tv" && d.seasons.length === 1) {
    seasonsHtml = `<div class="season-bar"><span class="season-label">${esc(d.seasons[0].name)}</span><span class="season-count">${d.seasons[0].episodeCount} episodes</span></div>`;
  }

  let epsHtml = "";
  if (item.type === "tv") {
    if (d.loadingEpisodes) epsHtml = `<div class="ep-loading"><div class="spinner"></div><span>Loading episodes…</span></div>`;
    else if (d.episodesError) epsHtml = `<div class="ep-loading"><span>${esc(d.episodesError)}</span><button type="button" class="btn small" data-act="season-retry">Try again</button></div>`;
    else if (!d.episodes.length) epsHtml = `<div class="ep-loading"><span>No episodes listed for this season.</span></div>`;
    else {
      const compact = !!store.settings.compactEpisodes;
      const list = d.episodes.slice(0, d.epShown);
      if (compact) {
        epsHtml =
          `<div class="ep-grid">` +
          list
            .map((e) => {
              const watched = store.isWatched(item.key, d.season, e.number);
              const cur = saved && Number(saved.season) === Number(d.season) && Number(saved.episode) === e.number && !saved.nextUp;
              return `<button type="button" class="ep-cell${watched ? " watched" : ""}${cur ? " active" : ""}" data-act="episode" data-season="${d.season}" data-episode="${e.number}" aria-label="Episode ${e.number}${e.title ? `: ${esc(e.title)}` : ""}">${e.number}${watched ? `<i>✓</i>` : ""}</button>`;
            })
            .join("") +
          `</div>`;
      } else {
        epsHtml =
          `<div class="ep-list">` +
          list
            .map((e) => {
              const watched = store.isWatched(item.key, d.season, e.number);
              const cur = saved && Number(saved.season) === Number(d.season) && Number(saved.episode) === e.number && !saved.nextUp;
              return (
                `<button type="button" class="ep-row${cur ? " active" : ""}" data-act="episode" data-season="${d.season}" data-episode="${e.number}">` +
                `<span class="ep-thumb">${e.still ? `<img loading="lazy" src="${esc(e.still)}" alt="">` : `<span class="ep-thumb-ph">${e.number}</span>`}${cur ? `<span class="ep-now">Now</span>` : watched ? `<span class="ep-seen">✓</span>` : ""}<span class="ep-play">${icon("play")}</span></span>` +
                `<span class="ep-info"><span class="ep-title"><b>Episode ${e.number}</b>${e.title ? ` · ${esc(e.title)}` : ""}</span><span class="ep-sub">${[e.air_date, runtimeText(e.runtime), watched ? "Watched" : ""].filter(Boolean).map((x) => esc(x)).join(" · ")}</span>${e.overview ? `<span class="ep-ov">${esc(e.overview)}</span>` : ""}</span></button>`
              );
            })
            .join("") +
          `</div>` +
          (d.episodes.length > d.epShown ? `<div class="row-actions"><button type="button" class="btn" data-act="more-episodes">Show more episodes (${d.episodes.length - d.epShown} left)</button></div>` : "");
      }
    }
  }

  const cast = Array.isArray(item.cast) ? item.cast : [];
  const castHtml = cast.length
    ? `<section class="detail-sec"><div class="detail-sec-head"><h2>Cast</h2><span>Tap a name for more titles</span></div><div class="cast-rail">` +
      cast
        .map(
          (c) =>
            `<button type="button" class="cast-card" data-act="person-open" data-person="${c.id}" data-name="${esc(c.name)}">` +
            `<span class="cast-ava"><i>${esc(c.name.charAt(0).toUpperCase())}</i>${c.profile ? `<img loading="lazy" src="${esc(c.profile)}" alt="" onerror="this.style.display='none'">` : ""}</span>` +
            `<span class="cast-name">${esc(c.name)}</span>${c.character ? `<span class="cast-role">${esc(c.character)}</span>` : ""}</button>`
        )
        .join("") +
      `</div></section>`
    : "";
  const recs = Array.isArray(item.recs) ? item.recs : [];
  const recsHtml = recs.length ? railHtml("detail-recs", recs.map((it) => cardHtml(it)).join(""), { title: "More like this", side: "Recommended by TMDB" }) : "";

  setView(
    `<section class="view detail-view">` +
      `<div class="detail-top"><button type="button" class="btn small" data-act="detail-back">${icon("back")} Back</button></div>` +
      `<div class="detail-hero" style="--detail-img:url('${esc(item.backdrop || item.poster || "")}')">` +
      `<div class="detail-bg" aria-hidden="true"></div><div class="detail-shade" aria-hidden="true"></div>` +
      `<div class="detail-main"><div class="detail-poster"><img src="${esc(item.poster || placeholderPoster(item.title))}" alt=""></div>` +
      `<div class="detail-info"><h1 class="detail-title">${esc(item.title)}</h1>` +
      `<div class="detail-meta">${meta.map((m) => `<span>${esc(m)}</span>`).join("")}</div>` +
      (item.genres && item.genres.length
        ? `<div class="chips genres">${item.genres
            .slice(0, 6)
            .map((g) => {
              const gid = g && typeof g === "object" ? g.id : 0;
              const gname = g && typeof g === "object" ? g.name : g;
              return gid
                ? `<button type="button" class="chip genre-link" data-act="genre-browse" data-genre-id="${gid}" data-genre-name="${esc(gname)}" aria-label="Browse ${esc(gname)} titles">${esc(gname)}</button>`
                : `<span class="chip static">${esc(gname)}</span>`;
            })
            .join("")}</div>`
        : "") +
      `<p class="detail-ov">${esc(item.overview || "No overview is available for this title.")}</p>` +
      `<div class="detail-actions"><button type="button" class="btn primary big" data-act="detail-play">${icon("play")} ${esc(target.label)}</button>` +
      `<button type="button" class="btn big${inList ? " is-on" : ""}" data-act="toggle-list" data-key="${esc(item.key)}">${icon("bookmark")} ${inList ? "In Bookmarks" : "Bookmark"}</button></div>` +
      heroMeta +
      `<div class="detail-note" id="detail-miruro">${item.isAnime ? `<span>Checking Miruro…</span>` : `<span>${esc(sourceLine(item))}</span>`}</div>` +
      `</div></div></div>` +
      `<div class="detail-body">${seasonsHtml}${epsHtml}${castHtml}${recsHtml}</div><div class="footer-space"></div></section>`
  );
  if (d.focusPending) {
    d.focusPending = false;
    const first = viewsEl.querySelector('[data-act="detail-play"]') || viewsEl.querySelector('[data-act="detail-back"]');
    if (first) spatial.focus(first, { scroll: false, instant: true });
  }
}

function sourceLine(item) {
  const ids = sourcePlan({ ...item, source: "tmdb" });
  const names = { miruro: "Miruro", meowtv: "MeowTV", catflix: "Catflix" };
  if (!ids.length) return "No sites are turned on in Settings › Sources & picture.";
  return `Sources checked in order: ${ids.map((id) => names[id]).join(" → ")}`;
}

function detailBack() {
  state.detailToken++;
  state.detail = null;
  const ret = detailReturn;
  detailReturn = null;
  const back = state.prevTab && state.prevTab !== "detail" ? state.prevTab : "home";
  state.tab = back;
  pendingRestore = ret && ret.tab === back ? ret : null;
  go(back);
}

// ---------------------------------------------------------------------------
// Playback + finding modal
// ---------------------------------------------------------------------------

function openFinding(item, season, episode) {
  finding = { cancelled: false, item, season, episode, retry: null };
  const sched = sourcePlan(item);
  const names = { miruro: "Miruro", meowtv: "MeowTV", catflix: "Catflix" };
  const rows = sched.length
    ? sched.map((id) => `<div class="find-row" data-find="${esc(id)}"><span class="find-dot"></span><span class="find-name">${names[id] || id}</span><span class="find-state">Searching…</span></div>`).join("")
    : "";
  modal.open(
    `<div class="kicker">Finding sources</div><h2 class="modal-title">${esc(item.title)}${item.type === "tv" ? ` · S${season} E${episode}` : ""}</h2>` +
      (rows ? `<div class="find-list" id="find-list">${rows}</div>` : "") +
      `<p class="modal-status" id="find-note">${sched.length ? "Asking the sites for a working stream." : "No sources are turned on for this title. Turn a site on in Settings › Sources & picture."}</p>` +
      `<div class="modal-actions"><button type="button" class="btn" data-act="find-cancel">Cancel</button></div>`,
    { kind: "finding", focus: '[data-act="find-cancel"]' }
  );
}

function updateFinding(sec) {
  if (!sec || !state.modal || state.modal.kind !== "finding") return;
  const row = document.querySelector(`#find-list [data-find="${sec.id}"]`);
  const names = { miruro: "Miruro", meowtv: "MeowTV", catflix: "Catflix" };
  if (row) {
    const stateEl = row.querySelector(".find-state");
    const n = (sec.streams || []).length;
    row.classList.remove("ok", "err");
    if (n > 0) {
      row.classList.add("ok");
      if (stateEl) stateEl.textContent = `${n} stream${n === 1 ? "" : "s"}`;
    } else {
      row.classList.add("err");
      if (stateEl) stateEl.textContent = sec.error || "No streams";
    }
  }
  const note = document.getElementById("find-note");
  if (note && (sec.streams || []).length) note.textContent = `${names[sec.id] || sec.name} answered with streams. Loading the player…`;
}

function failFinding(result) {
  const item = finding.item;
  const msg = (result && result.error) || "No working stream was found. The sites may be busy, or the title may not be on the sites that are turned on.";
  finding.retry = () => startPlayback({ item, season: finding.season, episode: finding.episode, startAt: 0 });
  modal.open(
    `<div class="kicker">No stream yet</div><h2 class="modal-title">${esc(item.title)}${item.type === "tv" ? ` · S${finding.season} E${finding.episode}` : ""}</h2>` +
      `<p class="modal-status">${esc(msg)}</p>` +
      (result && (result.sections || []).length
        ? `<div class="find-list">${result.sections.map((s) => `<div class="find-row ${s.streams && s.streams.length ? "ok" : "err"}"><span class="find-dot"></span><span class="find-name">${esc(s.name || s.id)}</span><span class="find-state">${esc(s.streams && s.streams.length ? `${s.streams.length} streams` : s.error || "No streams")}</span></div>`).join("")}</div>`
        : "") +
      `<p class="modal-status">Tips: try again in a moment, switch the first site in Settings › Sources & picture, or pick another title.</p>` +
      `<div class="modal-actions"><button type="button" class="btn" data-act="find-cancel">Close</button><button type="button" class="btn primary" data-act="find-retry">${icon("refresh")} Try again</button></div>`,
    { kind: "finding", focus: '[data-act="find-retry"]' }
  );
}

async function startPlayback({ item, season = 1, episode = 1, startAt = 0 }) {
  if (!item) return;
  if (player && player.isOpen) return;
  const isTv = item.type === "tv";
  const sNum = isTv ? Number(season) || 1 : 0;
  const eNum = isTv ? Number(episode) || 1 : 0;
  let detailData = null;
  try {
    detailData = await getDetailCached(item.type, item.id);
  } catch {}
  const isAnime = !!item.isAnime || (detailData && Array.isArray(detailData.genres) && detailData.genres.some((g) => g.id === 16) && String(detailData.original_language || "").toLowerCase() === "ja");
  const playItem = { ...item, isAnime };
  const allSeasons = detailData ? seasonsOf(detailData) : [];
  let episodesList = [];
  if (isTv) {
    try {
      episodesList = shapeTmdbEpisodes(await tmdb.season(item.id, sNum));
    } catch {
      episodesList = [];
    }
  }
  const seasonOffset = (s) => (isTv && isAnime && allSeasons.length ? allSeasons.filter((x) => Number(x.number) < Number(s)).reduce((a, x) => a + (Number(x.episodeCount) || 0), 0) : 0);
  const nextSeasonAfter = (s) => (isTv && allSeasons.length ? allSeasons.find((x) => Number(x.number) > Number(s)) || null : null);
  const progressKey = item.key;
  openFinding(playItem, sNum, eNum);
  let result;
  try {
    result = await resolveSources({
      item: playItem,
      season: sNum,
      episode: eNum,
      miruroEpisode: eNum + seasonOffset(sNum),
      onSection: (sec) => updateFinding(sec),
    });
  } catch (e) {
    result = { sections: [], error: (e && e.message) || String(e) };
  }
  if (finding.cancelled || !state.modal || state.modal.kind !== "finding") {
    if (finding.cancelled) return;
  }
  if (!result || !result.best) {
    failFinding(result || {});
    return;
  }
  // The player wants full-format sections; resolver result already has them.
  const epMeta = (episodesList || []).find((e) => Number(e.number) === eNum) || {};
  const nextSeasonObj = nextSeasonAfter(sNum);
  const ctx = {
    item: playItem,
    season: sNum,
    episode: eNum,
    result,
    progressKey,
    startAt: Number(startAt) || 0,
    episodesList,
    nextSeason: nextSeasonObj ? Number(nextSeasonObj.number) : null,
    episodeTitle: epMeta.title || (result.sections && result.sections[0] && result.sections[0].episodeTitle) || "",
    onClose: () => {
      state.modal = null;
      if (["home", "mylist", "detail", "account", "settings", "anime"].includes(state.tab)) render();
      else renderChrome();
    },
  };
  ctx.onEpisode = async (num, seasonOverride) => {
    let n = Number(num);
    let targetSeason = sNum;
    let list = episodesList;
    let offset = seasonOffset(sNum);
    if (seasonOverride != null) {
      targetSeason = Number(seasonOverride);
      try {
        list = shapeTmdbEpisodes(await tmdb.season(item.id, targetSeason));
      } catch {
        list = [];
      }
      n = list.length ? Number(list[0].number) || 1 : 1;
      offset = seasonOffset(targetSeason);
    }
    const r = await resolveSources({ item: playItem, season: targetSeason, episode: n, miruroEpisode: n + offset });
    if (!r.best) throw new Error(`No working source for episode ${n}`);
    const m = (list || []).find((e) => Number(e.number) === n) || {};
    const nsObj = nextSeasonAfter(targetSeason);
    return {
      ...ctx,
      season: targetSeason,
      episode: n,
      startAt: 0,
      result: r,
      episodesList: list,
      nextSeason: nsObj ? Number(nsObj.number) : null,
      episodeTitle: m.title || (r.sections && r.sections[0] && r.sections[0].episodeTitle) || "",
      onEpisode: ctx.onEpisode,
      onClose: ctx.onClose,
    };
  };
  modal.close();
  player.open(ctx);
}

function resumeContinue(key) {
  const rec = store.getProgress(key);
  if (!rec || !rec.item) return;
  const item = rec.item;
  if (item.type === "tv") {
    startPlayback({ item, season: Number(rec.season) || 1, episode: Number(rec.episode) || 1, startAt: rec.nextUp ? 0 : Number(rec.t) || 0 });
  } else {
    startPlayback({ item, season: 0, episode: 0, startAt: rec.nextUp ? 0 : Number(rec.t) || 0 });
  }
}

function openLive({ name, title, url }) {
  if (!player) return;
  const isHls = /\.m3u8(\?|$)/i.test(url) || /m3u8/i.test(url);
  const item = { key: `live:${name}`, source: "live", id: name, type: "live", title: title || name, poster: "", backdrop: "", overview: "Live TV via MeowTV" };
  const stream = { url, kind: isHls ? "hls" : "stream", source: "meowtv", label: "Live", quality: "Live", provider: "MeowTV Live" };
  const section = { id: "meowtv", name: "MeowTV Live", ok: true, streams: [stream], subtitles: [], skip: {}, episodes: [] };
  const result = { item, season: 0, episode: 0, isAnime: false, sections: [section], best: stream, bestSection: section, subtitles: [], skip: {}, miruroAudio: "sub", sdhOnly: false };
  const ctx = {
    item,
    season: 0,
    episode: 0,
    result,
    progressKey: "",
    startAt: 0,
    episodesList: [],
    nextSeason: null,
    episodeTitle: "Live",
    onClose: () => {
      if (state.tab === "live") render();
      else renderChrome();
    },
  };
  ctx.onEpisode = async () => {
    throw new Error("Live channels have no next episode");
  };
  player.open(ctx);
}

// ---------------------------------------------------------------------------
// Modal
// ---------------------------------------------------------------------------

function cancelBusyModal() {
  const m = state.modal;
  if (m && m.kind === "update" && m.busy) {
    try {
      const b = window.YahStreamUpdater || window.ZStreamUpdater;
      if (b && b.cancel) b.cancel();
    } catch {}
  }
}

function syncAppLayers() {
  const appEl = document.getElementById("app");
  if (!appEl) return;
  const covered = !!(state.modal || (player && player.isOpen));
  appEl.inert = covered;
  if (covered) appEl.setAttribute("aria-hidden", "true");
  else appEl.removeAttribute("aria-hidden");
}

const modal = {
  _confirmOk: null,
  _returnFocus: null,
  _label(root, opts = {}) {
    const dialog = root.querySelector(".modal");
    if (!dialog) return;
    if (dialog.hasAttribute("aria-label") || dialog.hasAttribute("aria-labelledby")) return;
    const title = dialog.querySelector(".modal-title");
    if (title) {
      if (!title.id) title.id = "modal-title";
      dialog.setAttribute("aria-labelledby", title.id);
    } else {
      dialog.setAttribute("aria-label", opts.label || "Dialog");
    }
  },
  open(html, opts = {}) {
    if (!state.modal) modal._returnFocus = document.activeElement;
    state.modal = { kind: opts.kind || "generic", busy: !!opts.busy, progressStage: opts.progressStage || "", focus: opts.focus || "", onClose: typeof opts.onClose === "function" ? opts.onClose : null };
    modalRoot.innerHTML = `<div class="modal" role="dialog" aria-modal="true">${html}</div>`;
    modalRoot.hidden = false;
    modalRoot.classList.remove("hidden");
    document.body.classList.add("modal-open");
    modal._label(modalRoot, opts);
    syncAppLayers();
    spatial.setScope(modalRoot.querySelector(".modal"));
    const target = (opts.focus && modalRoot.querySelector(opts.focus)) || modalRoot.querySelector(".modal-actions .btn.primary") || modalRoot.querySelector("button, input, textarea");
    if (target) spatial.focus(target, { instant: true });
  },
  close() {
    const m = state.modal;
    state.modal = null;
    modal._confirmOk = null;
    modalRoot.hidden = true;
    modalRoot.classList.add("hidden");
    modalRoot.innerHTML = "";
    document.body.classList.remove("modal-open");
    spatial.setScope(player && player.isOpen ? player.root : null);
    const opener = modal._returnFocus;
    modal._returnFocus = null;
    syncAppLayers();
    if (m && typeof m.onClose === "function") {
      try {
        m.onClose();
      } catch {}
    }
    if (opener && opener.isConnected && !opener.closest("[hidden]")) {
      spatial.focus(opener, { scroll: false, instant: true });
    } else if (state.tab === "detail" && !(player && player.isOpen)) {
      const play = viewsEl.querySelector('[data-act="detail-play"]');
      if (play) spatial.focus(play, { scroll: false, instant: true });
    }
  },
  confirm({ title, body, okLabel = "OK", cancelLabel = "Cancel", danger = false, onOk }) {
    if (!state.modal) modal._returnFocus = document.activeElement;
    state.modal = { kind: "confirm" };
    modal._confirmOk = onOk || null;
    modalRoot.innerHTML =
      `<div class="modal modal-small" role="dialog" aria-modal="true" aria-label="${esc(title)}"><div class="kicker">Please confirm</div><h2 class="modal-title">${esc(title)}</h2><p class="modal-status">${esc(body)}</p>` +
      `<div class="modal-actions"><button type="button" class="btn" data-act="confirm-cancel">${esc(cancelLabel)}</button><button type="button" class="btn ${danger ? "danger" : "primary"}" data-act="confirm-ok">${esc(okLabel)}</button></div></div>`;
    modalRoot.hidden = false;
    modalRoot.classList.remove("hidden");
    document.body.classList.add("modal-open");
    syncAppLayers();
    spatial.setScope(modalRoot.querySelector(".modal"));
    spatial.focus(modalRoot.querySelector('[data-act="confirm-cancel"]'), { instant: true });
  },
};

// ---------------------------------------------------------------------------
// Router + app object
// ---------------------------------------------------------------------------

function go(tab, opts = {}) {
  const allowed = ["home", "anime", "live", "search", "discover", "mylist", "account", "settings"];
  if (!allowed.includes(tab)) tab = "home";
  state.tab = tab;
  if (tab !== "detail") state.detail = null;
  if (tab !== "search") state.search.token++;
  mainEl.scrollTop = 0;
  spatial.setScope(null);
  renderChrome();
  if (tab === "home") renderHome();
  else if (tab === "anime") renderAnime();
  else if (tab === "live") setView(renderLive(app));
  else if (tab === "search") {
    renderSearchView();
    if (state.search.q.trim().length >= 2) runSearch();
  } else if (tab === "mylist") renderMyList();
  else if (tab === "account") setView(renderAccount(app));
  else if (tab === "settings") setView(renderSettings(app));
  else if (tab === "discover") renderDiscoverPage();
  // Home and Anime render asynchronously and apply the saved scroll/focus after their own render.
  if (tab !== "home" && tab !== "anime") applyPendingRestore();
}

async function render(opts = {}) {
  renderChrome();
  const tok = ++renderToken;
  if (state.tab === "home") await renderHome();
  else if (state.tab === "anime") await loadAnime();
  else if (state.tab === "mylist") renderMyList();
  else if (state.tab === "account") setView(renderAccount(app));
  else if (state.tab === "settings") setView(renderSettings(app));
  else if (state.tab === "live") setView(renderLive(app));
  else if (state.tab === "discover") setView(discoverHtml());
  else if (state.tab === "search") {
    const hadFocus = document.activeElement && document.activeElement.id === "search-input";
    renderSearchView();
    if (!hadFocus && document.activeElement && document.activeElement.id === "search-input") document.activeElement.blur();
  } else if (state.tab === "detail") renderDetail();
  if (tok !== renderToken) return;
  if (opts.focus) {
    const el = viewsEl.querySelector(opts.focus);
    if (el) spatial.focus(el, { instant: true });
  } else if (state.tab !== "detail") {
    applyPendingRestore();
  }
}

const app = {
  state,
  go,
  render,
  openDetail,
  startPlayback,
  openLive,
  modal,
  findItem,
  registerItems,
  async syncNow(opts = {}) {
    const silent = opts.silent !== false;
    let res = null;
    try {
      res = await sync.syncNow({ silent: true });
    } catch (e) {
      res = { ok: false, errors: [(e && e.message) || String(e)] };
    }
    if (!silent) {
      if (res && res.ok) toast(res.partial ? `Synced with some errors: ${(res.errors || []).join(" · ")}` : "Library synced", 3600);
      else if (res && res.errors && res.errors.length) toast(`Sync error: ${res.errors[0]}`, 5000);
      else toast("Connect Catflix or MeowTV to sync your library");
    }
    if (state.tab !== "settings" || true) render();
    return res;
  },
};

// ---------------------------------------------------------------------------
// Data actions
// ---------------------------------------------------------------------------

async function onViewClick(e) {
  const el = e.target.closest("[data-act]");
  if (!el || el.disabled) return;
  const act = el.dataset.act;
  if (!act) return;
  if (await handleAccountAction(act, el, app)) return;
  if (await handleSettingsAction(act, el, app)) return;
  if (await handleLiveAction(act, el, app)) return;

  switch (act) {
    case "nav": {
      const tab = el.dataset.tab;
      if (tab === "search") {
        state.tab = "search";
        go("search");
      } else go(tab);
      break;
    }
    case "nav-home":
      go("home");
      break;
    case "nav-anime":
      go("anime");
      break;
    case "nav-account":
      go("account");
      break;
    case "nav-mylist":
      state.mylistTab = "bookmarks";
      go("mylist");
      break;
    case "nav-mylist-history":
      state.mylistTab = "history";
      go("mylist");
      break;
    case "open": {
      const item = findItem(el.dataset.key);
      if (item) openDetail(item);
      break;
    }
    case "hero-play": {
      const item = findItem(el.dataset.key);
      if (!item) break;
      const saved = store.getProgress(item.key);
      if (item.type === "tv") {
        if (saved && Number(saved.episode) > 0) startPlayback({ item, season: Number(saved.season) || 1, episode: Number(saved.episode), startAt: saved.nextUp ? 0 : Number(saved.t) || 0 });
        else startPlayback({ item, season: 1, episode: 1 });
      } else startPlayback({ item, season: 0, episode: 0, startAt: saved && !saved.nextUp ? Number(saved.t) || 0 : 0 });
      break;
    }
    case "toggle-list": {
      const item = findItem(el.dataset.key);
      if (!item) break;
      const added = store.toggleMyList(item);
      toast(added ? "Added to Bookmarks" : "Removed from Bookmarks");
      if (state.tab === "detail" && state.detail) renderDetail();
      else if (state.tab === "home") render({ focus: `[data-act="toggle-list"][data-key="${item.key}"]` });
      else if (state.tab === "mylist") refreshMyList();
      break;
    }
    case "resume": {
      resumeContinue(el.dataset.key);
      break;
    }
    case "remove-progress": {
      const key = el.dataset.key;
      if (!key) break;
      store.setProgress(key, { done: true });
      toast("Removed from Continue Watching");
      if (state.tab === "home") render({ focus: '.rail-section[data-rail-section="continue"] .card, .rail-section[data-rail-section="continue"] button' });
      else if (state.tab === "mylist") {
        const body = document.getElementById("mylist-body");
        if (body) body.innerHTML = myListBodyHtml();
        renderChrome();
      }
      break;
    }
    case "remove-bookmark": {
      const key = el.dataset.key;
      if (!key) break;
      store.removeFromMyList(key);
      toast("Bookmark removed");
      if (state.tab === "home" || state.tab === "mylist") render();
      break;
    }
    case "remove-history": {
      const hkey = el.dataset.hkey;
      if (!hkey) break;
      store.removeHistory(hkey);
      toast("Removed from history");
      if (state.tab === "home" || state.tab === "mylist") {
        if (state.tab === "mylist") refreshMyList();
        else render();
      }
      break;
    }
    case "sync-now": {
      toast("Syncing…", 1400);
      await app.syncNow({ silent: false });
      break;
    }
    case "mylist-tab": {
      state.mylistTab = el.dataset.tab || "continue";
      renderMyList();
      const tabBtn = viewsEl.querySelector(`[data-act="mylist-tab"][data-tab="${state.mylistTab}"]`);
      if (tabBtn) spatial.focus(tabBtn, { instant: true });
      break;
    }
    case "rail-scroll": {
      const rail = viewsEl.querySelector(`.rail[data-rail="${el.dataset.rail}"]`);
      if (rail) {
        const dir = Number(el.dataset.dir) || 1;
        rail.scrollBy({ left: dir * Math.max(240, rail.clientWidth * 0.7), behavior: "smooth" });
      }
      break;
    }
    // Search
    case "search-filter": {
      state.search.filter = el.dataset.filter || "all";
      $$(".search-view .chips .chip").forEach((c) => c.classList.toggle("active", c.dataset.filter === state.search.filter));
      renderSearchResults();
      spatial.focus(el, { instant: true });
      break;
    }
    case "search-clear": {
      state.search.q = "";
      state.search.results = [];
      const inp = document.getElementById("search-input");
      if (inp) {
        inp.value = "";
        inp.focus();
      }
      const clr = document.getElementById("search-clear");
      if (clr) clr.classList.add("hidden");
      renderSearchResults();
      break;
    }
    case "recent-search": {
      const q = el.dataset.q || "";
      state.search.q = q;
      const inp = document.getElementById("search-input");
      if (inp) inp.value = q;
      const clr = document.getElementById("search-clear");
      if (clr) clr.classList.remove("hidden");
      runSearch();
      break;
    }
    case "recent-clear": {
      state.search.recent = [];
      saveJSON(SEARCH_RECENT_KEY, []);
      renderSearchResults();
      break;
    }
    case "retry-search":
      runSearch();
      break;
    // Anime
    case "anime-filter": {
      state.anime.filter = el.dataset.filter || "popular";
      renderAnime();
      break;
    }
    case "retry-anime":
      loadAnime();
      break;
    case "retry-home":
      railCache.clear();
      state.home.error = "";
      renderHome({ focus: '[data-act="hero-play"], [data-act="retry-home"], .home-head .btn, .card' });
      break;
    // Detail
    case "detail-back":
      detailBack();
      break;
    case "detail-retry": {
      const item = state.detail && state.detail.item;
      if (item) openDetail(item);
      break;
    }
    case "detail-play": {
      const d = state.detail;
      if (!d || !d.item) break;
      const t = detailPlayTarget(d);
      startPlayback({ item: d.item, season: t.season, episode: t.episode, startAt: t.startAt });
      break;
    }
    case "season": {
      const d = state.detail;
      if (!d) break;
      await loadDetailSeason(Number(el.dataset.season), d.token);
      break;
    }
    case "season-retry": {
      const d = state.detail;
      if (d) loadDetailSeason(d.season, d.token);
      break;
    }
    case "more-episodes": {
      const d = state.detail;
      if (!d) break;
      d.epShown = (d.epShown || 24) + 24;
      renderDetail();
      const rows = $$(".detail-view .ep-row");
      const target = rows[Math.max(0, d.epShown - 24)] || viewsEl.querySelector('[data-act="more-episodes"]');
      if (target) spatial.focus(target, { instant: true });
      break;
    }
    case "episode": {
      const d = state.detail;
      if (!d || !d.item) break;
      startPlayback({ item: d.item, season: Number(el.dataset.season) || 1, episode: Number(el.dataset.episode) || 1, startAt: 0 });
      break;
    }
    case "genre-browse": {
      const item = state.detail && state.detail.item;
      const type = item && item.isAnime ? "anime" : item && item.type === "tv" ? "tv" : "movie";
      openDiscover({ type, genre: Number(el.dataset.genreId) || 0, reset: true });
      break;
    }
    case "person-open": {
      openPerson(el.dataset.person, el.dataset.name || "");
      break;
    }
    // Discover
    case "discover-type": {
      const t = el.dataset.value || "movie";
      const d = state.discover;
      if (t !== d.type) {
        d.type = DISCOVER_TYPES.some((x) => x.id === t) ? t : "movie";
        d.genre = 0;
        renderDiscoverPage();
      }
      break;
    }
    case "discover-sort": {
      state.discover.sort = el.dataset.value || "popular";
      loadDiscover({ focus: `[data-act="discover-sort"][data-value="${state.discover.sort}"]` });
      break;
    }
    case "discover-genre": {
      state.discover.genre = Number(el.dataset.value) || 0;
      loadDiscover({ focus: `[data-act="discover-genre"][data-value="${state.discover.genre}"]` });
      break;
    }
    case "discover-year": {
      state.discover.year = el.dataset.value || "";
      loadDiscover({ focus: `[data-act="discover-year"][data-value="${state.discover.year}"]` });
      break;
    }
    case "discover-rating": {
      state.discover.rating = el.dataset.value || "";
      loadDiscover({ focus: `[data-act="discover-rating"][data-value="${state.discover.rating}"]` });
      break;
    }
    case "discover-reset": {
      const d = state.discover;
      d.type = "movie";
      d.genre = 0;
      d.year = "";
      d.rating = "";
      d.sort = "popular";
      renderDiscoverPage();
      break;
    }
    case "discover-retry":
      loadDiscover();
      break;
    case "discover-more":
      if (!state.discover.loading) loadDiscover({ append: true, focus: '[data-act="discover-more"]' });
      break;
    default:
      break;
  }
}

function $$(sel, root = document) {
  return Array.from(root.querySelectorAll(sel));
}

async function onModalClick(e) {
  const el = e.target.closest("[data-act]");
  if (!el || el.disabled) return;
  const act = el.dataset.act;
  if (await handleModalAction(act, el, app)) return;
  if (await handleLiveAction(act, el, app)) return;
  if (act === "confirm-cancel") {
    modal.close();
  } else if (act === "confirm-ok") {
    const fn = modal._confirmOk;
    modal._confirmOk = null;
    modal.close();
    if (typeof fn === "function") await fn();
  } else if (act === "find-cancel") {
    finding.cancelled = true;
    modal.close();
  } else if (act === "find-retry") {
    const fn = finding.retry;
    modal.close();
    if (fn) fn();
  } else if (act === "person-title") {
    const type = el.dataset.personType === "tv" ? "tv" : "movie";
    const year = el.dataset.year || "";
    const raw = {
      id: Number(el.dataset.creditId),
      media_type: type,
      title: el.dataset.title || "Untitled",
      name: el.dataset.title || "Untitled",
      poster_path: el.dataset.poster || "",
      vote_average: Number(el.dataset.rating) || 0,
      release_date: type === "movie" && year ? `${year}-01-01` : "",
      first_air_date: type === "tv" && year ? `${year}-01-01` : "",
    };
    const item = normalizeItem(raw, type);
    if (!item) return;
    modal.close();
    openDetail(item);
  }
}

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------

function bindEvents() {
  topbarEl.addEventListener("click", (e) => {
    const el = e.target.closest("[data-act]");
    if (!el) return;
    if (el.dataset.act === "nav") go(el.dataset.tab);
  });
  bottomnavEl.addEventListener("click", (e) => {
    const el = e.target.closest("[data-act]");
    if (!el) return;
    if (el.dataset.act === "nav") go(el.dataset.tab);
  });
  viewsEl.addEventListener("click", onViewClick);
  viewsEl.addEventListener(
    "scroll",
    (e) => {
      const r = e.target;
      if (r && r.classList && r.classList.contains("rail")) updateRailNav(r.closest(".rail-wrap"));
    },
    true
  );
  window.addEventListener("resize", () => requestAnimationFrame(updateRailNavs));
  modalRoot.addEventListener("click", onModalClick);
  modalRoot.addEventListener("keydown", (e) => {
    // Keep keyboard / switch-control Tab focus inside the open dialog.
    if (e.key !== "Tab" || !state.modal) return;
    const list = spatial.focusables(modalRoot);
    if (!list.length) return;
    const first = list[0];
    const last = list[list.length - 1];
    const ae = document.activeElement;
    if (e.shiftKey) {
      if (ae === first || !modalRoot.contains(ae)) {
        e.preventDefault();
        spatial.focus(last, { instant: true, scroll: false });
      }
    } else if (ae === last || !modalRoot.contains(ae)) {
      e.preventDefault();
      spatial.focus(first, { instant: true, scroll: false });
    }
  });
  window.addEventListener("ys-layer-change", syncAppLayers);

  viewsEl.addEventListener("input", (e) => {
    const t = e.target;
    if (!t) return;
    if (t.id === "search-input") {
      state.search.q = t.value;
      const clr = document.getElementById("search-clear");
      if (clr) clr.classList.toggle("hidden", !t.value);
      scheduleSearch();
      return;
    }
    if (t.id === "live-q") {
      const lv = state.live;
      if (lv) lv.q = t.value;
      const pos = t.selectionStart;
      setView(renderLive(app));
      const inp = document.getElementById("live-q");
      if (inp) {
        inp.focus({ preventScroll: true });
        try {
          inp.setSelectionRange(pos, pos);
        } catch {}
      }
      return;
    }
    if (t.matches && t.matches("[data-setting-range]")) {
      handleSettingRange(t.dataset.settingRange, t.value, false, app);
    }
  });
  viewsEl.addEventListener("change", (e) => {
    const t = e.target;
    if (t && t.matches && t.matches("[data-setting-range]")) {
      handleSettingRange(t.dataset.settingRange, t.value, true, app);
    }
  });
  viewsEl.addEventListener("keydown", (e) => {
    if (e.target && e.target.id === "search-input" && e.key === "Enter") {
      e.preventDefault();
      e.stopPropagation();
      clearTimeout(searchTimer);
      runSearch();
    }
  });

  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape" || e.key === "BrowserBack") {
      if (player && player.isOpen) return;
      if (state.modal) {
        e.preventDefault();
        cancelBusyModal();
        modal.close();
      } else if (state.tab === "detail") {
        e.preventDefault();
        detailBack();
      }
    }
  });

  window.__onBack = () => {
    if (player && player.isOpen) return player.handleBack();
    if (state.modal) {
      if (state.modal.kind === "finding") finding.cancelled = true;
      cancelBusyModal();
      modal.close();
      return true;
    }
    if (state.tab === "detail") {
      detailBack();
      return true;
    }
    if (state.tab !== "home") {
      go("home");
      return true;
    }
    return false;
  };

  // Keep the background view in step with store changes (bookmark toggles, sync merges).
  let storeTimer = 0;
  store.on((evt) => {
    if (!evt || evt.type === "scope" || evt.type === "replaced") return;
    if (player && player.isOpen) return;
    clearTimeout(storeTimer);
    storeTimer = setTimeout(() => {
      if (player && player.isOpen) return;
      if (state.tab === "mylist") refreshMyList();
      else if (state.tab === "home" && !state.modal) {
        const sec = viewsEl.querySelector(".rail-section");
        if (sec) {
          // Re-render home without stealing focus.
          const active = document.activeElement;
          const key = active && active.dataset ? active.dataset.key : "";
          renderHome().then(() => {
            if (key) {
              const back = viewsEl.querySelector(`[data-key="${key}"]`);
              if (back) spatial.focus(back, { scroll: false });
            }
          });
        }
      }
    }, 450);
  });

  account.onChange(() => renderChrome());
  sync.onStatus(() => {
    if (state.tab === "mylist") refreshMyList();
    const st = sync.status;
    if (state.tab === "account" && st && st.state !== "syncing") {
      const node = viewsEl.querySelector(".mylist-sync-text");
      void node;
    }
  });
}

function detectTv() {
  try {
    const bridge = window.YahStreamDevice || window.ZStreamDevice;
    if (bridge && typeof bridge.isTelevision === "function") return !!bridge.isTelevision();
  } catch {}
  return false;
}

function boot() {
  document.documentElement.classList.toggle("tv", detectTv());
  applyTheme();
  applySubtitleStyle();
  spatial.init();
  account.load();
  store.switchScope(account.scopeId());
  sync.init();
  player = new Player();
  syncAppLayers();
  initUpdates(app);
  bindEvents();
  go("home");

  // Quiet update check at launch (native app only).
  setTimeout(() => {
    try {
      if (window.YahStreamUpdater || window.ZStreamUpdater) checkUpdates(app, { quiet: true });
    } catch {}
  }, 3000);

  // Verify saved sign-ins and load the active profile's account data.
  const active = account.active();
  if (active && (active.services.catflix || active.services.meowtv)) {
    account
      .restore()
      .then((r) => {
        if (r && r.expired) {
          toast("A sign-in expired. Connect that account again.", 4500);
          renderChrome();
          if (state.tab === "account") render();
        }
        if (account.loggedIn) {
          sync
            .syncNow({ silent: true })
            .then(() => {
              if (state.tab === "home" || state.tab === "mylist") render();
              else renderChrome();
            })
            .catch(() => {});
        } else sync.reset();
      })
      .catch(() => {});
  }
}

// Expose a small debug surface for tests.
window.__ys = {
  state,
  app,
  player: () => player,
  store,
  account,
  sync,
  go,
  openDetail,
  startPlayback,
  version: APP_VERSION,
  isTv: detectTv(),
};

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
else boot();
