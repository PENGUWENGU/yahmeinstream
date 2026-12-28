// ZStream UI controller: sidebar tabs, catalog rails, search, My List,
// settings, detail pages, source-finding modal, playback start / resume.
import {
  $,
  esc,
  toast,
  store,
  APP_VERSION,
  DEFAULT_UPDATE_URL,
  icon,
  placeholderPoster,
  applyTheme,
  applySubtitleStyle,
  THEMES,
  ACCENTS,
  CARD_SIZES,
  UPSCALER_MODES,
  SPATIAL_MODES,
  SUB_SIZE_STEPS,
  SUB_BG_STEPS,
  SUB_LANG_STATES,
  SUB_LANG_NAMES,
  SWITCH_WHEN_STEPS,
  SPEED_STEPS,
  QUALITY_PREFS,
  CARD_STYLES,
  SUB_COLORS,
  SUB_DELAY_STEPS,
  SOURCE_FIRST_ANIME,
  SOURCE_FIRST_TV,
  SITE_NAMES,
  animeOrder,
  tvOrder,
  optionName,
  subBgLabel,
  subDelayLabel,
  subColorName,
} from "./core.js";
import { tmdb, normalizeItem, normalizeList, seasonsOf, img } from "./tmdb.js";
import { miruroSearch, miruroEpisodes } from "./miruro.js";
import { resolveSources, sourcePlan } from "./resolver.js";
import { spatial } from "./spatial.js";
import { Player } from "./player.js";
import { account, PROFILE_ICONS, PROFILE_COLORS, profileIconMarkup } from "./account.js";
import { sync } from "./sync.js";
import { httpRequest } from "./api.js";

const viewsEl = $("#views");
const sidebarEl = $("#topbar");
const mainEl = $("#main");
const modalRoot = $("#modal-root");

const EP_CHUNK = 100;

const TABS = [
  { id: "home", name: "Home", icon: "home" },
  { id: "anime", name: "Anime", icon: "anime" },
  { id: "search", name: "Search", icon: "search" },
  { id: "mylist", name: "My List", icon: "list" },
  { id: "account", name: "Account", icon: "user" },
];

const CATALOG = {
  home: [
    { title: "New & Recommended", load: () => tmdb.nowPlaying(), carousel: true },
    { title: "Trending This Week", load: () => tmdb.trending() },
    { title: "Popular Movies", load: () => tmdb.popularMovies() },
    { title: "Popular TV Shows", load: () => tmdb.popularTv() },
    { title: "Top Rated Movies", load: () => tmdb.topRatedMovies() },
    { title: "Top Rated TV Shows", load: () => tmdb.topRatedTv() },
  ],
  anime: [
    { title: "Popular Anime", load: () => tmdb.animeTv() },
    { title: "Top Rated Anime", load: () => tmdb.animeTop() },
    { title: "Anime Movies", load: () => tmdb.animeMovies() },
  ],
};

const state = {
  tab: "home",
  detail: null,
  modal: null,
  settingOpen: null,
  settingsTab: "appearance",
  historyFilter: "all",
  historySort: "new",
  historyReturn: "mylist",
  historyQuery: "",
  account: null,
  catalog: null, // { kind, heroes, heroIdx, rails }
  search: { query: "", results: null, tmdb: [], miruro: [], loading: false },
  searchType: "all", // all | movie | tv | anime
  profilePick: false,
  profileEdit: null,
  settingsReturn: "home",
  elKeyDraft: null,
  updateAvailable: null,
  updateAfterSource: false,
  updateNotifiedCode: 0,
};

const itemIndex = new Map(); // key -> normalized item (or Miruro item)
const railCache = new Map(); // "home" | "anime" -> {pool, rails, done, promise, listeners}
let detailToken = 0;
let heroTimer = 0;
let updateCheckSeq = 0;
let activeUpdate = null;

spatial.init();
const player = new Player();
account.load();
store.switchScope(account.scopeId());
sync.init();
account.onChange(onAccountChange);
sync.onStatus(() => {
  renderSyncChip();
  if (state.tab === "account" && !state.profilePick && !(state.account && state.account.busy) && !state.modal) showAccount();
});

// ---------------------------------------------------------------------------
// Small rendering helpers
// ---------------------------------------------------------------------------

function setView(html) {
  viewsEl.innerHTML = html;
}

function focal(el) {
  if (el) spatial.focus(el, { instant: true });
}

function focusTabFirst() {
  focal(viewsEl.querySelector("[data-autofocus]") || viewsEl.querySelector(".hero .btn.primary") || viewsEl.querySelector("button"));
}

/** Short episode label: Miruro counts episodes, TMDB uses season and episode. */
function epLabel(item, season, episode) {
  const n = Number(episode) || 1;
  if (item && item.source === "miruro") return `Episode ${n}`;
  return `S${Number(season) || 1} E${n}`;
}

function kindOfItem(item) {
  if (!item) return "movie";
  return item.isAnime ? "anime" : item.type === "tv" ? "tv" : "movie";
}

function renderSyncChip() {
  const el = document.getElementById("sync-chip");
  if (!el) return;
  const st = sync.status || {};
  const p = account.active();
  const connected = !!(p && (p.services.catflix || p.services.meowtv));
  if (!connected) {
    el.hidden = true;
    el.classList.add("hidden");
    return;
  }
  el.hidden = false;
  el.classList.remove("hidden");
  const map = {
    syncing: ["syncing", "Syncing…"],
    ok: ["ok", "Synced"],
    error: ["err", "Sync issue"],
    idle: ["idle", "Not synced"],
  };
  const [cls, label] = map[st.state] || map.idle;
  el.className = `sync-chip ${cls}`;
  el.innerHTML = `<i></i><span>${label}</span>`;
  el.title = st.error || "Bookmarks, progress and history are synced with your connected accounts";
}

function updateGearBadge() {
  const el = document.getElementById("gear-btn");
  if (!el) return;
  el.classList.toggle("has-dot", !!state.updateAvailable);
  el.title = state.updateAvailable ? `Settings · ZStream ${state.updateAvailable.versionName || "update"} is ready` : "Settings";
}

function timeAgo(ts) {
  const sec = Math.max(0, Math.floor((Date.now() - (Number(ts) || 0)) / 1000));
  if (sec < 60) return "just now";
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min} min ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr} hr ago`;
  const days = Math.floor(hr / 24);
  if (days < 7) return `${days} day${days === 1 ? "" : "s"} ago`;
  return new Date(Number(ts)).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

function posterSrc(item) {
  return item.poster || placeholderPoster(item.title);
}

function cardHtml(item, opts = {}) {
  itemIndex.set(item.key, item);
  const pct = opts.progress != null ? Math.max(0, Math.min(1, opts.progress)) : null;
  const badge = item.isAnime ? "Anime" : item.type === "tv" ? "TV" : "";
  return (
    `<button class="card${opts.cls ? ` ${opts.cls}` : ""}" type="button" data-act="${esc(opts.act || "open-item")}" data-key="${esc(item.key)}"${opts.first ? " data-autofocus" : ""}>` +
    `<span class="card-art"><img loading="lazy" decoding="async" src="${esc(posterSrc(item))}" data-fallback="${esc(item.title)}" alt="">` +
    `${badge ? `<span class="card-badge">${badge}</span>` : ""}` +
    `${item.rating ? `<span class="card-rating">★ ${esc(item.rating)}</span>` : ""}` +
    `${opts.act === "continue" ? `<span class="card-play">${icon("play")}</span>` : ""}` +
    (pct != null ? `<span class="card-progress"><i style="width:${Math.round(pct * 100)}%"></i></span>` : "") +
    `</span>` +
    `<span class="card-title">${esc(item.title)}</span>` +
    (opts.sub ? `<span class="card-sub">${esc(opts.sub)}</span>` : "") +
    `</button>`
  );
}

function continueCards(first = false) {
  return store
    .continueList()
    .map((rec, i) => {
      const item = rec.item;
      if (!item || !item.key) return "";
      itemIndex.set(item.key, item);
      const pct = !rec.nextUp && rec.d > 0 ? Math.max(0, Math.min(1, rec.t / rec.d)) : 0;
      const pctLabel = pct <= 0 ? "" : pct < 0.01 ? " · <1%" : ` · ${Math.round(pct * 100)}%`;
      const baseLabel = item.type === "tv" ? epLabel(item, rec.season, rec.episode) : "Movie";
      const sub = rec.nextUp ? `${baseLabel} · Next up` : baseLabel + pctLabel;
      const barPct = pct > 0 ? Math.max(0.02, pct) : 0;
      return cardHtml(item, { act: "continue", progress: pct > 0 ? barPct : undefined, sub, first: first && i === 0 });
    })
    .filter(Boolean);
}

function continueRailHtml() {
  const cards = continueCards();
  if (!cards.length) return "";
  return (
    `<section class="rail"><h2 class="rail-title"><span class="rail-idx live">${icon("play")}</span>Continue Watching</h2>` +
    `<div class="rail-row">${cards.join("")}</div></section>`
  );
}

function railHtml(rail, i) {
  const n = String(i + 1).padStart(2, "0");
  return (
    `<section class="rail"><h2 class="rail-title"><span class="rail-idx">${n}</span>${esc(rail.title)}</h2>` +
    `<div class="rail-row">${rail.items.map((it) => cardHtml(it)).join("")}</div></section>`
  );
}

/** Wide landscape card for the "New & Recommended" carousel. */
function carouselCardHtml(item) {
  itemIndex.set(item.key, item);
  const art = item.backdrop || item.poster || placeholderPoster(item.title);
  const meta = [item.year, item.rating ? `★ ${item.rating}` : "", item.type === "tv" ? "TV" : "Movie"].filter(Boolean).join(" · ");
  return (
    `<button class="card wide-card" type="button" data-act="open-item" data-key="${esc(item.key)}">` +
    `<span class="wide-art"><img loading="lazy" decoding="async" src="${esc(art)}" data-fallback="${esc(item.title)}" alt="">` +
    `<span class="wide-shade" aria-hidden="true"></span>` +
    `<span class="wide-info"><span class="wide-kicker">${esc(meta)}</span><span class="wide-title">${esc(item.title)}</span><span class="wide-cta">${icon("play")} Details</span></span>` +
    `</span></button>`
  );
}

function carouselRailHtml(rail, i) {
  return (
    `<section class="rail carousel-rail"><h2 class="rail-title"><span class="rail-idx live">${icon("film")}</span>${esc(rail.title)}` +
    `<span class="carousel-nav"><button class="carousel-arrow" type="button" data-act="carousel-go" data-dir="-1" data-rail="${i}" aria-label="Scroll left">${icon("back")}</button>` +
    `<button class="carousel-arrow flip" type="button" data-act="carousel-go" data-dir="1" data-rail="${i}" aria-label="Scroll right">${icon("back")}</button></span></h2>` +
    `<div class="rail-row carousel-row" data-carousel="${i}">${rail.items.map((it) => carouselCardHtml(it)).join("")}</div></section>`
  );
}

function railSectionHtml(rail, i) {
  return rail.carousel ? carouselRailHtml(rail, i) : railHtml(rail, i);
}

/** Remember the hero slide per tab, so Back from a detail page returns to the same slide. */
const heroPos = { home: 0, anime: 0 };

/** Up to five featured titles for the hero (needs a backdrop and a summary). */
function heroSlides(pool) {
  const seen = new Set();
  const out = [];
  for (const it of pool || []) {
    if (!it || !it.backdrop || !it.overview || seen.has(it.key)) continue;
    seen.add(it.key);
    out.push(it);
    if (out.length >= 5) break;
  }
  if (!out.length) {
    for (const it of pool || []) {
      if (it && it.backdrop) return [it];
    }
  }
  return out;
}

function heroInfoHtml(item, idx) {
  itemIndex.set(item.key, item);
  const typeLabel = item.isAnime ? "Anime" : item.type === "tv" ? "TV Series" : "Movie";
  const kicker = item.isAnime ? "Anime spotlight" : "Featured today";
  const chips = [];
  if (item.year) chips.push(`<span class="hchip">${esc(item.year)}</span>`);
  if (item.rating) chips.push(`<span class="hchip"><b>★</b> ${esc(item.rating)}</span>`);
  chips.push(item.isAnime ? `<span class="hchip accent">Anime</span>` : `<span class="hchip">${esc(typeLabel)}</span>`);
  const inList = store.inMyList(item.key);
  return (
    `<div class="kicker">${esc(kicker)}</div>` +
    `<h1>${esc(item.title)}</h1>` +
    `<div class="hero-chips">${chips.join("")}</div>` +
    (item.overview ? `<p class="overview">${esc(item.overview)}</p>` : "") +
    `<div class="hero-actions">` +
    `<button class="btn primary big" type="button" data-act="hero-play" data-key="${esc(item.key)}"${idx === 0 ? " data-autofocus" : ""}>${icon("play")} Play</button>` +
    `<button class="btn glass" type="button" data-act="open-item" data-key="${esc(item.key)}">${icon("info")} More Info</button>` +
    `<button class="btn glass" type="button" data-act="hero-list" data-key="${esc(item.key)}">${icon(inList ? "check" : "plus")} ${inList ? "In My List" : "My List"}</button>` +
    `</div>`
  );
}

function heroHtml(kind) {
  const cat = state.catalog;
  const slides = (cat && cat.heroes) || [];
  const idx = Math.max(0, Math.min(slides.length - 1, (cat && cat.heroIdx) || 0));
  const item = slides[idx];
  if (!item) return "";
  const bg = item.backdrop || item.poster || "";
  const total = slides.length;
  const pager =
    total > 1
      ? `<div class="hero-pager">` +
        `<button class="hero-arrow" type="button" data-act="hero-go" data-dir="-1" aria-label="Previous featured title">${icon("back")}</button>` +
        `<span class="hero-dots" aria-hidden="true">${slides.map((_, i) => `<i${i === idx ? ' class="on"' : ""}></i>`).join("")}</span>` +
        `<button class="hero-arrow flip" type="button" data-act="hero-go" data-dir="1" aria-label="Next featured title">${icon("back")}</button>` +
        `</div>`
      : "";
  return (
    `<section class="hero" data-hero data-kind="${esc(kind)}"${bg ? ` style="--bg-img:url('${esc(bg)}')"` : ""}>` +
    `<div class="hero-info">${heroInfoHtml(item, idx)}</div>` +
    pager +
    `</section>`
  );
}

/** Repaint the hero after a slide change or a My List toggle. */
function paintHero() {
  const kind = state.tab;
  const old = viewsEl.querySelector(".hero");
  if (!old || !state.catalog || state.catalog.kind !== kind) return;
  const tmp = document.createElement("div");
  tmp.innerHTML = heroHtml(kind);
  const fresh = tmp.firstElementChild;
  if (fresh) old.replaceWith(fresh);
}

function changeHero(dir) {
  const cat = state.catalog;
  if (!cat || !cat.heroes || cat.heroes.length < 2) return;
  cat.heroIdx = (cat.heroIdx + dir + cat.heroes.length) % cat.heroes.length;
  heroPos[cat.kind] = cat.heroIdx;
  paintHero();
  focal(viewsEl.querySelector(`[data-act="hero-go"][data-dir="${dir}"]`));
}

function stopHeroTimer() {
  if (heroTimer) {
    clearInterval(heroTimer);
    heroTimer = 0;
  }
}

function startHeroTimer(kind) {
  stopHeroTimer();
  heroTimer = setInterval(() => {
    const cat = state.catalog;
    if (!cat || cat.kind !== kind || state.tab !== kind || state.detail || state.modal || player.isOpen) return;
    if (document.visibilityState !== "visible" || !cat.heroes || cat.heroes.length < 2) return;
    const hero = viewsEl.querySelector(".hero");
    const ae = document.activeElement;
    if (!hero || (ae && hero.contains(ae))) return;
    cat.heroIdx = (cat.heroIdx + 1) % cat.heroes.length;
    heroPos[cat.kind] = cat.heroIdx;
    paintHero();
  }, 9000);
}

function errorView(title, err, tabToRetry) {
  return (
    `<section class="view pad"><div class="empty-state">` +
    `<h2>${esc(title)}</h2><p class="note">${esc((err && err.message) || err || "Unknown error")}</p>` +
    `<div class="row"><button class="btn primary" data-act="retry-tab" data-tab="${esc(tabToRetry)}">Try Again</button></div>` +
    `</div></section>`
  );
}

// ---------------------------------------------------------------------------
// Sidebar / tabs
// ---------------------------------------------------------------------------

function renderSidebar() {
  const p = account.active();
  const who = p
    ? `<button class="top-user${state.tab === "account" ? " active" : ""}" type="button" data-act="profile-switch-open" aria-label="Switch profile: ${esc(p.name)}">${avatarHtml(p, 32, 18)}<span class="top-user-name">${esc(p.name)}</span></button>`
    : `<button class="top-signin" type="button" data-tab="account" aria-label="Sign in">${icon("user")}<span>Sign in</span></button>`;
  sidebarEl.innerHTML =
    `<button class="logo" type="button" data-tab="home" aria-label="ZStream home"><span class="logo-mark">Z</span><span class="logo-word">ZStream</span></button>` +
    `<nav class="nav-pill" aria-label="Main">` +
    TABS.map(
      (t) =>
        `<button class="nav-btn${state.tab === t.id ? " active" : ""}" type="button" data-tab="${t.id}">${icon(t.icon)}<span>${t.name}</span></button>`
    ).join("") +
    `</nav>` +
    `<div class="top-right"><span class="sync-chip hidden" id="sync-chip" hidden></span>${who}` +
    `<button class="icon-btn gear-btn${state.updateAvailable ? " has-dot" : ""}" id="gear-btn" type="button" data-act="open-settings" aria-label="Settings" title="Settings">${icon("settings")}</button></div>`;
  renderSyncChip();
}

sidebarEl.addEventListener("click", (e) => {
  const a = e.target.closest("[data-act]");
  if (a) {
    onActionClick(e);
    return;
  }
  const b = e.target.closest("[data-tab]");
  if (!b) return;
  switchTab(b.dataset.tab);
});

function switchTab(tab) {
  if (!TABS.some((t) => t.id === tab) && tab !== "settings") tab = "home";
  if (state.profilePick) {
    state.profilePick = false;
    document.body.classList.remove("picking");
  }
  detailToken++;
  stopHeroTimer();
  state.detail = null;
  if (tab !== "settings") state.settingOpen = null;
  state.tab = tab;
  renderSidebar();
  mainEl.scrollTop = 0;
  if (tab === "home") showHome();
  else if (tab === "anime") showAnime();
  else if (tab === "search") showSearch();
  else if (tab === "mylist") showMyList();
  else if (tab === "account") showAccount();
  else showSettings();
}

// ---------------------------------------------------------------------------
// Catalog (Home / Anime)
// ---------------------------------------------------------------------------

/**
 * Load a catalog once. Each rail is reported through onRail as soon as it
 * arrives, so the page paints after the first list instead of waiting for all.
 */
function loadCatalog(kind, onRail) {
  let entry = railCache.get(kind);
  if (!entry) {
    entry = { pool: [], rails: [], done: false, listeners: new Set() };
    railCache.set(kind, entry);
    const defs = CATALOG[kind] || [];
    entry.promise = Promise.all(
      defs.map((d, idx) =>
        Promise.resolve()
          .then(() => d.load())
          .then((r) => {
            const items = normalizeList(r);
            if (!items.length) return;
            entry.rails.push({ idx, rail: { title: d.title, items, carousel: !!d.carousel } });
            for (const it of items) entry.pool.push(it);
            for (const fn of entry.listeners) {
              try {
                fn();
              } catch {}
            }
          })
          .catch(() => {})
      )
    ).then(() => {
      entry.rails.sort((a, b) => a.idx - b.idx);
      entry.rails = entry.rails.map((x) => x.rail);
      entry.done = true;
      return entry;
    });
  }
  if (!entry.done && onRail) entry.listeners.add(onRail);
  return entry.promise;
}

/** Paint the hero + Continue Watching + rails from the catalog cache. */
function renderCatalog(kind, opts = {}) {
  const entry = railCache.get(kind);
  if (!entry) return;
  const rails = (entry.rails || []).map((x) => x.rail || x);
  const prev = state.catalog && state.catalog.kind === kind && state.catalog.heroes ? state.catalog.heroes : null;
  const keepKey = (state.catalog && state.catalog._keepHero) || (prev && prev[state.catalog.heroIdx || 0] ? prev[state.catalog.heroIdx || 0].key : null);
  const heroes = heroSlides(entry.pool);
  let heroIdx = Math.min(heroPos[kind] || 0, Math.max(0, heroes.length - 1));
  if (keepKey) {
    const at = heroes.findIndex((h) => h.key === keepKey);
    if (at >= 0) heroIdx = at;
  }
  heroPos[kind] = heroIdx;
  state.catalog = { kind, heroes, heroIdx, rails };
  const scroll = mainEl.scrollTop;
  setView(
    heroHtml(kind) +
      continueRailHtml() +
      rails.map((r, i) => railSectionHtml(r, i)).join("") +
      `<div class="footer-space"></div>`
  );
  mainEl.scrollTop = scroll;
  if (opts.focus) {
    focusTabFirst();
    startHeroTimer(kind);
  }
}

async function showCatalog(kind) {
  state.tab = kind;
  stopHeroTimer();
  const cached = railCache.get(kind);
  if (cached && cached.done) {
    state.catalog = { kind, heroes: [], heroIdx: heroPos[kind] || 0, rails: [], _keepHero: cached.pool.length ? null : null };
    renderCatalog(kind, { focus: false });
    focusTabFirst();
    startHeroTimer(kind);
    return;
  }
  setView(`<div class="loading-view"><div class="spinner"></div><p>Loading catalog…</p></div>`);
  let painted = false;
  let timer = 0;
  const onRail = () => {
    if (state.tab !== kind || state.detail || state.modal || state.profilePick) return;
    if (!painted) {
      painted = true;
      state.catalog = { kind, heroes: [], heroIdx: heroPos[kind] || 0, rails: [] };
      renderCatalog(kind, { focus: true });
      return;
    }
    if (timer) return;
    timer = setTimeout(() => {
      timer = 0;
      if (state.tab === kind && !state.detail && !state.modal && !state.profilePick) renderCatalog(kind, { focus: false });
    }, 110);
  };
  try {
    const entry = await loadCatalog(kind, onRail);
    if (state.tab !== kind || state.detail || state.profilePick) return;
    if (timer) {
      clearTimeout(timer);
      timer = 0;
    }
    if (!entry.rails.length) {
      setView(
        `<section class="view pad"><div class="empty-state"><h2>Nothing to show right now</h2><p class="note">The catalog did not answer. Check your connection and try again.</p><div class="row"><button class="btn primary" data-act="retry-tab" data-tab="${esc(kind)}">Try Again</button></div></div></section>`
      );
      return;
    }
    if (!painted) {
      state.catalog = { kind, heroes: [], heroIdx: heroPos[kind] || 0, rails: [] };
      renderCatalog(kind, { focus: true });
    } else {
      renderCatalog(kind, { focus: false });
    }
  } catch (e) {
    if (state.tab === kind) setView(errorView("Could not load the catalog", e, kind));
  }
}
const showHome = () => showCatalog("home");
const showAnime = () => showCatalog("anime");

// ---------------------------------------------------------------------------
// Account sync glue
// ---------------------------------------------------------------------------

/** Repaint the visible view after account data arrives (no work while playing). */
function refreshAfterSync() {
  renderSidebar();
  if (player.isOpen || state.modal || state.profilePick || state.detail) return;
  if (state.tab === "account") {
    if (!(state.account && state.account.busy)) showAccount();
  } else if (state.tab === "mylist") showMyList();
  else if (state.tab === "history") showHistory();
  else if (state.tab === "home" || state.tab === "anime") {
    const c = railCache.get(state.tab);
    if (c && c.done) renderCatalog(state.tab, { focus: false });
  }
}

let syncRunToken = 0;
async function runAccountSync(opts = {}) {
  const token = ++syncRunToken;
  const res = await sync.syncNow({ silent: opts.silent !== false });
  if (token !== syncRunToken) return res;
  renderSidebar();
  updateGearBadge();
  if (!opts.noRefresh) refreshAfterSync();
  return res;
}

/** Verify the saved sign-ins of the active profile, then load its account data. */
async function bootActiveProfile() {
  const r = await account.restore();
  if (r && r.expired) toast("A sign-in expired. Connect that account again.", 4200);
  if (account.loggedIn) {
    await runAccountSync({ silent: true });
  } else {
    sync.reset();
    refreshAfterSync();
  }
}

function onAccountChange(_acc, evt) {
  renderSidebar();
  updateGearBadge();
  if (!evt) return;
  if (evt.type === "service" && evt.action !== "in") {
    if (state.tab === "account" && !state.profilePick && !(state.account && state.account.busy) && !state.modal) showAccount();
  }
}

/** "Who's watching?" profile picker. */
function openProfilePicker() {
  if (!account.profiles.length) {
    switchTab("account");
    return;
  }
  detailToken++;
  stopHeroTimer();
  state.profilePick = true;
  state.detail = null;
  document.body.classList.add("picking");
  const cards = account.profiles
    .map((p) => {
      const on = p.id === account.activeId;
      return (
        `<button class="pick-card${on ? " active" : ""}" type="button" data-act="pick-profile" data-id="${esc(p.id)}">` +
        `<span class="pick-avatar">${avatarHtml(p, 92)}</span>` +
        `<span class="pick-name">${esc(p.name)}</span>` +
        `<span class="pick-badges">${serviceBadges(p)}</span>` +
        `</button>`
      );
    })
    .join("");
  setView(
    `<section class="view pick-view"><div class="pick-inner">` +
      `<div class="pick-logo"><span class="logo-mark">Z</span><span class="logo-word">ZStream</span></div>` +
      `<h1 class="pick-title">Who's watching?</h1>` +
      `<p class="pick-lead">Pick a profile. Its bookmarks, Continue Watching and history load from the accounts connected to it.</p>` +
      `<div class="pick-grid">${cards}` +
      `<button class="pick-card add" type="button" data-act="pick-add"><span class="pick-avatar add-art">${icon("plus")}</span><span class="pick-name">Add profile</span><span class="pick-badges"><span class="svc-badge off">New viewer</span></span></button>` +
      `</div>` +
      `<div class="pick-foot"><button class="btn glass small" type="button" data-act="pick-manage">${icon("user")} Manage profiles</button><button class="btn glass small" type="button" data-act="pick-close">${icon("close")} Close</button></div>` +
      `</div></section>`
  );
  mainEl.scrollTop = 0;
  focal(viewsEl.querySelector(".pick-card.active") || viewsEl.querySelector(".pick-card") || viewsEl.querySelector("[data-act='pick-add']"));
}

async function pickProfile(id) {
  state.profilePick = false;
  document.body.classList.remove("picking");
  account.selectProfile(id);
  store.switchScope(account.scopeId());
  sync.reset();
  const a = accountState();
  a.creating = false;
  a.error = "";
  switchTab("home");
  const p = account.active();
  if (p && (p.services.catflix || p.services.meowtv)) runAccountSync({ silent: true });
}

// ---------------------------------------------------------------------------
// Miruro search item shape
// ---------------------------------------------------------------------------

// Miruro search hits have no artwork. When a hit has a TMDB id, borrow the poster,
// backdrop, rating and year from TMDB once and keep them in memory.
const miruroArt = new Map();
async function loadMiruroArt(id) {
  if (!id) return;
  if (!miruroArt.has(id)) {
    miruroArt.set(id, null);
    try {
      const d = await tmdb.tv(id);
      if (d && d.poster_path) {
        miruroArt.set(id, {
          poster: img(d.poster_path, "w342"),
          backdrop: d.backdrop_path ? img(d.backdrop_path, "w1280") : "",
          rating: d.vote_average ? Math.round(d.vote_average * 10) / 10 : null,
          year: d.first_air_date ? Number(String(d.first_air_date).slice(0, 4)) || null : null,
        });
      }
    } catch {}
  }
}
function warmMiruroArt(hits, max = 16) {
  const ids = [];
  for (const h of hits || []) {
    if (h && h.slug && h.tmdbTvId && !ids.includes(h.tmdbTvId)) ids.push(h.tmdbTvId);
    if (ids.length >= max) break;
  }
  return Promise.allSettled(ids.map(loadMiruroArt));
}

function miruroToItem(hit) {
  const art = hit.tmdbTvId ? miruroArt.get(hit.tmdbTvId) : null;
  return {
    key: `miruro:${hit.id}`,
    source: "miruro",
    miruroId: hit.id,
    slug: hit.slug,
    title: hit.titleEnglish || hit.titleRomaji || hit.titleNative || "Untitled",
    originalTitle: hit.titleRomaji || "",
    type: "tv",
    year: hit.year || (art && art.year) || null,
    rating: (art && art.rating) || null,
    poster: (art && art.poster) || "",
    backdrop: (art && art.backdrop) || "",
    overview: hit.description || "",
    isAnime: true,
    format: hit.format || "",
    episodeCount: hit.episodeCount ?? null,
    miruro: { id: hit.id, slug: hit.slug },
    fallbackTmdb: hit.tmdbTvId ? { id: hit.tmdbTvId, type: "tv" } : null,
    tmdbTvId: hit.tmdbTvId || null,
  };
}

// ---------------------------------------------------------------------------
// Search
// ---------------------------------------------------------------------------

function showSearch() {
  const s = state.search;
  setView(
    `<section class="view pad search-view">` +
      `<h1 class="page-title">Search</h1>` +
      `<form id="search-form" class="search-form" autocomplete="off">` +
      `<input id="search-input" class="search-input" type="search" placeholder="Search anime, movies and TV shows" value="${esc(s.query)}" aria-label="Search" />` +
      `<button class="btn primary" type="submit">${icon("search")} Search</button>` +
      `</form>` +
      `<div id="search-results">${searchResultsHtml()}</div>` +
      `</section>`
  );
  const input = $("#search-input");
  const form = $("#search-form");
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    e.stopPropagation();
    runSearch(input.value);
  });
  if (s.results) {
    const first = viewsEl.querySelector("#search-results .card");
    if (first) focal(first);
    else focal(input);
  } else {
    focal(input);
  }
}

function searchResultsHtml() {
  const s = state.search;
  if (!s.results) {
    return `<p class="note search-hint">Search for movies, TV shows and anime. Results are split by type: Movies, TV Shows and Anime.</p>`;
  }
  const animeIds = new Set((s.miruro || []).map((h) => String(h.tmdbTvId || "")).filter(Boolean));
  const tmdb = s.tmdb || [];
  const movies = tmdb.filter((it) => !it.isAnime && it.type !== "tv");
  const tv = tmdb.filter((it) => !it.isAnime && it.type === "tv");
  const tmdbAnime = tmdb.filter((it) => it.isAnime && !animeIds.has(String(it.id)));
  const miruroItems = (s.miruro || []).map((hit) => miruroToItem(hit)).filter((it) => it.slug);
  const anime = [...miruroItems, ...tmdbAnime];
  const types = [
    { id: "all", name: "All" },
    { id: "movie", name: "Movies", count: movies.length },
    { id: "tv", name: "TV Shows", count: tv.length },
    { id: "anime", name: "Anime", count: anime.length },
  ];
  const active = types.some((t) => t.id === state.searchType) ? state.searchType : "all";
  const tabs =
    `<div class="search-types" role="tablist" aria-label="Result type">` +
    types
      .map(
        (t) =>
          `<button class="chip${t.id === active ? " active" : ""}" type="button" role="tab" aria-selected="${t.id === active ? "true" : "false"}" data-act="search-type" data-type="${t.id}">${esc(t.name)}${t.count != null ? ` <span class="count">${t.count}</span>` : ""}</button>`
      )
      .join("") +
    `</div>`;
  const section = (id, name, items, emptyText, error) => {
    if (active !== "all" && active !== id) return "";
    const cards = items
      .map((it) =>
        cardHtml(it, id === "anime" && it.slug ? { sub: [it.year, it.format, it.episodeCount ? `${it.episodeCount} eps` : ""].filter(Boolean).join(" · ") || "Anime" } : {})
      )
      .join("");
    return (
      `<h2 class="section-title">${esc(name)} <span class="count">${items.length}</span></h2>` +
      (cards ? `<div class="grid">${cards}</div>` : `<p class="note">${esc(error || emptyText)}</p>`)
    );
  };
  return (
    tabs +
    section("movie", "Movies", movies, `No movies found for “${s.query}”.`, s.tmdbError ? "Movie results are unavailable right now." : "") +
    section("tv", "TV Shows", tv, `No TV shows found for “${s.query}”.`, s.tmdbError ? "TV results are unavailable right now." : "") +
    section("anime", "Anime", anime, `No anime found for “${s.query}”.`, s.miruroError && !tmdbAnime.length ? "Anime results are unavailable right now." : "")
  );
}

async function runSearch(rawQuery) {
  const query = String(rawQuery || "").trim();
  if (!query) {
    toast("Type something to search");
    return;
  }
  state.search = { ...state.search, query, loading: true };
  const box = $("#search-results");
  if (box) box.innerHTML = `<div class="loading-inline"><div class="spinner small"></div> Searching “${esc(query)}”…</div>`;
  const [tm, mi] = await Promise.allSettled([
    tmdb.search(query).then((r) => normalizeList(r)),
    miruroSearch(query),
  ]);
  const tmdbItems = tm.status === "fulfilled" ? tm.value : [];
  const miruroItems = mi.status === "fulfilled" && Array.isArray(mi.value) ? mi.value : [];
  if (miruroItems.length) await warmMiruroArt(miruroItems);
  state.search = {
    query,
    loading: false,
    results: true,
    tmdb: tmdbItems,
    miruro: miruroItems,
    tmdbError: tm.status === "rejected" ? String((tm.reason && tm.reason.message) || tm.reason) : null,
    miruroError: mi.status === "rejected" ? "Anime search is unavailable right now." : null,
  };
  if (state.tab !== "search" || !$("#search-results")) return;
  $("#search-results").innerHTML = searchResultsHtml();
  const first = viewsEl.querySelector("#search-results .card");
  if (first) focal(first);
}

// ---------------------------------------------------------------------------
// My List
// ---------------------------------------------------------------------------

/** Saved titles grouped by kind: Anime, TV Shows, Movies. */
function savedGroups() {
  const order = [
    { id: "anime", name: "Anime", test: (it) => !!it.isAnime },
    { id: "tv", name: "TV Shows", test: (it) => !it.isAnime && it.type === "tv" },
    { id: "movie", name: "Movies", test: (it) => !it.isAnime && it.type !== "tv" },
  ];
  const list = store.myList.filter((it) => it && it.key);
  return order.map((g) => ({ id: g.id, name: g.name, items: list.filter(g.test) })).filter((g) => g.items.length);
}

function savedGroupsHtml(first = false) {
  let seen = 0;
  return savedGroups()
    .map((g) => {
      const cards = g.items
        .map((it) => {
          const html = cardHtml(it, { first: first && seen === 0 });
          seen++;
          return html;
        })
        .join("");
      const ico = g.id === "anime" ? "anime" : g.id === "tv" ? "episodes" : "film";
      return (
        `<h2 class="section-title"><span class="rail-idx">${icon(ico)}</span>${esc(g.name)} <span class="count">${g.items.length}</span></h2>` +
        `<div class="grid">${cards}</div>`
      );
    })
    .join("");
}

function emptyInline(title, text) {
  return `<div class="empty-inline"><strong>${esc(title)}</strong><span>${esc(text)}</span></div>`;
}

function showMyList() {
  state.tab = "mylist";
  renderSidebar();
  const cards = continueCards();
  const saved = store.myList.filter((it) => it && it.key);
  const historyCount = store.historyList().length;
  setView(
    `<section class="view pad mylist-view">` +
      `<div class="page-head"><div><h1 class="page-title">My List</h1><p class="page-lead">Bookmarks grouped by kind, plus everything you have not finished.</p></div></div>` +
      `<div class="section-actions"><button class="btn glass small" type="button" data-act="open-history">${icon("clock")} Watch history${historyCount ? ` (${historyCount})` : ""}</button></div>` +
      (cards.length
        ? `<h2 class="section-title"><span class="rail-idx live">${icon("play")}</span>Continue Watching</h2><div class="rail-row wrap">${cards.join("")}</div>`
        : "") +
      (saved.length
        ? savedGroupsHtml()
        : `<div class="empty-card">${icon("bookmark")}<h3>Your list is empty</h3><p>Open a title and press My List. Bookmarks show up here, grouped as Anime, TV Shows and Movies.</p><button class="btn primary" type="button" data-act="go-home">${icon("home")} Browse Home</button></div>`) +
      `<div class="footer-space"></div></section>`
  );
  focusTabFirst();
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

function upscalerLabel(id) {
  if (id === "auto") return "Auto (device pick)";
  return optionName(UPSCALER_MODES, id);
}

function themeOf(id) {
  return THEMES.find((x) => x.id === id) || THEMES[0];
}

const SETTINGS_TABS = [
  { id: "appearance", name: "Appearance", icon: "palette", lead: "Theme, colors and how posters look." },
  { id: "playback", name: "Playback", icon: "play", lead: "Quality, speed, skipping, upscaling and spatial audio." },
  { id: "subtitles", name: "Audio & subtitles", icon: "cc", lead: "Languages, subtitle text style and sync." },
  { id: "sources", name: "Sources", icon: "layers", lead: "Pick the sites to check and which one to try first." },
  { id: "library", name: "Library & data", icon: "list", lead: "Watch history, Continue Watching, account and reset." },
];

function animeOrderLabel(first) {
  return animeOrder(first).map((id) => SITE_NAMES[id]).join(" → ");
}
function tvOrderLabel(first) {
  return tvOrder(first).map((id) => SITE_NAMES[id]).join(" → ");
}
function settingsTabOf(id) {
  const row = settingsRows().find((r) => r.id === id);
  return row ? row.tab : "appearance";
}

function settingsRows() {
  const s = store.settings;
  const theme = themeOf(s.theme);
  const accent = ACCENTS.find((x) => x.id === (s.accent || "")) || ACCENTS[0];
  return [
    // Appearance
    { tab: "appearance", group: "Theme", id: "theme", name: "Theme", desc: "Colors for menus, cards and buttons", value: optionName(THEMES, s.theme), dot: theme.accent, ico: "palette", picker: true },
    { tab: "appearance", group: "Theme", id: "accent", name: "Accent color", desc: "Color of buttons, focus rings and progress bars", value: accent.name, dot: s.accent || theme.accent, ico: "drop", picker: true },
    { tab: "appearance", group: "Browsing", id: "cardSize", name: "Poster size", desc: "Size of the poster cards on Home, Anime and Search", value: optionName(CARD_SIZES, s.cardSize), ico: "grid", picker: true },
    { tab: "appearance", group: "Browsing", id: "cardStyle", name: "Card style", desc: "Show badges and ratings on posters, or keep cards minimal", value: optionName(CARD_STYLES, s.cardStyle), ico: "film", picker: true },
    // Playback
    { tab: "playback", group: "Playback", id: "speed", name: "Playback speed", desc: "Default speed for every video", value: Number(s.speed) === 1 ? "1× (Normal)" : `${s.speed}×`, ico: "play", picker: true },
    { tab: "playback", group: "Playback", id: "autoSkip", name: "Auto-skip intro / outro", desc: "Jump over detected intro and outro segments", value: s.autoSkip ? "On" : "Off", ico: "next", picker: true },
    { tab: "playback", group: "Playback", id: "autoplayNext", name: "Autoplay next episode", desc: "Load the next episode near the end", value: s.autoplayNext ? "On" : "Off", ico: "episodes", picker: true },
    { tab: "playback", group: "Playback", id: "switchWhen", name: "Next episode starts when", desc: "Seconds before the end when the next episode loads", value: `${s.switchWhen}s left`, ico: "clock", picker: true },
    { tab: "playback", group: "Picture & sound", id: "qualityPref", name: "Preferred quality", desc: "Top quality Auto may pick when the stream has levels", value: optionName(QUALITY_PREFS, s.qualityPref), ico: "hd", picker: true },
    { tab: "playback", group: "Picture & sound", id: "upscaler", name: "Upscaler", desc: "GPU sharpening and enhancement during playback", value: upscalerLabel(s.upscaler), ico: "wand", picker: true },
    { tab: "playback", group: "Picture & sound", id: "spatial", name: "Spatial audio", desc: "Virtual surround, EQ and dialog modes", value: optionName(SPATIAL_MODES, s.spatial), ico: "headphones", picker: true },
    // Audio & subtitles
    { tab: "subtitles", group: "Audio", id: "miruroAudio", name: "Anime audio", desc: "Sub or dub track for anime", value: s.miruroAudio === "dub" ? "Dub" : "Sub", ico: "anime", picker: true },
    { tab: "subtitles", group: "Subtitles", id: "subLang", name: "Preferred subtitle language", desc: "Loaded automatically when a stream starts", value: SUB_LANG_NAMES[s.subLang] || "English", ico: "cc", picker: true },
    { tab: "subtitles", group: "Subtitles", id: "subSdhOnly", name: "Anime subtitles: SDH only", desc: "SDH tracks describe sounds and line up with what is said", value: s.subSdhOnly === false ? "Off" : "On", ico: "cc", picker: true },
    { tab: "subtitles", group: "Subtitles", id: "subSize", name: "Subtitle size", desc: "Text size of subtitles", value: `${s.subSize}%`, ico: "text", picker: true },
    { tab: "subtitles", group: "Subtitles", id: "subBg", name: "Subtitle background", desc: "Dark box behind subtitle text", value: subBgLabel(s.subBg), ico: "square", picker: true },
    { tab: "subtitles", group: "Subtitles", id: "subColor", name: "Subtitle color", desc: "Color of subtitle text", value: subColorName(s.subColor), dot: s.subColor, ico: "drop", picker: true },
    { tab: "subtitles", group: "Subtitles", id: "subOutline", name: "Subtitle outline", desc: "Dark edge around letters for bright scenes", value: s.subOutline === false ? "Off" : "On", ico: "text", picker: true },
    { tab: "subtitles", group: "Subtitles", id: "subDelay", name: "Subtitle sync", desc: "Manual nudge: show subtitles later or earlier. Auto-sync handles the rest.", value: subDelayLabel(s.subDelay), ico: "clock", picker: true },
    { tab: "subtitles", group: "Auto sync", id: "subAutoSync", name: "Auto-sync subtitles", desc: "Line up subtitles with the audio by itself. Uses ElevenLabs word timing, then audio analysis.", value: s.subAutoSync === false ? "Off" : "On", ico: "refresh", picker: true },
    { tab: "subtitles", group: "Auto sync", id: "elevenLabsKey", name: "ElevenLabs API key", desc: "Optional key for word-level sync. Stored on this device and sent only to ElevenLabs.", value: s.elevenLabsKey ? `Set · ····${String(s.elevenLabsKey).slice(-4)}` : "Not set", ico: "link", picker: true },
    // Sources
    { tab: "sources", group: "Sites", id: "useMiruro", name: "Miruro", desc: "Anime streams. Turn it off only if you do not want anime from Miruro.", value: s.useMiruro === false ? "Off" : "On", ico: "anime", picker: true },
    { tab: "sources", group: "Sites", id: "useMeowTV", name: "MeowTV", desc: "Movies and TV shows from MeowTV", value: s.useMeowTV === false ? "Off" : "On", ico: "film", picker: true },
    { tab: "sources", group: "Sites", id: "useCatflix", name: "Catflix", desc: "Movies and TV shows from Catflix. It is sometimes unavailable.", value: s.useCatflix === false ? "Off" : "On", ico: "layers", picker: true },
    { tab: "sources", group: "Order", id: "animeSourceFirst", name: "Anime source order", desc: "Which site the player checks first for anime", value: animeOrderLabel(s.animeSourceFirst), ico: "layers", picker: true },
    { tab: "sources", group: "Order", id: "tvSourceFirst", name: "Movies & TV source order", desc: "Which site the player checks first for movies and TV", value: tvOrderLabel(s.tvSourceFirst), ico: "layers", picker: true },
  ];
}

/** Options with examples for the picker rows in Settings. */
function settingPanelHtml(id) {
  const s = store.settings;
  const active = (on) => (on ? " active" : "");
  if (id === "theme") {
    return (
      `<div class="set-panel"><p class="panel-hint">Pick a theme. The whole app changes at once.</p><div class="choice-grid theme-grid">` +
      THEMES.map(
        (t) =>
          `<button class="choice theme-choice${active(s.theme === t.id)}" type="button" data-act="setting-choice" data-setting="theme" data-value="${esc(t.id)}">` +
          `<span class="theme-shot" style="background:${t.bg}"><i class="ts-accent" style="background:${t.accent}"></i><b class="ts-card" style="background:${t.surface2}"></b><em class="ts-line" style="background:${t.text}"></em></span>` +
          `<span class="choice-name">${esc(t.name)}</span></button>`
      ).join("") +
      `</div></div>`
    );
  }
  if (id === "accent") {
    const cur = s.accent || "";
    const theme = themeOf(s.theme);
    return (
      `<div class="set-panel"><p class="panel-hint">Pick the highlight color. The samples below use it right away.</p>` +
      `<div class="accent-preview"><span class="btn primary sample">Play</span><span class="chip active sample">Selected</span><span class="sample-bar"><i></i></span><span class="sample-card"><b></b><em></em></span></div>` +
      `<div class="choice-grid swatch-grid">` +
      ACCENTS.map((a) => {
        const col = a.id || theme.accent;
        return `<button class="choice swatch-choice${active(cur === a.id)}" type="button" data-act="setting-choice" data-setting="accent" data-value="${esc(a.id)}"><i class="dot" style="background:${esc(col)}"></i><span class="choice-name">${esc(a.name)}</span></button>`;
      }).join("") +
      `</div></div>`
    );
  }
  if (id === "cardSize") {
    return (
      `<div class="set-panel"><p class="panel-hint">Pick how big posters look. They change on Home, Anime and Search.</p><div class="choice-grid size-grid">` +
      CARD_SIZES.map(
        (c) =>
          `<button class="choice size-choice${active(s.cardSize === c.id)}" type="button" data-act="setting-choice" data-setting="cardSize" data-value="${esc(c.id)}">` +
          `<span class="size-shot" style="width:${Math.round(46 * c.scale)}px;height:${Math.round(69 * c.scale)}px"><i></i></span>` +
          `<span class="choice-name">${esc(c.name)}</span><span class="choice-sub">${esc(c.note)}</span></button>`
      ).join("") +
      `</div></div>`
    );
  }
  if (id === "cardStyle") {
    return (
      `<div class="set-panel"><p class="panel-hint">Pick how much info shows on each poster card.</p><div class="choice-list">` +
      CARD_STYLES.map(
        (c) =>
          `<button class="choice row-choice${active(s.cardStyle === c.id)}" type="button" data-act="setting-choice" data-setting="cardStyle" data-value="${esc(c.id)}"><span class="choice-name">${esc(c.name)}</span><span class="choice-sub">${esc(c.desc)}</span></button>`
      ).join("") +
      `</div></div>`
    );
  }
  if (id === "qualityPref") {
    return (
      `<div class="set-panel"><p class="panel-hint">Auto stays at or below this quality when a stream offers several levels. A stream with one quality plays as it is.</p><div class="choice-list">` +
      QUALITY_PREFS.map(
        (q) =>
          `<button class="choice row-choice${active(s.qualityPref === q.id)}" type="button" data-act="setting-choice" data-setting="qualityPref" data-value="${esc(q.id)}"><span class="choice-name">${esc(q.name)}</span><span class="choice-sub">${esc(q.desc)}</span></button>`
      ).join("") +
      `</div></div>`
    );
  }
  if (id === "speed") {
    return (
      `<div class="set-panel"><p class="panel-hint">Pick the speed that videos play at. You can still change it inside the player.</p><div class="choice-grid">` +
      SPEED_STEPS.map(
        (v) =>
          `<button class="choice${active(Number(s.speed) === Number(v))}" type="button" data-act="setting-choice" data-setting="speed" data-value="${v}"><span class="choice-name">${Number(v) === 1 ? "1× (Normal)" : v + "×"}</span></button>`
      ).join("") +
      `</div></div>`
    );
  }
  if (id === "upscaler") {
    return (
      `<div class="set-panel"><p class="panel-hint">Pick the picture enhancement. Each mode does something different.</p><div class="choice-list">` +
      UPSCALER_MODES.map(
        (m) =>
          `<button class="choice row-choice${active(s.upscaler === m.id)}" type="button" data-act="setting-choice" data-setting="upscaler" data-value="${esc(m.id)}"><span class="choice-name">${esc(m.name)}</span><span class="choice-sub">${esc(m.desc || "")}</span></button>`
      ).join("") +
      `</div></div>`
    );
  }
  if (id === "spatial") {
    return (
      `<div class="set-panel"><p class="panel-hint">Pick the sound mode. Each mode changes the sound in a different way.</p><div class="choice-list">` +
      SPATIAL_MODES.map(
        (m) =>
          `<button class="choice row-choice${active(s.spatial === m.id)}" type="button" data-act="setting-choice" data-setting="spatial" data-value="${esc(m.id)}"><span class="choice-name">${esc(m.name)}</span><span class="choice-sub">${esc(m.desc || "")}</span></button>`
      ).join("") +
      `</div></div>`
    );
  }
  if (id === "subLang") {
    return (
      `<div class="set-panel"><p class="panel-hint">Which subtitle file loads by itself when a stream starts.</p><div class="choice-grid">` +
      Object.keys(SUB_LANG_NAMES)
        .map(
          (k) =>
            `<button class="choice${active(s.subLang === k)}" type="button" data-act="setting-choice" data-setting="subLang" data-value="${esc(k)}"><span class="choice-name">${esc(SUB_LANG_NAMES[k])}</span></button>`
        )
        .join("") +
      `</div></div>`
    );
  }
  if (id === "subSize") {
    return (
      `<div class="set-panel"><p class="panel-hint">Example subtitle. The text changes as you pick a size.</p><div class="sub-preview"><span>This is how subtitles look</span></div><div class="choice-grid">` +
      SUB_SIZE_STEPS.map(
        (v) =>
          `<button class="choice${active(Number(s.subSize) === Number(v))}" type="button" data-act="setting-choice" data-setting="subSize" data-value="${v}"><span class="choice-name">${v <= 80 ? "Small" : v <= 100 ? "Normal" : v <= 125 ? "Large" : "Extra large"} (${v}%)</span></button>`
      ).join("") +
      `</div></div>`
    );
  }
  if (id === "subBg") {
    return (
      `<div class="set-panel"><p class="panel-hint">Example subtitle. The box behind the text changes as you pick.</p><div class="sub-preview"><span>This is how subtitles look</span></div><div class="choice-grid">` +
      SUB_BG_STEPS.map(
        (v) =>
          `<button class="choice${active(Number(s.subBg) === Number(v))}" type="button" data-act="setting-choice" data-setting="subBg" data-value="${v}"><span class="choice-name">${esc(subBgLabel(v))}</span></button>`
      ).join("") +
      `</div></div>`
    );
  }
  if (id === "subColor") {
    return (
      `<div class="set-panel"><p class="panel-hint">Example subtitle. The text color changes as you pick.</p><div class="sub-preview"><span>This is how subtitles look</span></div><div class="choice-grid swatch-grid">` +
      SUB_COLORS.map(
        (c) =>
          `<button class="choice swatch-choice${active(s.subColor === c.id)}" type="button" data-act="setting-choice" data-setting="subColor" data-value="${esc(c.id)}"><i class="dot" style="background:${c.id}"></i><span class="choice-name">${esc(c.name)}</span></button>`
      ).join("") +
      `</div></div>`
    );
  }
  if (id === "subOutline") {
    const opts = [
      { on: true, name: "On", desc: "Dark edge around letters. Easy to read on bright scenes." },
      { on: false, name: "Off", desc: "Plain letters with no dark edge." },
    ];
    return (
      `<div class="set-panel"><p class="panel-hint">Example subtitle. The outline changes as you pick. A background box helps if you turn the outline off.</p><div class="sub-preview"><span>This is how subtitles look</span></div><div class="choice-list">` +
      opts
        .map(
          (o) =>
            `<button class="choice row-choice${active((s.subOutline !== false) === o.on)}" type="button" data-act="setting-choice" data-setting="subOutline" data-value="${o.on ? "on" : "off"}"><span class="choice-name">${esc(o.name)}</span><span class="choice-sub">${esc(o.desc)}</span></button>`
        )
        .join("") +
      `</div></div>`
    );
  }
  if (id === "subDelay") {
    return (
      `<div class="set-panel"><p class="panel-hint">Shift subtitles to match the audio. Positive numbers show subtitles later. Negative numbers show them earlier.</p><div class="choice-grid">` +
      SUB_DELAY_STEPS.map(
        (v) =>
          `<button class="choice${active(Number(s.subDelay) === Number(v))}" type="button" data-act="setting-choice" data-setting="subDelay" data-value="${v}"><span class="choice-name">${v === 0 ? "0s (Synced)" : `${v > 0 ? "+" : ""}${v}s`}</span></button>`
      ).join("") +
      `</div></div>`
    );
  }
  if (id === "subSdhOnly") {
    const opts = [
      { on: true, name: "On (recommended)", desc: "Anime uses SDH subtitles only. When the stream lists SDH tracks, the other English tracks are hidden. When none is named, ZStream reads the files and keeps the one that looks like SDH." },
      { on: false, name: "Off", desc: "Show every English subtitle track for anime." },
    ];
    return (
      `<div class="set-panel"><p class="panel-hint">SDH means Subtitles for the Deaf and Hard of hearing. They include sound descriptions and line up with what is said on screen.</p><div class="choice-list">` +
      opts
        .map(
          (o) =>
            `<button class="choice row-choice${active((s.subSdhOnly !== false) === o.on)}" type="button" data-act="setting-choice" data-setting="subSdhOnly" data-value="${o.on ? "on" : "off"}"><span class="choice-name">${esc(o.name)}</span><span class="choice-sub">${esc(o.desc)}</span></button>`
        )
        .join("") +
      `</div></div>`
    );
  }
  if (id === "subAutoSync") {
    const opts = [
      { on: true, name: "On", desc: "After a subtitle loads, ZStream listens to about 10 seconds of audio and lines the subtitles up. Works with an ElevenLabs key (word timing) or without a key (audio analysis)." },
      { on: false, name: "Off", desc: "Only the manual Subtitle sync nudge and the Sync button in the player are used." },
    ];
    return (
      `<div class="set-panel"><p class="panel-hint">Subtitles sometimes show too early or too late. Auto-sync measures the offset from the audio itself.</p><div class="choice-list">` +
      opts
        .map(
          (o) =>
            `<button class="choice row-choice${active((s.subAutoSync !== false) === o.on)}" type="button" data-act="setting-choice" data-setting="subAutoSync" data-value="${o.on ? "on" : "off"}"><span class="choice-name">${esc(o.name)}</span><span class="choice-sub">${esc(o.desc)}</span></button>`
        )
        .join("") +
      `</div></div>`
    );
  }
  if (id === "elevenLabsKey") {
    return (
      `<div class="set-panel"><p class="panel-hint">With an ElevenLabs API key, the local proxy sends the recorded audio chunk to ElevenLabs speech-to-text (scribe_v1) with word timestamps. ZStream then lines the subtitle text up with the spoken words. Without a key, it uses audio analysis instead. The key stays on this device and is sent only to ElevenLabs.</p>` +
      `<label class="field"><span class="field-label">ElevenLabs API key</span><input class="field-input" id="el-key-input" type="password" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="sk_..." value="${esc(s.elevenLabsKey || "")}"></label>` +
      `<div class="row el-key-actions"><button class="btn small primary" type="button" data-act="save-el-key">Save key</button><button class="btn small glass" type="button" data-act="clear-el-key"${s.elevenLabsKey ? "" : " disabled"}>Remove key</button></div></div>`
    );
  }
  if (id === "autoSkip") {
    const opts = [
      { on: true, name: "On", desc: "Skips the intro and outro for you. The Skip button also shows." },
      { on: false, name: "Off", desc: "Nothing skips by itself. You press Skip when you want." },
    ];
    return (
      `<div class="set-panel"><p class="panel-hint">When the player finds an intro or outro, what should it do?</p><div class="choice-list">` +
      opts
        .map(
          (o) =>
            `<button class="choice row-choice${active(!!s.autoSkip === o.on)}" type="button" data-act="setting-choice" data-setting="autoSkip" data-value="${o.on ? "on" : "off"}"><span class="choice-name">${o.name}</span><span class="choice-sub">${esc(o.desc)}</span></button>`
        )
        .join("") +
      `</div></div>`
    );
  }
  if (id === "autoplayNext") {
    const opts = [
      { on: true, name: "On", desc: "Loads the next episode by itself near the end." },
      { on: false, name: "Off", desc: "Stops at the end. You pick the next episode." },
    ];
    return (
      `<div class="set-panel"><p class="panel-hint">What should happen near the end of an episode?</p><div class="choice-list">` +
      opts
        .map(
          (o) =>
            `<button class="choice row-choice${active(!!s.autoplayNext === o.on)}" type="button" data-act="setting-choice" data-setting="autoplayNext" data-value="${o.on ? "on" : "off"}"><span class="choice-name">${o.name}</span><span class="choice-sub">${esc(o.desc)}</span></button>`
        )
        .join("") +
      `</div></div>`
    );
  }
  if (id === "switchWhen") {
    return (
      `<div class="set-panel"><p class="panel-hint">How much time is left on the clock when the next episode loads.</p><div class="choice-grid">` +
      SWITCH_WHEN_STEPS.map(
        (v) =>
          `<button class="choice${active(Number(s.switchWhen) === Number(v))}" type="button" data-act="setting-choice" data-setting="switchWhen" data-value="${v}"><span class="choice-name">${v} seconds left</span></button>`
      ).join("") +
      `</div></div>`
    );
  }
  if (id === "miruroAudio") {
    const opts = [
      { id: "sub", name: "Sub", desc: "Japanese audio with subtitles." },
      { id: "dub", name: "Dub", desc: "English dub audio." },
    ];
    return (
      `<div class="set-panel"><p class="panel-hint">How anime should sound.</p><div class="choice-list">` +
      opts
        .map(
          (o) =>
            `<button class="choice row-choice${active(s.miruroAudio === o.id)}" type="button" data-act="setting-choice" data-setting="miruroAudio" data-value="${o.id}"><span class="choice-name">${o.name}</span><span class="choice-sub">${esc(o.desc)}</span></button>`
              ).join("") +
      `</div></div>`
    );
  }
  if (id === "useMiruro" || id === "useMeowTV" || id === "useCatflix") {
    const info = {
      useMiruro: { on: "Miruro is checked for anime.", off: "Miruro is skipped. Anime with no other linked site may not play." },
      useMeowTV: { on: "MeowTV is checked for movies and TV shows.", off: "MeowTV is skipped." },
      useCatflix: { on: "Catflix is checked for movies and TV shows. It sometimes has no stream.", off: "Catflix is skipped." },
    }[id];
    const cur = s[id] !== false;
    return (
      `<div class="set-panel"><p class="panel-hint">Should the player check this site for streams?</p><div class="choice-list">` +
      [
        { on: true, name: "On", desc: info.on },
        { on: false, name: "Off", desc: info.off },
      ]
        .map(
          (o) =>
            `<button class="choice row-choice${active(cur === o.on)}" type="button" data-act="setting-choice" data-setting="${id}" data-value="${o.on ? "on" : "off"}"><span class="choice-name">${esc(o.name)}</span><span class="choice-sub">${esc(o.desc)}</span></button>`
        )
        .join("") +
      `</div></div>`
    );
  }
  if (id === "animeSourceFirst") {
    return (
      `<div class="set-panel"><p class="panel-hint">The first site is tried first. The other sites stay in the list as backups.</p><div class="choice-list">` +
      SOURCE_FIRST_ANIME.map(
        (o) =>
          `<button class="choice row-choice${active(s.animeSourceFirst === o.id)}" type="button" data-act="setting-choice" data-setting="animeSourceFirst" data-value="${esc(o.id)}"><span class="choice-name">${esc(o.name)}</span><span class="choice-sub">${esc(animeOrderLabel(o.id))}</span></button>`
      ).join("") +
      `</div></div>`
    );
  }
  if (id === "tvSourceFirst") {
    return (
      `<div class="set-panel"><p class="panel-hint">The first site is tried first. The other site stays as a backup.</p><div class="choice-list">` +
      SOURCE_FIRST_TV.map(
        (o) =>
          `<button class="choice row-choice${active(s.tvSourceFirst === o.id)}" type="button" data-act="setting-choice" data-setting="tvSourceFirst" data-value="${esc(o.id)}"><span class="choice-name">${esc(o.name)}</span><span class="choice-sub">${esc(tvOrderLabel(o.id))}</span></button>`
      ).join("") +
      `</div></div>`
    );
  }
  return "";
}

function libraryTabHtml() {
  const historyCount = store.historyList().length;
  const connectedNames = [account.catflixConnected ? "Catflix" : "", account.meowtvConnected ? "MeowTV" : ""].filter(Boolean);
  const accountValue = connectedNames.length ? `${connectedNames.join(" + ")} connected` : "Not connected";
  const groupTitle = (t) => `<h3 class="set-group-title">${esc(t)}</h3>`;
  const actionRow = (act, setting, ico, name, desc, value = "›") =>
    `<button class="setting-row" data-act="${act}" data-setting="${setting}"><span class="set-ico" aria-hidden="true">${icon(ico)}</span><span class="set-info"><span class="set-name">${esc(name)}</span><span class="set-desc">${esc(desc)}</span></span><span class="set-value">${value}</span></button>`;
  return (
    groupTitle("Watch") +
    `<div class="setting-list">` +
    actionRow("open-history", "open-history", "clock", "Watch history", "Every movie and episode you played, with filters and search", `${historyCount} ${historyCount === 1 ? "entry" : "entries"} ›`) +
    actionRow("clear-progress", "clear-progress", "replay", "Clear Continue Watching", "Remove saved playback positions and Next up marks") +
    actionRow("clear-history", "clear-history", "trash", "Clear watch history", "Remove every history entry. Continue Watching stays.") +
    `</div>` +
    groupTitle("My List") +
    `<div class="setting-list">` +
    actionRow("clear-mylist", "clear-mylist", "bookmark", "Clear My List", "Remove every saved title") +
    `</div>` +
    groupTitle("Account") +
    `<div class="setting-list">` +
    `<button class="setting-row" data-act="open-account" data-setting="account"><span class="set-ico" aria-hidden="true">${icon("user")}</span><span class="set-info"><span class="set-name">Mega account (Catflix + MeowTV)</span><span class="set-desc">Profiles, connected services, sync, bookmarks and watch history</span></span><span class="set-value">${accountValue} ›</span></button>` +
    `</div>` +
    groupTitle("Updates") +
    `<div class="setting-list">` +
    actionRow("update-check", "update-check", "download", "Check for updates", "ZStream checks by itself at launch. Press to check now and install here", state.updateAvailable ? `${esc(state.updateAvailable.versionName || "Update")} ready ›` : "Check now ›") +
    actionRow("update-source", "update-source", "link", "Update source", "Automatic (GitHub releases). Change it only if you host your own update.json", `${esc(updateSourceLabel())} ›`) +
    `</div>` +
    groupTitle("Reset") +
    `<div class="setting-list">` +
    actionRow("reset-all", "reset-all", "refresh", "Reset everything", "Settings, My List, Continue Watching and watch history") +
    `</div>` +
    groupTitle("About") +
    `<div class="about-box"><p><strong>ZStream ${esc(APP_VERSION)}</strong> — one player for anime, movies and TV.</p>` +
    `<p>Sources: <strong>Miruro</strong> (anime), <strong>MeowTV</strong> and <strong>Catflix</strong> (movies and TV shows). English audio is used when a video has several language tracks.</p>` +
    `<p>Subtitles: English only. Anime uses <strong>SDH</strong> tracks. Auto-sync lines subtitles up with the audio through the local ElevenLabs proxy (scribe_v1), with audio analysis as the fallback.</p>` +
    `<p>Mega account: profiles with Catflix (<strong>backend.catflix.mov</strong>) and MeowTV (<strong>api.meowtv.ru</strong>). Bookmarks, Continue Watching and history are loaded from the connected accounts and saved back to both.</p>` +
    `<p>Catalog and artwork: TMDB. Upscaler, spatial audio and subtitle style run on this device.</p></div>`
  );
}

function showSettings(focusSel) {
  state.tab = "settings";
  renderSidebar();
  if (!SETTINGS_TABS.some((t) => t.id === state.settingsTab)) state.settingsTab = "appearance";
  const tab = SETTINGS_TABS.find((t) => t.id === state.settingsTab) || SETTINGS_TABS[0];
  const rows = settingsRows();
  const rowHtml = (r) => {
    const open = state.settingOpen === r.id;
    return (
      `<button class="setting-row${open ? " open" : ""}" data-act="setting-open" data-setting="${r.id}" aria-expanded="${open ? "true" : "false"}">` +
      `<span class="set-ico" aria-hidden="true">${icon(r.ico || "settings")}</span>` +
      `<span class="set-info"><span class="set-name">${esc(r.name)}</span><span class="set-desc">${esc(r.desc)}</span></span>` +
      `<span class="set-value">${r.dot ? `<i class="val-dot" style="background:${esc(r.dot)}"></i>` : ""}${esc(r.value)} ▾</span></button>` +
      (open ? settingPanelHtml(r.id) : "")
    );
  };
  let pane = "";
  if (tab.id === "library") {
    pane = libraryTabHtml();
  } else {
    const groups = [];
    for (const r of rows.filter((x) => x.tab === tab.id)) {
      let g = groups.find((x) => x.name === r.group);
      if (!g) {
        g = { name: r.group, rows: [] };
        groups.push(g);
      }
      g.rows.push(r);
    }
    pane = groups
      .map((g) => `<h3 class="set-group-title">${esc(g.name)}</h3><div class="setting-list">${g.rows.map(rowHtml).join("")}</div>`)
      .join("");
    if (tab.id === "sources") {
      pane += `<p class="note settings-tip">Inside the player, the Sources sheet lists every checked site in this order, grouped by site and then by source (the stream host), with every working stream as its own row. A site with no working stream stays visible with its status.</p>`;
    }
  }
  setView(
    `<section class="view pad settings-view">` +
      `<div class="page-head settings-head"><button class="btn glass small settings-back" type="button" data-act="settings-close">${icon("back")} Back</button><div><h1 class="page-title">Settings</h1><p class="page-lead">Grouped like the sites. Press OK on a row to see examples and pick a value.</p></div></div>` +
      `<div class="settings-tabs" role="tablist" aria-label="Settings sections">` +
      SETTINGS_TABS.map(
        (t) =>
          `<button class="settings-tab${t.id === tab.id ? " active" : ""}" type="button" role="tab" aria-selected="${t.id === tab.id ? "true" : "false"}" data-act="settings-tab" data-settab="${t.id}">${icon(t.icon)}<span>${esc(t.name)}</span></button>`
      ).join("") +
      `</div>` +
      `<div class="settings-pane" role="tabpanel">` +
      `<div class="settings-pane-head"><h2>${esc(tab.name)}</h2><p>${esc(tab.lead)}</p></div>` +
      pane +
      `</div>` +
      `<div class="footer-space"></div></section>`
  );
  const target = focusSel && /^[\[#.]/.test(focusSel) ? viewsEl.querySelector(focusSel) : focusSel ? viewsEl.querySelector(`[data-setting="${focusSel}"]`) : null;
  focal(target || viewsEl.querySelector(".settings-tab.active") || viewsEl.querySelector(".settings-tab"));
  // Checking for updates is automatic; refresh the check when the Library tab opens.
  if (tab.id === "library" && !state.updateAvailable && Date.now() - (Number(store.update.lastCheck) || 0) > 6 * 3600 * 1000) {
    setTimeout(() => checkForUpdates({ quiet: true }), 500);
  }
}

/** Update the open settings panel in place after a choice (no full re-render). */
function refreshSettingChoiceDom(id, value) {
  if (state.tab !== "settings") return;
  viewsEl.querySelectorAll(`[data-act="setting-choice"][data-setting="${id}"]`).forEach((b) => {
    b.classList.toggle("active", String(b.dataset.value) === String(value));
  });
  const row = viewsEl.querySelector(`.setting-row[data-setting="${id}"]`);
  const fresh = settingsRows().find((r) => r.id === id);
  if (row && fresh) {
    const v = row.querySelector(".set-value");
    if (v) v.innerHTML = `${fresh.dot ? `<i class="val-dot" style="background:${esc(fresh.dot)}"></i>` : ""}${esc(fresh.value)} ▾`;
  }
}

/** Choices inside a picker panel (theme, accent, poster size, subtitle style, playback...). */
function applySettingChoice(id, value) {
  const s = store.settings;
  switch (id) {
    case "theme":
      s.theme = value;
      break;
    case "accent":
      s.accent = value;
      break;
    case "cardSize":
      s.cardSize = value;
      break;
    case "cardStyle":
      s.cardStyle = value === "minimal" ? "minimal" : "full";
      break;
    case "upscaler":
      s.upscaler = value;
      break;
    case "spatial":
      s.spatial = value;
      break;
    case "speed":
      s.speed = SPEED_STEPS.includes(Number(value)) ? Number(value) : 1;
      break;
    case "qualityPref":
      s.qualityPref = QUALITY_PREFS.some((q) => q.id === value) ? value : "auto";
      break;
    case "subLang":
      s.subLang = SUB_LANG_STATES[value] ? value : "en";
      break;
    case "subSize":
      s.subSize = Number(value) || 100;
      break;
    case "subBg":
      s.subBg = Number.isFinite(Number(value)) ? Number(value) : 0.6;
      break;
    case "subColor":
      s.subColor = SUB_COLORS.some((c) => c.id === value) ? value : "#ffffff";
      break;
    case "subOutline":
      s.subOutline = value !== "off";
      break;
    case "subDelay":
      s.subDelay = SUB_DELAY_STEPS.includes(Number(value)) ? Number(value) : 0;
      break;
    case "subSdhOnly":
      s.subSdhOnly = value !== "off";
      break;
    case "subAutoSync":
      s.subAutoSync = value !== "off";
      break;
    case "autoSkip":
      s.autoSkip = value === "on";
      break;
    case "autoplayNext":
      s.autoplayNext = value === "on";
      break;
    case "switchWhen":
      s.switchWhen = SWITCH_WHEN_STEPS.includes(Number(value)) ? Number(value) : 30;
      break;
    case "miruroAudio":
      s.miruroAudio = value === "dub" ? "dub" : "sub";
      break;
    case "useMiruro":
      s.useMiruro = value === "on";
      break;
    case "useMeowTV":
      s.useMeowTV = value === "on";
      break;
    case "useCatflix":
      s.useCatflix = value === "on";
      break;
    case "animeSourceFirst":
      s.animeSourceFirst = SOURCE_FIRST_ANIME.some((x) => x.id === value) ? value : "miruro";
      break;
    case "tvSourceFirst":
      s.tvSourceFirst = value === "catflix" ? "catflix" : "meowtv";
      break;
    default:
      return;
  }
  store.saveSettings();
  applySubtitleStyle();
  const notes = {
    cardStyle: `Card style: ${optionName(CARD_STYLES, s.cardStyle)}`,
    speed: `Playback speed: ${s.speed}×`,
    qualityPref: `Preferred quality: ${optionName(QUALITY_PREFS, s.qualityPref)}`,
    subColor: `Subtitle color: ${subColorName(s.subColor)}`,
    subOutline: `Subtitle outline: ${s.subOutline ? "On" : "Off"}`,
    subDelay: `Subtitle sync: ${subDelayLabel(s.subDelay)}`,
    subSdhOnly: `Anime subtitles: SDH ${s.subSdhOnly ? "only" : "off"}`,
    subAutoSync: `Auto-sync subtitles: ${s.subAutoSync ? "On" : "Off"}`,
    autoSkip: `Auto-skip: ${s.autoSkip ? "On" : "Off"}`,
    autoplayNext: `Autoplay next: ${s.autoplayNext ? "On" : "Off"}`,
    switchWhen: `Next episode starts with ${s.switchWhen}s left`,
    miruroAudio: `Anime audio: ${s.miruroAudio === "dub" ? "Dub" : "Sub"}`,
    useMiruro: `Miruro: ${s.useMiruro ? "On" : "Off"}`,
    useMeowTV: `MeowTV: ${s.useMeowTV ? "On" : "Off"}`,
    useCatflix: `Catflix: ${s.useCatflix ? "On" : "Off"}`,
    animeSourceFirst: `Anime source order: ${animeOrderLabel(s.animeSourceFirst)}`,
    tvSourceFirst: `Movies & TV source order: ${tvOrderLabel(s.tvSourceFirst)}`,
  };
  if (notes[id]) toast(notes[id]);
  refreshSettingChoiceDom(id, value);
}

// ---------------------------------------------------------------------------
// In-app updates (Settings > Library & data > Updates)
// ---------------------------------------------------------------------------

function updaterBridge() {
  try {
    return window.ZStreamUpdater || null;
  } catch {
    return null;
  }
}

function updaterInfo() {
  const bridge = updaterBridge();
  try {
    const raw = bridge && bridge.info ? bridge.info() : "";
    const info = raw ? JSON.parse(raw) : null;
    if (info && typeof info === "object") {
      return {
        versionCode: Number(info.versionCode) || 0,
        versionName: String(info.versionName || APP_VERSION),
        canInstall: info.canInstall !== false,
      };
    }
  } catch {}
  return { versionCode: 0, versionName: APP_VERSION, canInstall: true };
}

function normalizeUpdateSource(raw) {
  let text = String(raw || "").trim();
  if (!text) return "";
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) text = "http://" + text;
  let u;
  try {
    u = new URL(text);
  } catch {
    return "";
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return "";
  if (!u.hostname) return "";
  u.hash = "";
  const last = (u.pathname.split("/").pop() || "").trim();
  if (!last || !last.includes(".")) {
    u.pathname = u.pathname.replace(/\/?$/, "/") + "update.json";
  }
  return u.href;
}

function updateSourceLabel() {
  const raw = store.updateUrl();
  if (!raw) return "Not set";
  try {
    const u = new URL(normalizeUpdateSource(raw) || raw);
    return u.host || "Custom";
  } catch {
    return "Custom";
  }
}

function formatBytes(n) {
  const bytes = Number(n) || 0;
  if (bytes <= 0) return "";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function updateErrorMessage(e) {
  const m = String((e && e.message) || e || "").trim();
  if (/^(The |ZStream |This update|Allow |There is|Check )/i.test(m)) return m;
  return "The update link could not be reached. Check that the device is online and the link is correct.";
}

function setUpdateModal({ kicker = "Updates", title, body, actions = "", focus = "", closeSetting = "update-check", busy = false, kind = "update" }) {
  state.modal = { kind, cancelled: false, busy: !!busy, closeSetting };
  modalRoot.innerHTML =
    `<div class="modal update-modal" role="dialog" aria-modal="true" aria-label="${esc(title)}">` +
    `<div class="kicker">${esc(kicker)}</div>` +
    `<h2 class="modal-title">${esc(title)}</h2>` +
    body +
    `<div class="modal-actions" id="update-actions">${actions}</div>` +
    `</div>`;
  modalRoot.hidden = false;
  modalRoot.classList.remove("hidden");
  spatial.setScope(modalRoot.querySelector(".modal"));
  const target = focus
    ? modalRoot.querySelector(focus)
    : modalRoot.querySelector("#update-actions .btn.primary") || modalRoot.querySelector("#update-actions .btn");
  focal(target);
}

function openUpdateSourceModal(opts = {}) {
  const current = store.update.url || "";
  const hint = opts.hint || "Updates are checked automatically from GitHub releases. You only need a link here if you host your own update.json (or the folder that holds update.json and ZStream.apk).";
  setUpdateModal({
    kicker: "Updates",
    title: "Update source",
    kind: "update-source",
    closeSetting: "update-source",
    body:
      `<p class="modal-status">${esc(hint)}</p>` +
      `<label class="field"><span class="field-label">Update link</span>` +
      `<input class="field-input" id="update-url-input" type="url" inputmode="url" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="${esc(DEFAULT_UPDATE_URL || "https://example.com/zstream/update.json")}" value="${esc(current)}"></label>` +
      `<p class="form-error" id="update-source-error" role="alert" hidden></p>`,
    actions:
      (DEFAULT_UPDATE_URL && current ? `<button class="btn" data-update="source-reset">Use default</button>` : "") +
      `<button class="btn" data-update="close">Cancel</button>` +
      `<button class="btn primary" data-update="source-save">Save</button>`,
    focus: "#update-url-input",
  });
  state.updateAfterSource = !!opts.fromCheck;
}

function saveUpdateSource() {
  const input = modalRoot.querySelector("#update-url-input");
  const err = modalRoot.querySelector("#update-source-error");
  const raw = input ? input.value : "";
  const normalized = normalizeUpdateSource(raw);
  if (!normalized) {
    if (err) {
      err.hidden = false;
      err.textContent = "Enter a web address that starts with http:// or https://.";
    }
    if (input) focal(input);
    return;
  }
  store.update.url = normalized;
  store.saveUpdate();
  const checkNow = !!state.updateAfterSource;
  state.updateAfterSource = false;
  closeModal();
  if (state.tab === "settings") showSettings("update-source");
  toast("Update source saved");
  if (checkNow) checkForUpdates();
}

async function checkForUpdates(opts = {}) {
  const quiet = !!opts.quiet;
  const token = ++updateCheckSeq;
  const source = normalizeUpdateSource(store.updateUrl());
  if (!source) {
    if (quiet) return;
    openUpdateSourceModal({ fromCheck: true, hint: "Add the web address of your update file first." });
    return;
  }
  let parsedSource = null;
  try {
    parsedSource = new URL(source);
  } catch {}
  if (!parsedSource || (parsedSource.protocol !== "http:" && parsedSource.protocol !== "https:")) {
    if (quiet) return;
    openUpdateSourceModal({ fromCheck: true, hint: "That update link is not valid. Enter a web address that starts with http:// or https://." });
    return;
  }
  if (/\.apk$/i.test(parsedSource.pathname)) {
    if (quiet) return;
    const info = updaterInfo();
    activeUpdate = { apkUrl: source, sha256: "", versionCode: 0, size: 0, versionName: "", manifestUrl: source, direct: true };
    setUpdateModal({
      kicker: "Updates",
      title: "Install update from link",
      body:
        `<p class="modal-status">ZStream will download this APK, check it, and open the installer. You have ZStream ${esc(info.versionName || APP_VERSION)}.</p>` +
        `<p class="modal-status">The update must be newer than the installed version and signed with the same key.</p>`,
      actions: `<button class="btn" data-update="close">Cancel</button><button class="btn primary" data-update="install">Download and install</button>`,
      focus: '[data-update="install"]',
    });
    return;
  }
  if (!quiet) {
    setUpdateModal({
      title: "Checking for updates",
      body: `<p class="modal-status">Looking for a newer version of ZStream…</p>`,
      actions: `<button class="btn" data-update="close">Cancel</button>`,
    });
  }
  try {
    const res = await httpRequest({ url: source, method: "GET", headers: { accept: "application/json, text/plain, */*" } });
    if (token !== updateCheckSeq) return;
    if (res.status < 200 || res.status >= 300) throw new Error(`The update link replied with error ${res.status}.`);
    let data;
    try {
      data = JSON.parse(String(res.body || ""));
    } catch {
      throw new Error("The update file is not valid JSON.");
    }
    const code = Number(data && data.versionCode);
    const name = String((data && data.versionName) || "").trim() || "New version";
    const sha = String((data && data.sha256) || "").trim().toLowerCase();
    const size = Math.max(0, Number((data && data.size) || 0) || 0);
    let apkUrl;
    try {
      apkUrl = new URL(String((data && data.apkUrl) || "ZStream.apk").trim(), res.finalUrl || source).href;
    } catch {
      throw new Error("The update file has a bad APK link.");
    }
    if (!/^https?:\/\//i.test(apkUrl)) throw new Error("The update file has a bad APK link.");
    if (!Number.isInteger(code) || code <= 0) throw new Error("The update file has no version number.");
    if (!/^[a-f0-9]{64}$/.test(sha)) throw new Error("The update file has no valid checksum.");
    const info = updaterInfo();
    store.update.lastCheck = Date.now();
    store.saveUpdate();
    if (info.versionCode && code <= info.versionCode) {
      state.updateAvailable = null;
      updateGearBadge();
      if (quiet) return;
      setUpdateModal({
        title: "ZStream is up to date",
        body: `<p class="modal-status">You have the newest version: ZStream ${esc(info.versionName || APP_VERSION)}.</p>`,
        actions: `<button class="btn primary" data-update="close">Close</button>`,
        focus: '[data-update="close"]',
      });
      return;
    }
    state.updateAvailable = { versionCode: code, versionName: name, sha256: sha, size, apkUrl, manifestUrl: res.finalUrl || source };
    updateGearBadge();
    if (quiet) {
      const rowVal = viewsEl.querySelector('[data-setting="update-check"] .set-value');
      if (rowVal) rowVal.textContent = `${name} ready ›`;
      if (state.updateNotifiedCode !== code && Number(store.update.seenCode) !== code) {
        state.updateNotifiedCode = code;
        store.update.seenCode = code;
        store.saveUpdate();
        toast(`ZStream ${name} is ready. Open Settings to install it.`, 6000);
      }
      return;
    }
    store.update.seenCode = code;
    store.saveUpdate();
    activeUpdate = { ...state.updateAvailable };
    let notes = "";
    if (Array.isArray(data.notes)) notes = data.notes.filter((x) => typeof x === "string").join(" ").trim();
    else if (typeof data.notes === "string") notes = data.notes.trim();
    const sizeText = size > 0 ? `${formatBytes(size)} · ` : "";
    setUpdateModal({
      kicker: "Update available",
      title: `ZStream ${name}`,
      body:
        `<p class="modal-status">${esc(sizeText)}You have ZStream ${esc(info.versionName || APP_VERSION)}. Install the new version here. Your profiles load their bookmarks, Continue Watching and history from your connected accounts after the update.</p>` +
        `<p class="modal-status">${esc(notes || "The app will download the update, check it, and open the system installer.")}</p>`,
      actions: `<button class="btn" data-update="close">Later</button><button class="btn primary" data-update="install">Install update</button>`,
      focus: '[data-update="install"]',
    });
  } catch (e) {
    if (token !== updateCheckSeq) return;
    if (quiet) return;
    setUpdateModal({
      title: "Could not check for updates",
      body:
        `<p class="modal-status">${esc(updateErrorMessage(e))}</p>` +
        `<p class="modal-status">Updates are checked by themselves, so try again when the device is online. You can also change the update link.</p>`,
      actions:
        `<button class="btn" data-update="open-source">Update source</button>` +
        `<button class="btn" data-update="close">Close</button>` +
        `<button class="btn primary" data-update="retry-check">Try again</button>`,
      focus: '[data-update="retry-check"]',
    });
  }
}

function startUpdateInstall() {
  const u = activeUpdate;
  if (!u) return;
  const bridge = updaterBridge();
  if (!bridge) {
    setUpdateModal({
      title: "Updates on Android only",
      body: `<p class="modal-status">This page can check for updates, but installing works only in the ZStream Android app.</p>`,
      actions: `<button class="btn primary" data-update="close">Close</button>`,
      focus: '[data-update="close"]',
    });
    return;
  }
  try {
    bridge.downloadAndInstall(String(u.apkUrl || ""), String(u.sha256 || ""), Number(u.versionCode) || 0, Number(u.size) || 0);
  } catch (e) {
    setUpdateModal({
      title: "Could not start the update",
      body: `<p class="modal-status">${esc(updateErrorMessage(e))}</p>`,
      actions: `<button class="btn" data-update="close">Close</button><button class="btn primary" data-update="retry-install">Try again</button>`,
      focus: '[data-update="retry-install"]',
    });
    return;
  }
  showUpdateProgress({ state: "downloading", progress: 0 });
}

function showUpdateProgress(ev = {}) {
  const u = activeUpdate || {};
  const stage = String(ev.state || "downloading");
  const name = u.versionName ? `ZStream ${u.versionName}` : "the update";
  const pct = Math.max(0, Math.min(100, Number(ev.progress) || 0));
  let title = "Updating ZStream";
  let status = ev.message || "Downloading the update…";
  let bar = "";
  let actions = "";
  let focus = "";
  let busy = false;

  if (stage === "downloading") {
    busy = true;
    if (u.size > 0) {
      status = `Downloading ${name}… ${Math.round(pct)}% (${formatBytes((u.size * pct) / 100)} of ${formatBytes(u.size)})`;
    } else {
      status = `Downloading ${name}…${pct > 0 ? ` ${Math.round(pct)}%` : ""}`;
    }
    bar = `<div class="update-progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(pct)}"><i id="update-bar-fill" style="width:${Math.max(2, pct)}%"></i></div>`;
    actions = `<button class="btn" data-update="close">Cancel</button>`;
  } else if (stage === "verifying") {
    busy = true;
    status = ev.message || "Checking the update file…";
    bar = `<div class="update-progress"><i id="update-bar-fill" style="width:100%"></i></div>`;
    actions = `<button class="btn" data-update="close">Cancel</button>`;
  } else if (stage === "permission") {
    title = "Allow installs";
    status = ev.message || "Allow ZStream to install apps in the settings that opened. Then come back and press Try again.";
    actions = `<button class="btn" data-update="close">Cancel</button><button class="btn primary" data-update="retry-install">Try again</button>`;
    focus = '[data-update="retry-install"]';
  } else if (stage === "installing") {
    title = "Finish the update";
    status = ev.message || "Confirm the update on your screen to finish.";
    bar = `<div class="update-progress"><i style="width:100%"></i></div>`;
    actions = `<button class="btn" data-update="close">Close</button>`;
  } else if (stage === "success") {
    title = "Update installed";
    status = ev.message || "Update installed. Open ZStream again to use the new version.";
    actions = `<button class="btn" data-update="close">Close</button><button class="btn primary" data-update="restart">Restart ZStream</button>`;
    focus = '[data-update="restart"]';
  } else if (stage === "cancelled") {
    title = "Update cancelled";
    status = "The update stopped. Nothing changed.";
    actions = `<button class="btn primary" data-update="close">Close</button>`;
    focus = '[data-update="close"]';
  } else {
    title = "Update failed";
    status = ev.message || "The update could not be installed. Try again.";
    actions = `<button class="btn" data-update="close">Close</button><button class="btn primary" data-update="retry-install">Try again</button>`;
    focus = '[data-update="retry-install"]';
  }

  const modalOpen = state.modal && state.modal.kind === "update";
  if (modalOpen && state.modal.progressStage === stage && (stage === "downloading" || stage === "verifying")) {
    const st = modalRoot.querySelector("#update-status");
    if (st) st.textContent = status;
    const fill = modalRoot.querySelector("#update-bar-fill");
    if (fill) fill.style.width = `${Math.max(2, pct)}%`;
    const progressEl = modalRoot.querySelector(".update-progress");
    if (progressEl) progressEl.setAttribute("aria-valuenow", String(Math.round(pct)));
    return;
  }
  setUpdateModal({
    title,
    body: `<p class="modal-status" id="update-status">${esc(status)}</p>${bar}`,
    actions,
    focus,
  });
  if (state.modal) {
    state.modal.progressStage = stage;
    state.modal.busy = busy;
  }
}

window.__zsUpdateEvent = (ev) => {
  if (!ev || typeof ev !== "object") return;
  if (!activeUpdate) return;
  if (!state.modal || state.modal.kind !== "update") return;
  showUpdateProgress(ev);
};

// ---------------------------------------------------------------------------
// Account (Catflix sign-in)
// ---------------------------------------------------------------------------

function avatarHtml(profile, size = 40, iconSize = 0) {
  const p = profile || {};
  const a = /^#[0-9a-f]{6}$/i.test(String(p.colorA || "")) ? p.colorA : "#ff8a2a";
  const b = /^#[0-9a-f]{6}$/i.test(String(p.colorB || "")) ? p.colorB : "#0a54ff";
  const ic = iconSize || Math.round(size * 0.56);
  return (
    `<span class="avatar" style="width:${size}px;height:${size}px;background:linear-gradient(135deg, ${a}, ${b})">` +
    `<svg viewBox="0 0 24 24" width="${ic}" height="${ic}" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${profileIconMarkup(p.icon)}</svg></span>`
  );
}

function accountState() {
  if (!state.account) {
    state.account = {
      busy: false,
      error: "",
      creating: false,
      editor: {
        name: "",
        colorA: PROFILE_COLORS[0].id,
        colorB: PROFILE_COLORS[1].id,
        icon: PROFILE_ICONS[0].id,
      },
      catflix: { mode: "login", form: { username: "", password: "", confirm: "", device: account.deviceName() } },
      meowtv: { mode: "login", form: { identifier: "", email: "", username: "", displayName: "", password: "", confirm: "" } },
    };
  }
  return state.account;
}

function cycleProfileValue(list, id) {
  const i = list.findIndex((x) => x.id === id);
  return list[(i + 1) % list.length];
}
function listName(list, id) {
  return (list.find((x) => x.id === id) || list[0]).name;
}

function svcField(svc, f, key, label, type, extra = "") {
  return (
    `<label class="field"><span class="field-label">${esc(label)}</span>` +
    `<input class="field-input" data-svc="${esc(svc)}" data-field="${esc(key)}" type="${type}" value="${esc(f[key] || "")}" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" ${extra}></label>`
  );
}

function catflixFormHtml(a) {
  const cf = a.catflix;
  const f = cf.form;
  const login = cf.mode === "login";
  const err = a.error || "";
  return (
    `<div class="svc-card"><div class="svc-head"><span class="svc-logo cf">C</span><div><h3>Catflix</h3><p class="svc-sub">Bookmarks, Continue Watching and watch history from your Catflix account</p></div></div>` +
    `<div class="account-tabs" role="tablist">` +
    `<button class="chip${login ? " active" : ""}" type="button" data-act="svc-mode" data-svc="catflix" data-mode="login">Sign in</button>` +
    `<button class="chip${!login ? " active" : ""}" type="button" data-act="svc-mode" data-svc="catflix" data-mode="register">Create account</button>` +
    `</div>` +
    `<form id="catflix-form" class="svc-form" autocomplete="off" novalidate>` +
    (login
      ? svcField("catflix", f, "username", "Catflix username", "text", "data-autofocus") +
        svcField("catflix", f, "password", "Password", "password") +
        svcField("catflix", f, "device", "Device name", "text", 'placeholder="Fire TV"')
      : svcField("catflix", f, "username", "Pick a username", "text", "data-autofocus") +
        svcField("catflix", f, "password", "Password (8 or more characters)", "password") +
        svcField("catflix", f, "confirm", "Confirm password", "password") +
        svcField("catflix", f, "device", "Device name", "text", 'placeholder="Fire TV"')) +
    `<p class="form-error" id="catflix-error" role="alert"${err ? "" : " hidden"}>${esc(err)}</p>` +
    `<button class="btn primary" type="submit" id="catflix-submit"${a.busy ? " disabled" : ""}>${a.busy ? "Please wait…" : login ? "Sign in to Catflix" : "Create Catflix account"}</button>` +
    `</form></div>`
  );
}

function meowtvFormHtml(a) {
  const mw = a.meowtv;
  const f = mw.form;
  const login = mw.mode === "login";
  const err = a.error || "";
  return (
    `<div class="svc-card"><div class="svc-head"><span class="svc-logo mw">M</span><div><h3>MeowTV</h3><p class="svc-sub">Watchlist and Continue Watching from your MeowTV account</p></div></div>` +
    `<div class="account-tabs" role="tablist">` +
    `<button class="chip${login ? " active" : ""}" type="button" data-act="svc-mode" data-svc="meowtv" data-mode="login">Sign in</button>` +
    `<button class="chip${!login ? " active" : ""}" type="button" data-act="svc-mode" data-svc="meowtv" data-mode="register">Create account</button>` +
    `</div>` +
    `<form id="meowtv-form" class="svc-form" autocomplete="off" novalidate>` +
    (login
      ? svcField("meowtv", f, "identifier", "Email or username", "text", "data-autofocus") +
        svcField("meowtv", f, "password", "Password", "password")
      : svcField("meowtv", f, "email", "Email", "email", "data-autofocus") +
        svcField("meowtv", f, "username", "Username", "text") +
        svcField("meowtv", f, "displayName", "Display name", "text") +
        svcField("meowtv", f, "password", "Password (8 or more characters)", "password") +
        svcField("meowtv", f, "confirm", "Confirm password", "password")) +
    `<p class="form-error" id="meowtv-error" role="alert"${err ? "" : " hidden"}>${esc(err)}</p>` +
    (login ? `<p class="note svc-hint">MeowTV asks for a small proof-of-work captcha. ZStream solves it for you when you press sign in.</p>` : "") +
    `<button class="btn primary" type="submit" id="meowtv-submit"${a.busy ? " disabled" : ""}>${a.busy ? "Please wait…" : login ? "Sign in to MeowTV" : "Create MeowTV account"}</button>` +
    `</form></div>`
  );
}

function catflixConnectedHtml(a, cf) {
  const s = cf.session || {};
  const device = s.device || account.deviceName() || "This device";
  let expiry = "";
  if (s.expiresAt) {
    const t = new Date(s.expiresAt);
    if (!isNaN(t.getTime())) expiry = `Session until ${t.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}`;
  }
  return (
    `<div class="svc-card connected"><div class="svc-head"><span class="svc-logo cf">C</span><div><h3>Catflix</h3><p class="svc-sub">@${esc(cf.user.username || cf.user.nickname || "account")}</p></div><span class="ppill ok">${icon("check")} Connected</span></div>` +
    `<div class="profile-chips"><span class="ppill">${icon("tv")} ${esc(device)}</span>${expiry ? `<span class="ppill">${icon("clock")} ${esc(expiry)}</span>` : ""}<span class="ppill">${icon("bookmark")} Bookmarks</span><span class="ppill">${icon("play")} Progress</span><span class="ppill">${icon("clock")} Watch history</span></div>` +
    `<div class="svc-actions"><button class="btn danger small" type="button" data-act="catflix-logout"${a.busy ? " disabled" : ""}>${icon("logout")} Sign out of Catflix</button></div></div>`
  );
}

function meowtvConnectedHtml(a, mw) {
  const u = mw.user || {};
  return (
    `<div class="svc-card connected"><div class="svc-head"><span class="svc-logo mw">M</span><div><h3>MeowTV</h3><p class="svc-sub">@${esc(u.username || u.displayName || "account")}${u.email ? ` · ${esc(u.email)}` : ""}</p></div><span class="ppill ok">${icon("check")} Connected</span></div>` +
    `<div class="profile-chips"><span class="ppill">${icon("bookmark")} Watchlist</span><span class="ppill">${icon("play")} Continue Watching</span></div>` +
    `<div class="svc-actions"><button class="btn danger small" type="button" data-act="meowtv-logout"${a.busy ? " disabled" : ""}>${icon("logout")} Sign out of MeowTV</button></div></div>`
  );
}

function setupTilesHtml() {
  const s = store.settings;
  const theme = themeOf(s.theme);
  const accent = ACCENTS.find((x) => x.id === (s.accent || "")) || ACCENTS[0];
  const rows = settingsRows();
  const val = Object.fromEntries(rows.map((r) => [r.id, r.value]));
  const tile = (id, name, value, dot) =>
    `<button class="setup-tile" type="button" data-act="open-setting" data-setting="${id}">` +
    `<span class="setup-label">${esc(name)}</span>` +
    `<span class="setup-val">${dot ? `<i class="val-dot" style="background:${esc(dot)}"></i>` : ""}${esc(value)}</span></button>`;
  return (
    tile("theme", "Theme", val.theme, theme.accent) +
    tile("accent", "Accent", accent.name, s.accent || theme.accent) +
    tile("cardSize", "Poster size", val.cardSize) +
    tile("upscaler", "Upscaler", val.upscaler) +
    tile("spatial", "Spatial audio", val.spatial) +
    tile("subLang", "Subtitles", val.subLang) +
    tile("subSize", "Subtitle size", val.subSize) +
    tile("autoSkip", "Auto-skip", val.autoSkip) +
    tile("miruroAudio", "Anime audio", val.miruroAudio)
  );
}

function serviceBadges(p) {
  const s = (p && p.services) || {};
  const out = [];
  if (s.catflix) out.push(`<span class="svc-badge cf">Catflix</span>`);
  if (s.meowtv) out.push(`<span class="svc-badge mw">MeowTV</span>`);
  if (!out.length) out.push(`<span class="svc-badge off">Not connected</span>`);
  return out.join("");
}

/** Avatar + name + color/icon buttons. Used on the new-profile card and the edit modal. */
function profileEditorHtml(ed) {
  ed = ed || {};
  const colorA = PROFILE_COLORS.find((c) => c.id === ed.colorA) || PROFILE_COLORS[0];
  const colorB = PROFILE_COLORS.find((c) => c.id === ed.colorB) || PROFILE_COLORS[1];
  return (
    `<div class="profile-editor">` +
    `<div class="profile-avatar big">${avatarHtml({ colorA: colorA.id, colorB: colorB.id, icon: ed.icon }, 86)}</div>` +
    `<div class="profile-editor-fields">` +
    `<label class="field"><span class="field-label">Profile name</span>` +
    `<input class="field-input" id="profile-name-input" data-editor="name" type="text" maxlength="24" placeholder="For example Alex" value="${esc(ed.name || "")}" autocomplete="off" autocapitalize="words"></label>` +
    `<div class="avatar-controls">` +
    `<button class="btn small glass" type="button" data-act="editor-cycle" data-key="colorA"><i class="dot" style="background:${colorA.id}"></i> Color one: ${esc(colorA.name)}</button>` +
    `<button class="btn small glass" type="button" data-act="editor-cycle" data-key="colorB"><i class="dot" style="background:${colorB.id}"></i> Color two: ${esc(colorB.name)}</button>` +
    `<button class="btn small glass" type="button" data-act="editor-cycle" data-key="icon">Icon: ${esc(listName(PROFILE_ICONS, ed.icon))}</button>` +
    `</div></div></div>`
  );
}

function accountHubHtml() {
  const a = accountState();
  const p = account.active();
  if (!p) return "";
  const cf = p.services.catflix;
  const mw = p.services.meowtv;
  const connected = !!(cf || mw);
  const st = sync.status || {};
  const cont = continueCards(true);
  const savedHtml = savedGroupsHtml(true);
  const savedCount = store.myList.filter((it) => it && it.key).length;
  const historyCount = store.historyList().length;
  const syncLine =
    st.state === "syncing"
      ? "Syncing with your accounts…"
      : st.lastSync
      ? `Last synced ${timeAgo(st.lastSync)}${st.error ? ` · ${st.error}` : ""}`
      : connected
      ? "Not synced yet. Press Sync now."
      : "Connect Catflix or MeowTV to load your watch data from your account.";
  const noneYet = !cont.length && !savedCount && !connected;
  return (
    `<div class="profile-hero account-hero">` +
    `<div class="profile-glow" aria-hidden="true"></div>` +
    `<div class="profile-avatar">${avatarHtml(p, 92)}</div>` +
    `<div class="profile-info">` +
    `<div class="kicker">Mega account profile</div>` +
    `<h2 class="profile-name">${esc(p.name)}</h2>` +
    `<div class="profile-username">${esc(account.username ? `@${account.username}` : "No account connected yet")}</div>` +
    `<div class="profile-chips">${serviceBadges(p)}${st.lastSync ? `<span class="ppill">${icon("refresh")} ${esc(timeAgo(st.lastSync))}</span>` : ""}</div>` +
    `<p class="note account-sync-line">${esc(syncLine)}</p>` +
    `</div>` +
    `<div class="profile-actions">` +
    `<button class="btn glass small" type="button" data-act="profile-rename">${icon("user")} Edit profile</button>` +
    `<button class="btn glass small" type="button" data-act="profile-switch-open">${icon("layers")} Who's watching?</button>` +
    `<button class="btn primary small" type="button" data-act="account-sync"${a.busy ? " disabled" : ""}>${icon("refresh")} Sync now</button>` +
    `</div></div>` +
    (a.error ? `<p class="form-error account-error" role="alert">${esc(a.error)}</p>` : "") +
    `<div class="svc-grid">` + (cf ? catflixConnectedHtml(a, cf) : catflixFormHtml(a)) + (mw ? meowtvConnectedHtml(a, mw) : meowtvFormHtml(a)) + `</div>` +
    `<p class="note account-foot">Bookmarks, Continue Watching, watch history and playback positions are loaded from the accounts connected to this profile and saved back to them. This device keeps only an offline cache.</p>` +
    `<h2 class="section-title"><span class="rail-idx live">${icon("play")}</span>Continue Watching <span class="count">${cont.length}</span></h2>` +
    (cont.length ? `<div class="rail-row tight">${cont.join("")}</div>` : emptyInline("Nothing in progress yet", connected ? "Start a movie or an episode. Your place is saved to your connected accounts." : "Connect Catflix or MeowTV, then start watching.")) +
    `<div class="section-actions"><button class="btn glass small" type="button" data-act="open-history">${icon("clock")} Watch history (${historyCount})</button></div>` +
    `<h2 class="section-title"><span class="rail-idx">${icon("bookmark")}</span>Bookmarks <span class="count">${savedCount}</span></h2>` +
    (savedCount ? savedHtml : emptyInline("No bookmarks yet", connected ? "Open any title and press My List. It is saved to your connected accounts." : "Connect an account to load your bookmarks.")) +
    `<h2 class="section-title"><span class="rail-idx">${icon("settings")}</span>Your settings</h2>` +
    `<div class="setup-panel">` +
    `<div class="setup-head"><p class="note">These apply on this device. Press a tile to change it.</p>` +
    `<button class="btn small primary" type="button" data-act="open-settings"${noneYet ? " data-autofocus" : ""}>${icon("settings")} Open Settings</button></div>` +
    `<div class="setup-grid">${setupTilesHtml()}</div>` +
    `</div>` +
    `<div class="account-bottom">` +
    `<button class="btn glass small" type="button" data-act="profile-switch-open">${icon("layers")} Switch profile</button>` +
    `<button class="btn glass small" type="button" data-act="profile-create-open">${icon("plus")} New profile</button>` +
    (account.hasAny ? `<button class="btn danger small" type="button" data-act="account-logout-all"${a.busy ? " disabled" : ""}>${icon("logout")} Log out of all accounts</button>` : "") +
    `</div>`
  );
}

function showAccount(focusSel) {
  state.tab = "account";
  if (state.profilePick) {
    state.profilePick = false;
    document.body.classList.remove("picking");
  }
  renderSidebar();
  const a = accountState();
  const p = account.active();
  let body = "";
  if (a.creating || !p) {
    body =
      `<div class="page-head"><div><h1 class="page-title">${p ? "New profile" : "Welcome to ZStream"}</h1>` +
      `<p class="page-lead">Make a profile for each viewer. Then connect a Catflix account, a MeowTV account, or both. Everything you watch is loaded from those accounts.</p></div></div>` +
      `<form id="profile-create-form" class="account-card create-card" autocomplete="off" novalidate>` +
      profileEditorHtml(a.editor) +
      `<p class="form-error" id="profile-error" role="alert" hidden></p>` +
      `<div class="row create-actions"><button class="btn primary big" type="submit" id="profile-create-submit">${icon("plus")} Create profile</button>` +
      (p ? `<button class="btn glass" type="button" data-act="profile-create-cancel">Cancel</button>` : account.profiles.length ? `<button class="btn glass" type="button" data-act="profile-switch-open">I already have a profile</button>` : "") +
      `</div>` +
      `<p class="note account-foot">Nothing is stored only on this device. Watch history, Continue Watching and My List are loaded from your connected accounts and saved back to them.</p>` +
      `</form>`;
  } else {
    body =
      `<div class="page-head"><div><h1 class="page-title">Account</h1><p class="page-lead">One place for your profiles, Catflix and MeowTV accounts, sync, bookmarks and watch history.</p></div></div>` +
      accountHubHtml();
  }
  setView(`<section class="view pad account-view">` + body + `<div class="footer-space"></div></section>`);
  const target = focusSel ? viewsEl.querySelector(focusSel) : null;
  focal(target || viewsEl.querySelector("[data-autofocus]") || viewsEl.querySelector("button, input"));
}

function createProfileFromEditor() {
  const a = accountState();
  const ed = a.editor;
  const n = account.profiles.length;
  const name = String(ed.name || "").trim() || `Viewer ${n + 1}`;
  const p = account.addProfile({ name, colorA: ed.colorA, colorB: ed.colorB, icon: ed.icon });
  a.creating = false;
  a.error = "";
  a.editor = {
    name: "",
    colorA: PROFILE_COLORS[(n + 1) % PROFILE_COLORS.length].id,
    colorB: PROFILE_COLORS[(n + 3) % PROFILE_COLORS.length].id,
    icon: PROFILE_ICONS[(n + 1) % PROFILE_ICONS.length].id,
  };
  store.switchScope(account.scopeId());
  sync.reset();
  toast(`Profile "${p.name}" created. Connect an account to load its watch data.`, 4200);
  renderSidebar();
  showAccount("#catflix-form [data-field='username']");
}

async function submitCatflixForm() {
  const a = accountState();
  if (a.busy) return;
  const cf = a.catflix;
  const f = cf.form;
  const register = cf.mode === "register";
  if (register && String(f.password || "") !== String(f.confirm || "")) {
    a.error = "Passwords do not match.";
    showAccount("#catflix-form [data-field='confirm']");
    return;
  }
  a.error = "";
  a.busy = true;
  showAccount("#catflix-submit");
  try {
    await account.signInCatflix({ mode: cf.mode, username: f.username, password: f.password, device: f.device });
    a.busy = false;
    f.password = "";
    f.confirm = "";
    cf.form.device = account.deviceName();
    toast(register ? "Catflix account created" : "Catflix connected");
    await runAccountSync({ silent: false, noRefresh: true });
    renderSidebar();
    if (state.tab === "account") showAccount("[data-act='account-sync']");
    else refreshAfterSync();
  } catch (e) {
    a.busy = false;
    a.error = (e && e.message) || "Something went wrong. Try again.";
    if (state.tab === "account") showAccount("#catflix-submit");
  }
}

async function submitMeowTVForm() {
  const a = accountState();
  if (a.busy) return;
  const mw = a.meowtv;
  const f = mw.form;
  const register = mw.mode === "register";
  if (register && String(f.password || "") !== String(f.confirm || "")) {
    a.error = "Passwords do not match.";
    showAccount("#meowtv-form [data-field='confirm']");
    return;
  }
  a.error = "";
  a.busy = true;
  showAccount("#meowtv-submit");
  try {
    if (register) {
      await account.signUpMeowTV({ email: f.email, username: f.username, displayName: f.displayName, password: f.password });
    } else {
      await account.signInMeowTV({ identifier: f.identifier, password: f.password });
    }
    a.busy = false;
    f.password = "";
    f.confirm = "";
    toast(register ? "MeowTV account created" : "MeowTV connected");
    await runAccountSync({ silent: false, noRefresh: true });
    renderSidebar();
    if (state.tab === "account") showAccount("[data-act='account-sync']");
    else refreshAfterSync();
  } catch (e) {
    a.busy = false;
    a.error = (e && e.message) || "Something went wrong. Try again.";
    if (state.tab === "account") showAccount("#meowtv-submit");
  }
}

/** After a sign-out, cached account data is dropped and the remaining service is loaded fresh. */
async function afterServiceSignOut(service) {
  const a = accountState();
  a.busy = false;
  store.replaceData({ myList: [], progress: {}, history: {} });
  sync.reset();
  toast(service === "catflix" ? "Signed out of Catflix" : "Signed out of MeowTV");
  renderSidebar();
  if (account.loggedIn) {
    if (state.tab === "account") showAccount();
    await runAccountSync({ silent: true });
  }
  if (state.tab === "account") showAccount();
  else refreshAfterSync();
}

async function signOutService(service) {
  const a = accountState();
  if (a.busy) return;
  a.busy = true;
  a.error = "";
  showAccount(`[data-act='${service}-logout']`);
  try {
    if (service === "catflix") await account.signOutCatflix();
    else await account.signOutMeowTV();
  } catch {}
  await afterServiceSignOut(service);
}

async function logoutAllAccounts() {
  const a = accountState();
  if (a.busy) return;
  a.busy = true;
  showAccount("[data-act='account-logout-all']");
  try {
    await account.logoutAll();
  } catch {}
  a.busy = false;
  store.replaceData({ myList: [], progress: {}, history: {} });
  sync.reset();
  toast("Signed out of all accounts");
  renderSidebar();
  showAccount();
}

async function manualAccountSync() {
  const a = accountState();
  if (a.busy) return;
  a.busy = true;
  a.error = "";
  showAccount("[data-act='account-sync']");
  const res = await runAccountSync({ silent: true, noRefresh: true });
  a.busy = false;
  if (res && res.ok) {
    toast(res.partial ? `Synced, with a problem: ${(res.errors || []).join(" · ")}` : "Synced with your accounts", 3800);
  } else if (res && res.skipped) toast("Connect Catflix or MeowTV first");
  else toast((res && res.errors && res.errors[0]) || "Could not load account data", 4200);
  if (state.tab === "account") showAccount("[data-act='account-sync']");
  else refreshAfterSync();
}

function openProfileEdit() {
  const p = account.active();
  if (!p) return;
  state.profileEdit = { id: p.id, name: p.name, colorA: p.colorA, colorB: p.colorB, icon: p.icon };
  state.modal = { kind: "profile-edit", closeSetting: "", cancelled: false };
  modalRoot.innerHTML =
    `<div class="modal profile-edit-modal" role="dialog" aria-modal="true" aria-label="Edit profile">` +
    `<div class="kicker">Profile</div><h2 class="modal-title">Edit profile</h2>` +
    `<div id="profile-edit-body">${profileEditorHtml(state.profileEdit)}</div>` +
    `<p class="form-error" id="profile-edit-error" role="alert" hidden></p>` +
    `<div class="modal-actions"><button class="btn" type="button" data-act="profile-edit-cancel">Cancel</button><button class="btn primary" type="button" data-act="profile-edit-save">Save</button></div>` +
    `</div>`;
  modalRoot.hidden = false;
  modalRoot.classList.remove("hidden");
  spatial.setScope(modalRoot.querySelector(".modal"));
  focal(modalRoot.querySelector("#profile-name-input"));
}

function saveProfileEdit() {
  const ed = state.profileEdit;
  if (!ed) return;
  const name = String(ed.name || "").trim();
  const err = modalRoot.querySelector("#profile-edit-error");
  if (!name) {
    if (err) {
      err.hidden = false;
      err.textContent = "Type a profile name.";
    }
    focal(modalRoot.querySelector("#profile-name-input"));
    return;
  }
  account.updateProfile(ed.id, { name, colorA: ed.colorA, colorB: ed.colorB, icon: ed.icon });
  state.profileEdit = null;
  closeModal();
  toast("Profile updated");
  if (state.tab === "account") showAccount("[data-act='profile-rename']");
  else renderSidebar();
}

function cancelProfileEdit() {
  state.profileEdit = null;
  closeModal();
  if (state.tab === "account") focal(viewsEl.querySelector("[data-act='profile-rename']"));
}

// ---------------------------------------------------------------------------
// Detail page
// ---------------------------------------------------------------------------

function shapeTmdbEpisodes(sdata) {
  return ((sdata && sdata.episodes) || []).map((e) => ({
    number: Number(e.episode_number),
    title: e.name || "",
    still: img(e.still_path, "w300"),
    airDate: e.air_date || "",
    overview: e.overview || "",
  }));
}

function currentEpisodes(d) {
  if (!d) return [];
  if (d.item.source === "miruro") return d.miruroEpisodes || [];
  return d.episodes || [];
}

function firstEpisodeNumber(d) {
  const eps = currentEpisodes(d);
  return eps.length ? Number(eps[0].number) : 1;
}

async function openDetail(item, opts = {}) {
  if (!item) return;
  stopHeroTimer();
  const token = ++detailToken;
  const saved = store.getProgress(item.key);
  const d = {
    item,
    loading: true,
    error: null,
    detail: null,
    seasons: [],
    season: opts.play && opts.play.season ? Number(opts.play.season) : saved && saved.season ? Number(saved.season) : 1,
    playTarget: opts.play || null,
    seasonData: null,
    episodes: [],
    miruroEpisodes: null,
    episodesShown: EP_CHUNK,
    loadingSeason: false,
    autoPlay: !!opts.autoPlay,
  };
  state.detail = d;
  mainEl.scrollTop = 0;
  setView(
    `<section class="view detail-view"><div class="loading-view"><div class="spinner"></div><p>Loading ${esc(item.title)}…</p></div></section>`
  );

  if (item.source === "miruro") {
    try {
      if (!item.miruroId || !item.slug) throw new Error("Missing Miruro id");
      const eps = await miruroEpisodes(item.miruroId, item.slug, 1, "sub");
      if (token !== detailToken) return;
      d.miruroEpisodes = eps.map((e) => ({ ...e, still: e.image || "" }));
      d.loading = false;
      renderDetail();
      afterDetailRender();
    } catch (e) {
      if (token !== detailToken) return;
      d.loading = false;
      d.error = (e && e.message) || String(e);
      renderDetail();
    }
    return;
  }

  try {
    const raw = await tmdb.detail(item.type, item.id);
    if (token !== detailToken) return;
    const norm = normalizeItem({ ...raw, media_type: item.type }, item.type);
    const merged = {
      ...item,
      ...norm,
      key: item.key,
      overview: raw.overview || item.overview || "",
      imdbId: (raw.external_ids && raw.external_ids.imdb_id) || null,
      genres: (raw.genres || []).map((g) => g.name),
      runtime: raw.runtime || (raw.episode_run_time && raw.episode_run_time[0]) || null,
      miruro: null,
    };
    d.item = merged;
    d.detail = raw;
    if (item.type === "tv") {
      d.seasons = seasonsOf(raw);
      if (!d.playTarget && saved && saved.season && d.seasons.some((s) => s.number === Number(saved.season))) d.season = Number(saved.season);
      else if (!d.playTarget && d.seasons.length) d.season = d.seasons[0].number;
      const sdata = await tmdb.season(item.id, d.season);
      if (token !== detailToken) return;
      d.seasonData = sdata;
      d.episodes = shapeTmdbEpisodes(sdata);
    }
    d.loading = false;
    renderDetail();
    afterDetailRender();
  } catch (e) {
    if (token !== detailToken) return;
    d.loading = false;
    d.error = (e && e.message) || String(e);
    renderDetail();
  }
}

function afterDetailRender() {
  const d = state.detail;
  if (!d) return;
  if (d.error) {
    focal(viewsEl.querySelector('[data-act="detail-retry"]'));
    return;
  }
  if (d.autoPlay) {
    d.autoPlay = false;
    playFromDetail();
    return;
  }
  focal(viewsEl.querySelector("#detail-play"));
}

function renderDetail() {
  const d = state.detail;
  if (!d) return;
  const item = d.item;
  itemIndex.set(item.key, item);
  if (d.error) {
    setView(
      `<section class="view pad"><div class="empty-state"><h2>${esc(item.title)}</h2>` +
        `<p class="note">Could not load details: ${esc(d.error)}</p>` +
        `<div class="row"><button class="btn primary" data-act="detail-retry" data-key="${esc(item.key)}">Try Again</button>` +
        `<button class="btn" data-act="go-home">Go Home</button></div></div></section>`
    );
    return;
  }
  const inList = store.inMyList(item.key);
  const isTv = item.type === "tv";
  const saved = store.getProgress(item.key);
  const isMiruro = item.source === "miruro";
  const eps = currentEpisodes(d);
  let playLabel;
  const pt = d.playTarget;
  if (pt && isTv) {
    playLabel = isMiruro ? `Play Episode ${pt.episode}` : `Play S${pt.season || 1} E${pt.episode}`;
  } else if (pt && !isTv) {
    playLabel = saved && saved.t > 10 ? "Resume" : "Play";
  } else if (saved && saved.nextUp && saved.episode && isTv) {
    playLabel = isMiruro ? `Play Episode ${saved.episode}` : `Play S${saved.season || 1} E${saved.episode}`;
  } else if (saved && saved.t > 10 && saved.episode) {
    playLabel = isMiruro ? `Resume Episode ${saved.episode}` : `Resume S${saved.season || 1} E${saved.episode}`;
  } else if (saved && saved.t > 10 && !isTv) {
    playLabel = "Resume";
  } else if (isTv) {
    const first = firstEpisodeNumber(d);
    playLabel = isMiruro ? `Play Episode ${first}` : `Play S${d.season} E${first}`;
  } else {
    playLabel = "Play";
  }

  const metaParts = [];
  if (item.year) metaParts.push(item.year);
  if (item.rating) metaParts.push(`★ ${item.rating}`);
  if (isMiruro) {
    if (item.format) metaParts.push(item.format);
    if (item.episodeCount) metaParts.push(`${item.episodeCount} episodes`);
  } else if (isTv) {
    if (d.seasons.length) metaParts.push(`${d.seasons.length} season${d.seasons.length === 1 ? "" : "s"}`);
  } else if (item.runtime) {
    metaParts.push(`${item.runtime} min`);
  }
  if (item.genres && item.genres.length) metaParts.push(item.genres.slice(0, 3).join(", "));

  const kicker = isMiruro || item.isAnime ? (isTv ? "Anime series" : "Anime film") : isTv ? "TV series" : "Movie";
  const bg = item.backdrop || item.poster || "";

  let body = "";
  if (isTv) {
    const seasonChips =
      !isMiruro && d.seasons.length
        ? `<div class="season-bar">${d.seasons
            .map(
              (s) =>
                `<button class="chip${s.number === d.season ? " active" : ""}" data-act="season" data-season="${s.number}">${esc(
                  s.name || "Season " + s.number
                )}</button>`
            )
            .join("")}</div>`
        : "";
    const shown = eps.slice(0, d.episodesShown);
    const curEp = saved ? Number(saved.episode) : -1;
    const watchedSeason = isMiruro ? 1 : d.season;
    const epRows = shown
      .map((e) => {
        const n = Number(e.number);
        const watched = store.isWatched(item.key, watchedSeason, n);
        return (
          `<button class="episode${n === curEp ? " active" : ""}${watched ? " watched" : ""}" data-act="episode" data-episode="${n}">` +
          (e.still
            ? `<img loading="lazy" class="ep-still" src="${esc(e.still)}" data-fallback="Episode ${n}" alt="">`
            : `<span class="ep-num">${e.number}</span>`) +
          `<span class="ep-info"><span class="ep-title">Episode ${esc(e.number)}${e.title ? ` · ${esc(e.title)}` : ""}</span>` +
          (watched ? `<span class="ep-meta ep-watched">${icon("check")} Watched</span>` : "") +
          (e.airDate ? `<span class="ep-meta">${esc(e.airDate)}</span>` : "") +
          (e.overview ? `<span class="ep-overview">${esc(e.overview)}</span>` : "") +
          `</span></button>`
        );
      })
      .join("");
    const more =
      eps.length > shown.length
        ? `<div class="more-wrap"><button class="btn more-btn" data-act="more-episodes">Show more episodes (${eps.length - shown.length} left)</button></div>`
        : "";
    const seasonNote = d.loadingSeason ? `<div class="loading-inline"><div class="spinner small"></div> Loading episodes…</div>` : "";
    body = `<div class="detail-body">${seasonChips}${seasonNote}<div class="episode-list">${
      epRows || `<p class="note">No episodes listed for this season.</p>`
    }</div>${more}</div>`;
  }

  setView(
    `<section class="view detail-view">` +
      `<div class="detail-hero"${bg ? ` style="--bg-img:url('${esc(bg)}')"` : ""}>` +
      `<div class="detail-info">` +
      `<div class="kicker">${esc(kicker)}</div>` +
      `<h1>${esc(item.title)}</h1>` +
      `<div class="hero-chips">${metaParts.map((p) => `<span class="hchip">${esc(p)}</span>`).join("")}</div>` +
      `<p class="overview">${esc(item.overview || "No overview available.")}</p>` +
      `<div class="hero-actions">` +
      `<button class="btn primary big" id="detail-play" data-act="play-detail" data-key="${esc(item.key)}" data-autofocus>${icon("play")} ${esc(playLabel)}</button>` +
      `<button class="btn glass" data-act="toggle-list" data-key="${esc(item.key)}">${icon(inList ? "check" : "plus")} ${inList ? "In My List" : "My List"}</button>` +
      `<button class="btn glass" data-act="go-back">${icon("back")} Back</button>` +
      `</div></div></div>` +
      body +
      `</section>`
  );
}

async function changeSeason(n) {
  const d = state.detail;
  if (!d || d.item.source !== "tmdb" || d.item.type !== "tv") return;
  const token = detailToken;
  d.season = n;
  d.episodes = [];
  d.episodesShown = EP_CHUNK;
  d.loadingSeason = true;
  renderDetail();
  try {
    const sdata = await tmdb.season(d.item.id, n);
    if (token !== detailToken || state.detail !== d) return;
    d.seasonData = sdata;
    d.episodes = shapeTmdbEpisodes(sdata);
    d.loadingSeason = false;
    renderDetail();
    focal(viewsEl.querySelector(`.chip[data-season="${n}"]`));
  } catch (e) {
    if (token !== detailToken || state.detail !== d) return;
    d.loadingSeason = false;
    toast("Could not load that season");
    renderDetail();
  }
}

// ---------------------------------------------------------------------------
// Playback start / resume
// ---------------------------------------------------------------------------

async function playFromDetail() {
  const d = state.detail;
  if (!d || !d.item || d.error) return;
  if (state.modal) return;
  const item = d.item;
  const isTv = item.type === "tv";
  // A Watch history row names the exact movie or episode to play.
  const pt = d.playTarget;
  if (pt) {
    d.playTarget = null;
    await startPlayback({ item, season: Number(pt.season) || 1, episode: Number(pt.episode) || 1, startAt: Number(pt.startAt) || 0 });
    return;
  }
  const saved = store.getProgress(item.key);
  let season = 1;
  let episode = 1;
  let startAt = 0;
  if (isTv) {
    season = saved && saved.season ? Number(saved.season) : d.season || 1;
    if (item.source === "miruro") {
      season = 1;
      episode = saved && saved.episode ? Number(saved.episode) : firstEpisodeNumber(d);
    } else {
      episode = saved && saved.episode ? Number(saved.episode) : firstEpisodeNumber(d);
    }
    if (saved && saved.t > 10 && Number(saved.episode) === Number(episode)) startAt = saved.t;
  } else if (saved && saved.t > 10) {
    startAt = saved.t;
  }
  await startPlayback({ item, season, episode, startAt });
}

function openFindModal(item, season, episode) {
  const isMiruroItem = item.source === "miruro";
  const provs = sourcePlan(item);
  const names = SITE_NAMES;
  const isTv = item.type === "tv";
  const epText = isTv ? (isMiruroItem ? `Episode ${episode}` : `S${season} · E${episode}`) : "";
  modalRoot.innerHTML =
    `<div class="modal" role="dialog" aria-modal="true">` +
    `<div class="kicker">Finding sources</div>` +
    `<h2 class="modal-title">${esc(item.title)} ${epText ? `<span class="muted">${esc(epText)}</span>` : ""}</h2>` +
    `<div class="src-rows">` +
    provs
      .map(
        (id) =>
          `<div class="src-row" data-src="${id}"><span class="badge ${id}">${names[id]}</span><span class="src-name">${names[id]}</span><span class="src-state">Checking…</span></div>`
      )
      .join("") +
    `</div>` +
    `<div class="modal-status" id="modal-status">${provs.length ? "Checking sources…" : "No sources are turned on. Open Settings > Sources."}</div>` +
    `<div class="modal-actions" id="modal-actions"><button class="btn" data-modal="close">Cancel</button></div>` +
    `</div>`;
  modalRoot.hidden = false;
  modalRoot.classList.remove("hidden");
  spatial.setScope(modalRoot.querySelector(".modal"));
  const modal = {
    cancelled: false,
    retry: null,
    update(sec) {
      const row = modalRoot.querySelector(`.src-row[data-src="${sec.id}"]`);
      if (!row) return;
      const st = row.querySelector(".src-state");
      st.textContent = sec.ok ? `${sec.streams.length} stream${sec.streams.length === 1 ? "" : "s"}` : "No stream";
      row.classList.add(sec.ok ? "ok" : "fail");
    },
    fail(result) {
      if (modal.cancelled) return;
      for (const sec of (result && result.sections) || []) modal.update(sec);
      const status = $("#modal-status");
      if (status) {
        status.textContent =
          (result && result.error) ||
          "No playable English streams were found. Try again, or choose a different title.";
      }
      const actions = $("#modal-actions");
      if (actions) {
        actions.innerHTML =
          `<button class="btn primary" data-modal="retry">Try Again</button><button class="btn" data-modal="close">Close</button>`;
        spatial.setScope(modalRoot.querySelector(".modal"));
        focal(actions.querySelector('[data-modal="retry"]'));
      }
    },
  };
  return modal;
}

function closeModal() {
  const modal = state.modal;
  if (!modal) return;
  modal.cancelled = true;
  if (modal.kind === "update" && modal.busy) {
    try {
      const bridge = updaterBridge();
      if (bridge && bridge.cancel) bridge.cancel();
    } catch {}
  }
  if (modal.kind === "update-source") state.updateAfterSource = false;
  state.modal = null;
  modalRoot.hidden = true;
  modalRoot.classList.add("hidden");
  modalRoot.innerHTML = "";
  spatial.setScope(null);
  if (player.isOpen) return;
  if (state.detail) focal(viewsEl.querySelector("#detail-play"));
  else if (state.tab === "search") focal(viewsEl.querySelector("#search-results .card") || $("#search-input"));
  else if (state.tab === "history") focal(viewsEl.querySelector(".history-main") || viewsEl.querySelector("[data-act='history-back']"));
  else if (state.tab === "settings") {
    const row = viewsEl.querySelector(`[data-setting="${(modal && modal.closeSetting) || "update-check"}"]`);
    focal(row || viewsEl.querySelector(".settings-tab.active") || viewsEl.querySelector(".setting-row"));
  }
}

modalRoot.addEventListener("click", (e) => {
  const ub = e.target.closest("[data-update]");
  if (ub && state.modal) {
    if (ub.disabled) return;
    const action = ub.dataset.update;
    if (action === "close") closeModal();
    else if (action === "install" || action === "retry-install") startUpdateInstall();
    else if (action === "retry-check") checkForUpdates();
    else if (action === "open-source") openUpdateSourceModal({ fromCheck: true });
    else if (action === "source-save") saveUpdateSource();
    else if (action === "source-reset") {
      store.update.url = "";
      store.saveUpdate();
      closeModal();
      if (state.tab === "settings") showSettings("update-source");
      toast("Update source reset");
    } else if (action === "restart") {
      try {
        const bridge = updaterBridge();
        if (bridge && bridge.restart) bridge.restart();
      } catch {}
    }
    return;
  }
  const b = e.target.closest("[data-modal]");
  if (!b || !state.modal) return;
  if (b.dataset.modal === "retry") {
    const fn = state.modal.retry;
    closeModal();
    if (fn) fn();
  } else if (b.dataset.modal === "close") {
    closeModal();
  }
});

modalRoot.addEventListener("keydown", (e) => {
  if (e.key !== "Enter" || !e.target || e.target.id !== "update-url-input") return;
  e.preventDefault();
  saveUpdateSource();
});

/**
 * Resolve sources for one episode (modal shows provider progress) and open the player.
 * @param {{item:object, season?:number, episode?:number, startAt?:number}} args
 */
async function startPlayback({ item, season = 1, episode = 1, startAt = 0 }) {
  if (state.modal) return;
  const d = state.detail;
  const isTv = item.type === "tv";
  const isMiruroItem = item.source === "miruro";
  const onSameDetail = d && d.item && d.item.key === item.key && d.item.source === item.source && d.item.id === item.id;
  let episodesList = [];
  if (isTv) {
    if (isMiruroItem) episodesList = (d && d.miruroEpisodes) || [];
    else if (onSameDetail && Number(d.season) === Number(season)) episodesList = d.episodes || [];
    else {
      try {
        const sdata = await tmdb.season(item.id, season);
        episodesList = shapeTmdbEpisodes(sdata);
      } catch {
        episodesList = [];
      }
    }
  }
  // Anime on TMDB: Miruro numbers episodes continuously across seasons.
  let seasonOffset = 0;
  if (isTv && item.source === "tmdb" && item.isAnime && onSameDetail && d.seasons && d.seasons.length) {
    seasonOffset = d.seasons.filter((s) => s.number < Number(season)).reduce((a, s) => a + (Number(s.episodeCount) || 0), 0);
  }
  const progressKey = item.key;
  const modal = openFindModal(item, season, episode);
  state.modal = modal;
  const run = async () => {
    try {
      const result = await resolveSources({
        item,
        season,
        episode,
        miruroEpisode: Number(episode) + seasonOffset,
        onSection: (sec) => modal.update(sec),
      });
      if (modal.cancelled) return;
      if (!result.best) {
        modal.fail(result);
        return;
      }
      const epMeta = (episodesList || []).find((e) => Number(e.number) === Number(episode)) || {};
      const epTitleFromProvider = (result.sections[0] && result.sections[0].episodeTitle) || "";
      const nextSeasonAfter = (sNum) =>
        isTv && item.source === "tmdb" && onSameDetail && d.seasons && d.seasons.length
          ? d.seasons.find((s) => Number(s.number) > Number(sNum)) || null
          : null;
      const nextSeasonObj = nextSeasonAfter(season);
      const ctx = {
        item,
        season,
        episode: Number(episode),
        result,
        progressKey,
        startAt: Number(startAt) || 0,
        episodesList,
        nextSeason: nextSeasonObj ? Number(nextSeasonObj.number) : null,
        episodeTitle: epMeta.title || (isMiruroItem || item.source === "miruro" ? epTitleFromProvider : "") || "",
        onClose: () => {
          if (state.detail) focal(viewsEl.querySelector("#detail-play"));
          else if (state.tab === "search") focal(viewsEl.querySelector("#search-results .card") || $("#search-input"));
          else if (state.tab === "history") focal(viewsEl.querySelector(".history-main") || viewsEl.querySelector("[data-act='history-back']"));
        },
      };
      // num: episode number in the current season. seasonOverride: jump to the
      // first episode of another season (used when the current season ends).
      ctx.onEpisode = async (num, seasonOverride) => {
        let n = Number(num);
        let targetSeason = Number(season);
        let list = episodesList;
        let offset = seasonOffset;
        if (seasonOverride != null) {
          targetSeason = Number(seasonOverride);
          try {
            const sdata = await tmdb.season(item.id, targetSeason);
            list = shapeTmdbEpisodes(sdata);
          } catch {
            list = [];
          }
          n = list.length ? Number(list[0].number) || 1 : 1;
          offset = 0;
          if (isTv && item.source === "tmdb" && item.isAnime && onSameDetail && d.seasons && d.seasons.length) {
            offset = d.seasons
              .filter((s) => Number(s.number) < targetSeason)
              .reduce((a, s) => a + (Number(s.episodeCount) || 0), 0);
          }
        }
        const r = await resolveSources({ item, season: targetSeason, episode: n, miruroEpisode: n + offset });
        if (!r.best) throw new Error(`No sources for episode ${n}`);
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
          episodeTitle: m.title || (r.sections[0] && r.sections[0].episodeTitle) || "",
        };
      };
      closeModal();
      player.open(ctx);
    } catch (e) {
      modal.fail({ sections: [], error: (e && e.message) || String(e) });
    }
  };
  modal.retry = () => startPlayback({ item, season, episode, startAt });
  await run();
}

function resumeContinue(key) {
  const rec = store.getProgress(key);
  if (!rec || !rec.item) {
    toast("Nothing to resume");
    return;
  }
  openDetail(rec.item, { autoPlay: true });
}

// ---------------------------------------------------------------------------
// Watch history page
// ---------------------------------------------------------------------------

/** Show only the history rows that match the active kind chip and search text. */
function filterHistoryDom() {
  const wrap = viewsEl.querySelector("#history-list");
  if (!wrap) return;
  const q = String(state.historyQuery || "").trim().toLowerCase();
  let shown = 0;
  let total = 0;
  wrap.querySelectorAll(".history-row").forEach((row) => {
    total++;
    const kindOk = state.historyFilter === "all" || row.dataset.kind === state.historyFilter;
    const qOk = !q || String(row.dataset.search || "").includes(q);
    row.hidden = !(kindOk && qOk);
    if (!row.hidden) shown++;
  });
  const noMatch = viewsEl.querySelector("#history-no-match");
  if (noMatch) noMatch.hidden = !(total > 0 && shown === 0);
}

function showHistory(focusSel) {
  detailToken++;
  state.detail = null;
  state.tab = "history";
  renderSidebar();
  mainEl.scrollTop = 0;
  const all = store.historyList();
  const filter = ["all", "anime", "tv", "movie"].includes(state.historyFilter) ? state.historyFilter : "all";
  const tabs = [
    { id: "all", name: "All" },
    { id: "anime", name: "Anime" },
    { id: "tv", name: "TV" },
    { id: "movie", name: "Movies" },
  ];
  const counts = { all: all.length, anime: 0, tv: 0, movie: 0 };
  for (const h of all) counts[kindOfItem(h.item)]++;
  const sortNew = state.historySort !== "old";
  const sorted = [...all].sort((a, b) => (sortNew ? 1 : -1) * ((b.updatedAt || 0) - (a.updatedAt || 0)));
  const rowsHtml = sorted
    .map((h) => {
      const item = h.item;
      const kind = kindOfItem(item);
      const isTv = item.type === "tv";
      const epText = isTv ? epLabel(item, h.season, h.episode) : "";
      const subParts = [];
      if (isTv) subParts.push(epText);
      else if (item.year) subParts.push(String(item.year));
      if (h.episodeTitle) subParts.push(h.episodeTitle);
      const pct = h.d > 1 ? Math.min(100, Math.round((h.t / h.d) * 100)) : 0;
      const stateText = h.finished ? "Finished" : pct > 0 ? `Watched ${Math.max(1, pct)}%` : "Started";
      const searchText = `${item.title || ""} ${h.episodeTitle || ""} ${epText}`.toLowerCase();
      return (
        `<div class="history-row" data-kind="${kind}" data-search="${esc(searchText)}">` +
        `<button class="history-main" type="button" data-act="history-play" data-hkey="${esc(h.hkey)}">` +
        `<span class="history-thumb"><img loading="lazy" src="${esc(posterSrc(item))}" data-fallback="${esc(item.title)}" alt=""></span>` +
        `<span class="history-info"><span class="history-title">${esc(item.title || "Untitled")}</span>` +
        `<span class="history-sub">${esc(subParts.join(" · "))}</span>` +
        `<span class="history-state${h.finished ? " done" : ""}">${esc(stateText)} · ${esc(timeAgo(h.updatedAt))}</span></span>` +
        `</button>` +
        `<button class="btn glass small history-remove" type="button" data-act="history-remove" data-hkey="${esc(h.hkey)}" aria-label="Remove ${esc(item.title || "entry")} from history">${icon("trash")}<span>Remove</span></button>` +
        `</div>`
      );
    })
    .join("");
  const tools =
    `<div class="history-tools">` +
    `<div class="history-filters" role="group" aria-label="Filter history">` +
    tabs
      .map(
        (t) =>
          `<button class="chip${filter === t.id ? " active" : ""}" type="button" data-act="history-filter" data-filter="${t.id}">${esc(t.name)} <span class="count">${counts[t.id]}</span></button>`
      )
      .join("") +
    `</div>` +
    `<input id="history-search" class="history-search" type="search" placeholder="Search history" aria-label="Search history" value="${esc(state.historyQuery)}">` +
    `<button class="chip" type="button" data-act="history-sort">${sortNew ? "Newest first" : "Oldest first"}</button>` +
    `</div>`;
  setView(
    `<section class="view pad history-view">` +
      `<div class="page-head history-head"><div><button class="btn glass small" type="button" data-act="history-back">${icon("back")} Back</button>` +
      `<h1 class="page-title">Watch history</h1>` +
      `<p class="page-lead">Every movie and episode you played on this device, in one list. Continue Watching shows only what is still in progress.</p></div></div>` +
      (all.length
        ? tools +
          `<div id="history-list" class="history-list">${rowsHtml}</div>` +
          `<p class="note" id="history-no-match" hidden>No history entries match this filter.</p>`
        : `<div class="empty-card">${icon("clock")}<h3>No watch history yet</h3><p>Play any movie or episode. It shows up here, even after it ends.</p><button class="btn primary" type="button" data-act="go-home">${icon("home")} Browse Home</button></div>`) +
      `<div class="footer-space"></div></section>`
  );
  filterHistoryDom();
  const target = focusSel && /^[\[#.]/.test(focusSel) ? viewsEl.querySelector(focusSel) : null;
  focal(target || viewsEl.querySelector(".history-row:not([hidden]) .history-main") || viewsEl.querySelector("#history-search") || viewsEl.querySelector("[data-act='history-back']"));
}

// ---------------------------------------------------------------------------
// View click delegation
// ---------------------------------------------------------------------------

viewsEl.addEventListener(
  "error",
  (e) => {
    const el = e.target;
    if (el && el.tagName === "IMG" && el.dataset.fallback != null) {
      el.src = placeholderPoster(el.dataset.fallback);
      delete el.dataset.fallback;
    }
  },
  true
);

function onEditorInput(el) {
  if (!el || !el.dataset || !el.dataset.editor) return false;
  if (el.closest(".profile-edit-modal")) {
    if (state.profileEdit) state.profileEdit[el.dataset.editor] = el.value;
    return true;
  }
  if (state.tab === "settings") {
    if (el.id === "el-key-input") state.elKeyDraft = el.value;
    return true;
  }
  if (state.tab === "account" && state.account) {
    state.account.editor[el.dataset.editor] = el.value;
    return true;
  }
  return false;
}

viewsEl.addEventListener("input", (e) => {
  const el = e.target;
  if (!el || !el.dataset) return;
  if (el.id === "history-search") {
    state.historyQuery = el.value || "";
    filterHistoryDom();
    return;
  }
  if (el.dataset.editor) {
    onEditorInput(el);
    return;
  }
  if (el.dataset.svc && el.dataset.field) {
    if (state.tab === "account" && state.account && state.account[el.dataset.svc]) state.account[el.dataset.svc].form[el.dataset.field] = el.value;
    return;
  }
  if (el.id === "el-key-input") state.elKeyDraft = el.value;
});

// On a TV remote the on-screen keyboard sends Enter from the focused field.
// Move to the next empty field first, so a remote alone can fill the form;
// the form submits once no other field is empty.
viewsEl.addEventListener("keydown", (e) => {
  if (e.key !== "Enter" || !e.target || !e.target.classList || !e.target.classList.contains("field-input")) return;
  const form = e.target.closest("#catflix-form, #meowtv-form");
  if (!form) return;
  const inputs = Array.from(form.querySelectorAll(".field-input"));
  const cur = inputs.indexOf(e.target);
  if (cur < 0) return;
  const empty = (i) => !String(i.value || "").trim();
  const next = inputs.slice(cur + 1).find(empty) || inputs.slice(0, cur).find(empty);
  if (next) {
    e.preventDefault();
    focal(next);
  }
});

viewsEl.addEventListener("submit", (e) => {
  const form = e.target;
  if (!form) return;
  if (form.id === "catflix-form") {
    e.preventDefault();
    submitCatflixForm();
  } else if (form.id === "meowtv-form") {
    e.preventDefault();
    submitMeowTVForm();
  } else if (form.id === "profile-create-form") {
    e.preventDefault();
    createProfileFromEditor();
  }
});

function onActionClick(e) {
  const el = e.target.closest("[data-act]");
  if (!el || el.disabled) return;
  const act = el.dataset.act;
  const item = el.dataset.key ? itemIndex.get(el.dataset.key) : null;
  const d = state.detail;

  switch (act) {
    case "open-item":
      if (item) openDetail(item);
      break;
    case "hero-play":
      if (item) openDetail(item, { autoPlay: true });
      break;
    case "hero-go":
      changeHero(Number(el.dataset.dir) || 1);
      break;
    case "hero-list": {
      if (!item) break;
      const addedHero = store.toggleMyList(item);
      toast(addedHero ? "Added to My List" : "Removed from My List");
      paintHero();
      focal(viewsEl.querySelector('[data-act="hero-list"]'));
      break;
    }
    case "carousel-go": {
      const row = viewsEl.querySelector(`.carousel-row[data-carousel="${el.dataset.rail}"]`);
      if (!row) break;
      const dir = Number(el.dataset.dir) || 1;
      const amount = Math.max(240, Math.round(row.clientWidth * 0.72));
      if (typeof row.scrollBy === "function") row.scrollBy({ left: dir * amount, behavior: "smooth" });
      else row.scrollLeft += dir * amount;
      break;
    }
    case "search-type": {
      const t = el.dataset.type || "all";
      state.searchType = ["all", "movie", "tv", "anime"].includes(t) ? t : "all";
      const box = $("#search-results");
      if (box) box.innerHTML = searchResultsHtml();
      focal(viewsEl.querySelector(`[data-act="search-type"][data-type="${state.searchType}"]`));
      break;
    }
    case "settings-close":
      switchTab(TABS.some((t) => t.id === state.settingsReturn) ? state.settingsReturn : "home");
      break;
    case "open-settings": {
      // Corner gear: opens the separate Settings page, not a tab in the main bar.
      const from = state.profilePick ? null : state.tab;
      state.settingsReturn = from && TABS.some((t) => t.id === from) ? from : "home";
      if (el.id === "gear-btn") state.settingsTab = state.updateAvailable ? "library" : state.settingsTab || "appearance";
      state.settingOpen = null;
      switchTab("settings");
      break;
    }
    case "open-setting": {
      const id = el.dataset.setting;
      state.settingsReturn = TABS.some((t) => t.id === state.tab) ? state.tab : "home";
      state.settingsTab = settingsTabOf(id);
      switchTab("settings");
      state.settingOpen = id;
      showSettings(`[data-act="setting-choice"][data-setting="${id}"].active`);
      break;
    }
    case "toggle-list": {
      if (!item) break;
      const target = d && d.item && d.item.key === item.key ? d.item : item;
      const added = store.toggleMyList(target);
      toast(added ? "Added to My List" : "Removed from My List");
      if (d && d.item && d.item.key === item.key) {
        renderDetail();
        focal(viewsEl.querySelector('[data-act="toggle-list"]'));
      }
      break;
    }
    case "play-detail":
      playFromDetail();
      break;
    case "go-back":
      window.__onBack();
      break;
    case "go-home":
      switchTab("home");
      break;
    case "season":
      changeSeason(Number(el.dataset.season));
      break;
    case "episode": {
      if (!d) break;
      startPlayback({ item: d.item, season: d.season || 1, episode: Number(el.dataset.episode) });
      break;
    }
    case "more-episodes": {
      if (!d) break;
      d.episodesShown += EP_CHUNK;
      const eps = currentEpisodes(d);
      const firstNew = eps[Math.max(0, d.episodesShown - EP_CHUNK)];
      renderDetail();
      const more = viewsEl.querySelector(".more-btn");
      focal(more || viewsEl.querySelector(`[data-act="episode"][data-episode="${firstNew ? firstNew.number : ""}"]`));
      break;
    }
    case "detail-retry":
      if (item) openDetail(item);
      break;
    case "continue":
      if (el.dataset.key) resumeContinue(el.dataset.key);
      break;
    case "retry-tab":
      railCache.delete(el.dataset.tab);
      switchTab(el.dataset.tab);
      break;
    case "nav-tab":
      switchTab(el.dataset.tab);
      break;
    case "setting-open": {
      const id = el.dataset.setting;
      if (state.settingOpen === id) {
        state.settingOpen = null;
        showSettings(`[data-setting="${id}"]`);
      } else {
        state.settingOpen = id;
        showSettings(`[data-act="setting-choice"][data-setting="${id}"].active`);
      }
      break;
    }
    case "settings-tab": {
      const t = el.dataset.settab;
      if (!SETTINGS_TABS.some((x) => x.id === t) || t === state.settingsTab) break;
      state.settingsTab = t;
      state.settingOpen = null;
      showSettings(`[data-act="settings-tab"][data-settab="${t}"]`);
      break;
    }
    case "setting-choice":
      applySettingChoice(el.dataset.setting, el.dataset.value);
      break;
    case "open-history": {
      state.historyReturn = state.tab === "history" ? state.historyReturn : TABS.some((t) => t.id === state.tab) ? state.tab : "mylist";
      state.historyQuery = "";
      state.historyFilter = "all";
      showHistory();
      break;
    }
    case "history-back":
      switchTab(state.historyReturn || "mylist");
      break;
    case "history-filter": {
      const f = el.dataset.filter || "all";
      state.historyFilter = ["all", "anime", "tv", "movie"].includes(f) ? f : "all";
      viewsEl.querySelectorAll("[data-act='history-filter']").forEach((c) => c.classList.toggle("active", c.dataset.filter === state.historyFilter));
      filterHistoryDom();
      focal(el);
      break;
    }
    case "history-sort":
      state.historySort = state.historySort === "new" ? "old" : "new";
      showHistory('[data-act="history-sort"]');
      break;
    case "history-play": {
      const h = store.getHistory(el.dataset.hkey);
      if (!h || !h.item) break;
      const isTv = h.item.type === "tv";
      // Open the detail page first, so episodes, Next and season data load as usual, then play this entry.
      openDetail(h.item, {
        autoPlay: true,
        play: {
          season: isTv ? h.season || 1 : 1,
          episode: isTv ? h.episode || 1 : 1,
          startAt: !h.finished && h.t > 10 ? h.t : 0,
        },
      });
      break;
    }
    case "history-remove":
      store.removeHistory(el.dataset.hkey);
      toast("Removed from history");
      showHistory();
      break;
    case "open-account":
      switchTab("account");
      break;
    case "profile-switch-open":
      openProfilePicker();
      break;
    case "pick-profile":
      pickProfile(el.dataset.id);
      break;
    case "pick-add":
      state.profilePick = false;
      document.body.classList.remove("picking");
      accountState().creating = true;
      accountState().error = "";
      switchTab("account");
      showAccount("#profile-name-input");
      break;
    case "pick-manage":
      state.profilePick = false;
      document.body.classList.remove("picking");
      switchTab("account");
      break;
    case "pick-close":
      state.profilePick = false;
      document.body.classList.remove("picking");
      switchTab(account.active() ? "home" : "account");
      break;
    case "profile-create-open":
      accountState().creating = true;
      accountState().error = "";
      showAccount("#profile-name-input");
      break;
    case "profile-create-cancel":
      accountState().creating = false;
      accountState().error = "";
      showAccount();
      break;
    case "editor-cycle": {
      const a = accountState();
      const key = el.dataset.key;
      const inModal = !!el.closest(".profile-edit-modal");
      const ed = inModal && state.profileEdit ? state.profileEdit : a.editor;
      if (key === "colorA" || key === "colorB") ed[key] = cycleProfileValue(PROFILE_COLORS, ed[key]).id;
      else if (key === "icon") ed.icon = cycleProfileValue(PROFILE_ICONS, ed.icon).id;
      if (inModal) {
        const box = modalRoot.querySelector("#profile-edit-body");
        if (box) box.innerHTML = profileEditorHtml(ed);
        focal(modalRoot.querySelector(`[data-act="editor-cycle"][data-key="${key}"]`));
      } else {
        const box = viewsEl.querySelector(".profile-editor");
        if (box) box.outerHTML = profileEditorHtml(ed);
        focal(viewsEl.querySelector(`[data-act="editor-cycle"][data-key="${key}"]`));
      }
      break;
    }
    case "svc-mode": {
      const a = accountState();
      const svc = el.dataset.svc === "meowtv" ? "meowtv" : "catflix";
      a[svc].mode = el.dataset.mode === "register" ? "register" : "login";
      a.error = "";
      a[svc].form.password = "";
      a[svc].form.confirm = "";
      showAccount(`#${svc}-form [data-field='${svc === "catflix" ? "username" : "identifier"}']`);
      break;
    }
    case "profile-rename":
      openProfileEdit();
      break;
    case "profile-edit-cancel":
      cancelProfileEdit();
      break;
    case "profile-edit-save":
      saveProfileEdit();
      break;
    case "catflix-logout":
      signOutService("catflix");
      break;
    case "meowtv-logout":
      signOutService("meowtv");
      break;
    case "account-logout-all":
      logoutAllAccounts();
      break;
    case "account-sync":
      manualAccountSync();
      break;
    case "save-el-key": {
      const input = viewsEl.querySelector("#el-key-input");
      store.settings.elevenLabsKey = String((input && input.value) || state.elKeyDraft || "").trim().slice(0, 200);
      store.saveSettings();
      toast(store.settings.elevenLabsKey ? "ElevenLabs key saved" : "ElevenLabs key removed");
      const row = viewsEl.querySelector(".setting-row[data-setting='elevenLabsKey'] .set-value");
      const fresh = settingsRows().find((r) => r.id === "elevenLabsKey");
      if (row && fresh) row.innerHTML = `${esc(fresh.value)} ▾`;
      const rm = viewsEl.querySelector("[data-act='clear-el-key']");
      if (rm) rm.disabled = !store.settings.elevenLabsKey;
      break;
    }
    case "clear-el-key": {
      store.settings.elevenLabsKey = "";
      store.saveSettings();
      state.elKeyDraft = null;
      toast("ElevenLabs key removed");
      showSettings("[data-setting='elevenLabsKey']");
      break;
    }
    case "update-check":
      checkForUpdates();
      break;
    case "update-source":
      openUpdateSourceModal();
      break;
    case "clear-progress":
      store.clearProgress();
      toast("Continue Watching cleared");
      showSettings("clear-progress");
      break;
    case "clear-history":
      store.clearHistory();
      toast("Watch history cleared");
      showSettings("clear-history");
      break;
    case "clear-mylist":
      store.myList = [];
      store.saveMyList();
      toast("My List cleared");
      showSettings("clear-mylist");
      break;
    case "reset-all":
      store.clearAll();
      railCache.clear();
      state.settingOpen = null;
      applyTheme();
      applySubtitleStyle();
      toast("Everything was reset");
      showSettings("reset-all");
      break;
    default:
      break;
  }
}

viewsEl.addEventListener("click", onActionClick);
// Edit-profile buttons live in the modal, outside the views area.
modalRoot.addEventListener("click", (e) => {
  if (!state.modal || state.modal.kind !== "profile-edit") return;
  const el = e.target.closest("[data-act]");
  if (el && !el.disabled) onActionClick(e);
});
modalRoot.addEventListener("input", (e) => {
  if (!state.modal || state.modal.kind !== "profile-edit") return;
  const el = e.target;
  if (el && el.dataset && el.dataset.editor) onEditorInput(el);
});
modalRoot.addEventListener("keydown", (e) => {
  if (e.key !== "Enter" || !state.modal || state.modal.kind !== "profile-edit") return;
  const el = e.target;
  if (el && el.id === "profile-name-input") {
    e.preventDefault();
    saveProfileEdit();
  }
});

// ---------------------------------------------------------------------------
// Back button (Fire TV remote Back -> Android onBackPressed -> window.__onBack)
// ---------------------------------------------------------------------------

window.__onBack = () => {
  if (player.isOpen) return player.handleBack();
  if (state.profilePick) {
    if (account.active()) {
      state.profilePick = false;
      document.body.classList.remove("picking");
      switchTab("home");
      return true;
    }
    return false;
  }
  if (state.modal) {
    closeModal();
    return true;
  }
  if (state.detail) {
    if (state.tab === "history") showHistory();
    else switchTab(state.tab);
    return true;
  }
  if (state.tab === "history") {
    switchTab(state.historyReturn || "mylist");
    return true;
  }
  if (state.tab === "settings" && state.settingOpen) {
    const id = state.settingOpen;
    state.settingOpen = null;
    showSettings(id);
    return true;
  }
  if (state.tab !== "home") {
    switchTab("home");
    return true;
  }
  return false; // let the Android activity close the app
};

window.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    if (window.__onBack()) e.preventDefault();
  }
});

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------

function init() {
  applyTheme();
  applySubtitleStyle();
  renderSidebar();
  updateGearBadge();
  if (account.profiles.length >= 2) {
    // Several profiles: ask "Who's watching?" first (like the old app).
    switchTab("home");
    openProfilePicker();
  } else {
    switchTab("home");
    if (account.loggedIn) bootActiveProfile();
  }
  // Automatic update check at every launch. The user never enters a link.
  setTimeout(() => {
    checkForUpdates({ quiet: true, auto: true });
  }, 2500);
}

init();

// Small debug handle (used by the desktop test harness; harmless in the app).
window.__zs = {
  player,
  state,
  store,
  spatial,
  account,
  sync,
  pickProfile,
  openProfilePicker,
  runAccountSync,
  updates: { check: checkForUpdates, info: updaterInfo },
};
