// YahStream 2.0: classic YahStream-style hub for Miruro, MeowTV and Catflix.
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
import { sync, syncBookmarkGroups } from "./sync.js";
import { ysAccount } from "./ys_account.js";
import { tmdb, normalizeList, normalizeItem, seasonsOf, img, isAnimeMeta } from "./tmdb.js";
import { resolveSources, sourcePlan, sourceName } from "./resolver.js";
import { findMiruroForItem, seasonDisplayName } from "./miruro.js";
import { spatial } from "./spatial.js";
import { Player } from "./player.js";
import {
  renderAccount,
  renderProfileGate,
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

// Older Android WebViews (Chromium < 76) do not have Promise.allSettled.
if (typeof Promise.allSettled !== "function") {
  Promise.allSettled = (items) =>
    Promise.all(
      (items || []).map((p) =>
        Promise.resolve(p).then(
          (value) => ({ status: "fulfilled", value }),
          (reason) => ({ status: "rejected", reason })
        )
      )
    );
}

const viewsEl = document.getElementById("views");
const mainEl = document.getElementById("main");
const topbarEl = document.getElementById("topbar");
const bottomnavEl = document.getElementById("bottomnav");
const menuRoot = document.getElementById("menu-root");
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
  settingsTab: "account",
  menuOpen: false,
  backTo: "home",
  homeCat: "movies",
  collection: null,
  detail: null,
  detailToken: 0,
  modal: null,
  itemMap: new Map(),
  mylistTab: "continue",
  continueEdit: false,
  search: {
    q: "",
    focused: false,
    filter: "all",
    results: [],
    loading: false,
    error: "",
    token: 0,
    recent: (() => {
      const raw = loadJSON("zstream.search.recent", []);
      return Array.isArray(raw) ? raw.filter((x) => typeof x === "string" && x.trim()).slice(0, 8) : [];
    })(),
  },
  anime: { filter: "popular", items: [], loading: false, error: "", token: 0 },
  discover: { type: "movie", genre: 0, year: "", rating: "", sort: "popular", page: 1, items: [], genres: [], loading: false, error: "", more: false, token: 0 },
  home: { token: 0, error: "" },
  live: null,
  accountUi: null,
  updates: null,
  modalFocus: "",
  gateOpen: true,
  gateUi: { edit: null },
};
let player = null;
let renderToken = 0;
let finding = { cancelled: false, item: null, season: 0, episode: 0, retry: null, source: "auto" };
let pendingPlay = null;
let detailReturn = null;
let pendingRestore = null;
let personSeq = 0;
// Top-level tabs (Home, Browse): Back scrolls to the top first, then a second Back exits.
let topBack = { armedAt: 0, saved: null, timer: 0 };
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
  const winY = window.scrollY || 0;
  const mainY = mainEl.scrollTop || 0;
  viewsEl.innerHTML = html;
  requestAnimationFrame(updateRailNavs);
  // Re-renders (sync merges, settings toggles, season loads) should not drop focus or scroll.
  if (keep) restoreFocus(keep);
  if (Math.abs((window.scrollY || 0) - winY) > 2) window.scrollTo(0, winY);
  if (mainY && Math.abs((mainEl.scrollTop || 0) - mainY) > 2) mainEl.scrollTop = mainY;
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
  const sub = opts.sub === undefined ? "" : opts.sub;
  return (
    `<div class="card-wrap">` +
    `<button type="button" class="card" data-act="${opts.act || "open"}" data-key="${esc(item.key)}" aria-label="${esc(item.title)}">` +
    `<span class="poster"><img loading="lazy" src="${esc(poster)}" alt="" onerror="this.style.visibility='hidden'">${meta}</span>` +
    `<span class="card-name">${esc(item.title)}</span>${sub ? `<span class="card-sub">${esc(sub)}</span>` : ""}</button>` +
    (opts.chip
      ? `<button type="button" class="chip-btn" data-act="${opts.chip.act}" data-key="${esc(item.key)}" aria-label="${esc(opts.chip.label)}" title="${esc(opts.chip.label)}">${opts.chip.icon || icon("close")}</button>`
      : "") +
    `</div>`
  );
}

function wideCard({ item, act, key, hkey = "", sub = "", pct = null, tag = "", chip = null, edit = false }) {
  registerItems([item]);
  const imgSrc = item.backdrop || item.poster || placeholderPoster(item.title);
  return (
    `<div class="wcard-wrap${edit ? " is-editing" : ""}">` +
    `<button type="button" class="wcard" data-act="${esc(act)}" data-key="${esc(key)}"${hkey ? ` data-hkey="${esc(hkey)}"` : ""} aria-label="${esc(item.title)}">` +
    `<span class="wthumb"><img loading="lazy" src="${esc(imgSrc)}" alt="" onerror="this.style.visibility='hidden'">` +
    `<span class="wplay">${icon("play")}</span>${tag ? `<span class="wtag">${esc(tag)}</span>` : ""}` +
    (pct != null ? `<span class="wbar"><i style="width:${Math.max(2, Math.min(100, pct))}%"></i></span>` : "") +
    `</span>` +
    `<span class="wmeta"><span class="wtitle">${esc(item.title)}</span>${sub ? `<span class="wsub">${esc(sub)}</span>` : ""}</span></button>` +
    (edit && chip
      ? `<button type="button" class="wremove" data-act="${esc(chip.act)}" data-key="${esc(key)}"${hkey ? ` data-hkey="${esc(hkey)}"` : ""} aria-label="${esc(chip.label)}">${icon("trash")}<span>Remove</span></button>`
      : chip
        ? `<button type="button" class="chip-btn" data-act="${esc(chip.act)}" data-key="${esc(key)}"${hkey ? ` data-hkey="${esc(hkey)}"` : ""} aria-label="${esc(chip.label)}" title="${esc(chip.label)}">${chip.icon || icon("close")}</button>`
        : "") +
    `</div>`
  );
}

function railHtml(id, innerHtml, opts = {}) {
  return (
    `<section class="rail-section${opts.cls ? ` ${esc(opts.cls)}` : ""}" data-rail-section="${esc(id)}">` +
    `<div class="rail-head"><h2>${esc(opts.title || id)}</h2>${opts.side ? `<span class="rail-side">${esc(opts.side)}</span>` : ""}` +
    (opts.action ? `<button type="button" class="rail-action" data-act="${esc(opts.action.act)}" ${opts.action.attrs || ""}>${esc(opts.action.label)}</button>` : "") +
    `</div>` +
    (opts.grid || /^<div class="rail-empty"/.test(innerHtml)
      ? `<div class="rail-plain${opts.wide ? " rail-plain-wide" : ""}">${innerHtml}</div>`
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
// Chrome: old ZStream native top bar + dropdown menu drawer
// ---------------------------------------------------------------------------

const MENU_ITEMS = [
  { id: "account", name: "Sync to Cloud", icon: "star", accent: true },
  { divider: true },
  { id: "mylist-history", name: "Watch History", icon: "clock" },
  { id: "mylist", name: "My List", icon: "bookmark" },
  { id: "live", name: "Live TV", icon: "tv" },
];

const PAGE_META = {
  settings: { title: "Settings" },
  anime: { title: "Anime" },
  discover: { title: "Search & Browse" },
  live: { title: "Live TV" },
  mylist: { title: () => (state.mylistTab === "history" ? "Watch History" : "My List") },
  account: { title: "Sync to Cloud", sub: "Log in, sync and manage your profiles" },
};

const MENU_ICON = `<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M4 7h16M4 12h16M4 17h11"/></svg>`;
const MENU_CHEV = `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5.5 9.5 12 16l6.5-6.5"/></svg>`;
const MENU_COLLAPSE = `<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9.5 7 4.5 12l5 5M14.5 7l5 5-5 5"/></svg>`;
const BACK_ARROW = `<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19.5 12H5"/><path d="M11 5.5 4.5 12l6.5 6.5"/></svg>`;

let heroTimer = 0;
const heroLogoCache = new Map();

/** Title logo candidates, best first: English, then neutral, then other languages; PNG before SVG. */
function logoTryUrls(logos) {
  const list = (logos || []).filter((l) => l && l.file_path);
  const svg = (l) => /\.svg(\?|$)/i.test(l.file_path);
  const eng = list.filter((l) => l.iso_639_1 === "en");
  const neutral = list.filter((l) => !l.iso_639_1);
  const other = list.filter((l) => l.iso_639_1 && l.iso_639_1 !== "en");
  const ordered = [
    ...eng.filter((l) => !svg(l)),
    ...neutral.filter((l) => !svg(l)),
    ...other.filter((l) => !svg(l)),
    ...eng.filter(svg),
    ...neutral.filter(svg),
    ...other.filter(svg),
  ];
  const urls = [];
  for (const l of ordered) {
    const u = img(l.file_path, "w500");
    if (u && !urls.includes(u)) urls.push(u);
  }
  return urls.slice(0, 4);
}

/** First logo URL that really loads. SVG logos stay out: older WebViews draw them with no size. */
async function firstLoadableLogo(urls) {
  for (const u of urls) {
    if (/\.svg(\?|$)/i.test(u)) continue;
    const ok = await new Promise((resolve) => {
      const im = new Image();
      let done = false;
      const end = (v) => {
        if (done) return;
        done = true;
        resolve(v);
      };
      im.onload = () => end(im.naturalWidth > 0);
      im.onerror = () => end(false);
      im.src = u;
      setTimeout(() => end(false), 6000);
    });
    if (ok) return u;
  }
  return "";
}

/**
 * Wire a logo image inside a title heading. A broken file, or a logo with no
 * rendered size (SVG on older WebViews), moves to the next candidate and then
 * to the plain text title, so the title never disappears.
 */
function wireLogoFallback(logoImg, urls, title, hostEl) {
  if (!logoImg || !hostEl) return;
  let idx = 0;
  const toText = () => {
    hostEl.classList.remove("has-logo");
    hostEl.removeAttribute("aria-label");
    hostEl.textContent = title || "";
  };
  const check = () => {
    if (!logoImg.isConnected) return;
    if (logoImg.naturalWidth > 0 && logoImg.getBoundingClientRect().width >= 2) return;
    idx++;
    if (idx < urls.length) logoImg.src = urls[idx];
    else toText();
  };
  logoImg.addEventListener("error", check);
  logoImg.addEventListener("load", check);
  if (logoImg.complete) setTimeout(check, 0);
}

async function loadHeroLogos(items) {
  if (!items || !items.length || store.settings.imageLogos === false) return;
  await Promise.all(
    items.map(async (it) => {
      if (!it || !it.id || !it.type || heroLogoCache.has(it.key)) return;
      heroLogoCache.set(it.key, null);
      try {
        const res = await tmdb.images(it.type, it.id);
        const url = await firstLoadableLogo(logoTryUrls((res && res.logos) || []));
        heroLogoCache.set(it.key, url || null);
        if (!url) return;
        viewsEl.querySelectorAll(`.hero-slide[data-key="${String(it.key).replace(/"/g, '\\"')}"] .hero-title`).forEach((titleEl) => {
          titleEl.classList.add("has-logo");
          titleEl.setAttribute("aria-label", it.title || "");
          titleEl.innerHTML = `<img class="hero-logo" src="${esc(url)}" alt="">`;
        });
      } catch {
        heroLogoCache.set(it.key, null);
      }
    })
  );
}

function clearHeroTimer() {
  if (heroTimer) clearInterval(heroTimer);
  heroTimer = 0;
}

function renderMenu() {
  if (!menuRoot) return;
  if (!state.menuOpen) {
    menuRoot.innerHTML = "";
    document.body.classList.remove("menu-open");
    return;
  }
  const activeTab = state.tab === "detail" ? state.prevTab || "home" : state.tab;
  menuRoot.innerHTML =
    `<div class="menu-scrim" data-act="menu-close" aria-hidden="true"></div>` +
    `<nav class="native-menu" role="menu" aria-label="Menu">` +
    MENU_ITEMS.map((m) => {
      if (m.divider) return `<div class="nm-divider" role="separator"></div>`;
      const active = m.id === activeTab || (m.id === "mylist-history" && state.tab === "mylist" && state.mylistTab === "history");
      return (
        `<button type="button" class="nm-item${m.accent ? " nm-accent" : ""}${active ? " is-current" : ""}" role="menuitem" data-act="menu-go" data-menu="${esc(m.id)}">` +
        `<span class="nm-ico">${icon(m.icon)}</span><span class="nm-label">${esc(m.name)}</span></button>`
      );
    }).join("") +
    `<div class="nm-divider" role="separator"></div>` +
    `<button type="button" class="nm-collapse" data-act="menu-close" aria-label="Close menu">${MENU_COLLAPSE}</button>` +
    `</nav>`;
  document.body.classList.add("menu-open");
}

/** Open or close the slide-out menu with D-pad focus trapped inside it. */
function setMenuOpen(open) {
  const next = !!open;
  if (next === !!state.menuOpen) return;
  state.menuOpen = next;
  renderChrome();
  if (next) {
    spatial.setScope(menuRoot);
    const first = menuRoot.querySelector(".nm-item.is-current") || menuRoot.querySelector(".nm-item, button");
    if (first) spatial.focus(first, { scroll: false, instant: true });
  } else {
    if (!(player && player.isOpen) && !state.modal) spatial.setScope(null);
    const btn = topbarEl.querySelector('[data-act="menu-toggle"]');
    if (btn && state.tab !== "detail" && !state.gateOpen) spatial.focus(btn, { scroll: false, instant: true });
  }
}

function renderChrome() {
  const isHome = state.tab === "home" && !state.gateOpen;
  const isDetail = state.tab === "detail" || state.tab === "collection";
  const isDetailSheet = state.tab === "detail";
  const appEl = document.getElementById("app");
  if (appEl) {
    appEl.classList.toggle("inner-page", !isHome);
    appEl.classList.toggle("detail-page", isDetail);
  }
  document.body.classList.toggle("home-page", isHome);
  document.body.classList.toggle("gate-open", !!state.gateOpen);
  if (!isHome) clearHeroTimer();
  if (state.gateOpen) {
    topbarEl.className = "native-gate-bar";
    topbarEl.innerHTML = "";
    state.menuOpen = false;
  } else if (isHome) {
    topbarEl.className = "native-home-bar";
    topbarEl.innerHTML =
      `<button type="button" class="brand-pill" data-act="nav" data-tab="home" aria-label="YahStream home">` +
      `<img class="brand-logo" src="img/skull.svg" alt=""><span class="brand-name">YahStream</span></button>` +
      `<div class="top-center">` +
      `<button type="button" class="top-search" data-act="nav" data-tab="discover" aria-label="Search or browse movies, TV shows and anime" title="Search or browse">${icon("search")}<span>Search or browse titles…</span></button>` +
      `</div>` +
      `<div class="home-pills">` +
      `<button type="button" class="glass-btn top-settings-btn" data-act="nav" data-tab="settings" aria-label="Settings" title="Settings">${icon("settings")}<span class="btn-label">Settings</span></button>` +
      `<button type="button" class="glass-btn top-menu-btn menu-btn${state.menuOpen ? " active" : ""}" data-act="menu-toggle" aria-label="Account and menu" aria-expanded="${state.menuOpen ? "true" : "false"}" title="Account and menu">${MENU_ICON}<span class="btn-label">Menu</span></button>` +
      `</div>`;
  } else if (isDetailSheet) {
    // No YahStream pill on the detail sheet: it only covers the backdrop.
    topbarEl.className = "native-home-bar detail-home-bar";
    topbarEl.innerHTML =
      `<div class="home-pills">` +
      `<button type="button" class="glass-btn menu-btn${state.menuOpen ? " active" : ""}" data-act="menu-toggle" aria-label="Menu" aria-expanded="${state.menuOpen ? "true" : "false"}">${MENU_ICON}${MENU_CHEV}</button>` +
      `</div>`;
  } else if (isDetail) {
    topbarEl.className = "native-detail-bar";
    topbarEl.innerHTML = "";
  } else {
    const meta = PAGE_META[state.tab] || { title: "YahStream" };
    const title = typeof meta.title === "function" ? meta.title() : meta.title;
    topbarEl.className = "native-inner-bar";
    topbarEl.innerHTML =
      `<button type="button" class="native-back" data-act="page-back" aria-label="Back">${BACK_ARROW}</button>` +
      `<div class="native-title-wrap"><h1 class="native-title">${esc(title)}</h1>${meta.sub ? `<p class="native-sub">${esc(meta.sub)}</p>` : ""}</div>`;
  }
  renderMenu();
  if (bottomnavEl) bottomnavEl.innerHTML = "";
  syncTopbarHeight();
  updateHomeTopQuiet();
}

/** Keep the sticky subtitle preview just under the top bar on every page size. */
let lastTopbarH = 0;
function syncTopbarHeight() {
  const bar = topbarEl;
  if (!bar) return;
  const h = Math.round(bar.getBoundingClientRect().height);
  if (h > 0 && h !== lastTopbarH) {
    lastTopbarH = h;
    document.documentElement.style.setProperty("--topbar-h", `${h}px`);
  }
}

/** Home: the fixed top bar fades while the user is down in the rows, and returns at the top or on focus. */
function updateHomeTopQuiet() {
  const bar = topbarEl;
  const home = state.tab === "home" && !state.gateOpen && !state.menuOpen && !state.modal && !(player && player.isOpen);
  const ae = document.activeElement;
  const inBar = !!(bar && ae && bar.contains(ae));
  document.body.classList.toggle("home-top-quiet", home && !inBar && topPageY() > 24);
  document.body.classList.toggle("topbar-focus", home && inBar);
}

function initHomeTopQuiet() {
  const run = () => updateHomeTopQuiet();
  window.addEventListener("scroll", run, { passive: true });
  window.addEventListener("resize", syncTopbarHeight, { passive: true });
  document.addEventListener("focusin", run, true);
  document.addEventListener("focusout", () => setTimeout(run, 0), true);
  window.addEventListener("resize", run, { passive: true });
  window.addEventListener("ys-layer-change", run);
}

/** Browse: load the next page by itself when the user nears the end, until no more pages exist. */
function initDiscoverAutoMore() {
  let raf = 0;
  const nearEnd = () => {
    if (state.tab !== "discover") return;
    const d = state.discover;
    if (!d.more || d.loading || state.search.q.trim().length >= 2) return;
    const y = Math.max(window.scrollY || 0, mainEl.scrollTop || 0);
    const h = Math.max(document.documentElement.scrollHeight || 0, mainEl.scrollHeight || 0);
    const vh = window.innerHeight || document.documentElement.clientHeight || 0;
    if (y + vh >= h - 900) loadDiscover({ append: true });
  };
  window.addEventListener(
    "scroll",
    () => {
      if (state.tab !== "discover" || raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        nearEnd();
      });
    },
    { passive: true }
  );
  // D-pad focus reaches the last cards before any scroll event fires: load more then too.
  viewsEl.addEventListener("focusin", (e) => {
    if (state.tab !== "discover") return;
    const d = state.discover;
    if (!d.more || d.loading || state.search.q.trim().length >= 2) return;
    const card = e.target && e.target.closest ? e.target.closest(".poster-grid .card-wrap") : null;
    if (!card) return;
    const cards = $$("#discover-results .poster-grid .card-wrap");
    const i = cards.indexOf(card);
    if (i >= 0 && i >= cards.length - 8) loadDiscover({ append: true });
  });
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
  topRatedTv: () => tmdb.topRatedTv(1),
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
  popularMovies: "Most Popular",
  popularTv: "Most Popular",
  nowPlaying: "In Cinemas",
  topRated: "Top Rated",
  topRatedTv: "Top Rated",
  upcoming: "Coming Soon",
  anime: "Anime Spotlight",
  history: "Watch History",
};

// Old ZStream home: "Dive Into Entire Universes" collection rail, then category
// tabs (Movies / TV Shows / Editor Picks) with 3-up poster rails.
const HOME_COLLECTIONS = [86311, 726871, 1241, 119, 10, 645];
const collectionCache = new Map();
const HOME_CATS = [
  { id: "movies", name: "Movies", rails: ["popularMovies", "nowPlaying", "topRated"] },
  { id: "tv", name: "TV Shows", rails: ["popularTv", "topRatedTv", "trendingToday"] },
  { id: "editor", name: "Editor Picks", rails: ["trending", "upcoming"] },
];
const HOME_RAIL_TITLES = {
  popularMovies: "Most Popular",
  popularTv: "Most Popular",
  nowPlaying: "In Cinemas",
  topRated: "Top Rated",
  topRatedTv: "Top Rated",
  trendingToday: "Trending Today",
  trending: "Trending This Week",
  anime: "Anime Picks",
  upcoming: "Coming Soon",
};

async function loadCollections() {
  await Promise.all(
    HOME_COLLECTIONS.map(async (id) => {
      const cached = collectionCache.get(id);
      if (cached && Date.now() - cached.ts < 30 * 60 * 1000) return;
      try {
        const data = await tmdb.collection(id);
        if (data && data.id) collectionCache.set(id, { ts: Date.now(), data });
      } catch {}
    })
  );
}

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

function homeHeroItems() {
  const seen = new Set();
  const out = [];
  for (const rid of ["trending", "popularTv", "nowPlaying", "popularMovies", "topRated", "topRatedTv", "trendingToday", "anime"]) {
    const c = railCache.get(rid);
    for (const it of (c && c.items) || []) {
      if (!it || !it.key || !it.backdrop || seen.has(it.key)) continue;
      seen.add(it.key);
      out.push(it);
      if (out.length >= 10) return out;
    }
  }
  return out;
}

function heroTypeLabel(item) {
  if (item.isAnime) return "Anime";
  return item.type === "tv" ? "TV Show" : "Movie";
}

function homeHeroHtml() {
  if (store.settings.featured === false) return "";
  const items = homeHeroItems();
  if (!items.length) return "";
  registerItems(items);
  return (
    `<section class="hero-carousel" aria-roledescription="carousel" aria-label="Featured titles">` +
    `<div class="hero-track" id="hero-track">` +
    items.map((it, i) => {
      const metaBits = [];
      if (it.rating) metaBits.push(`<span class="tmdb-tag">TMDB</span><b class="hero-rate">${esc(Number(it.rating).toFixed(1))}</b>`);
      if (it.year) metaBits.push(`<span>${esc(it.year)}</span>`);
      metaBits.push(`<span>${esc(heroTypeLabel(it))}</span>`);
      const logoUrl = store.settings.imageLogos === false ? null : heroLogoCache.get(it.key);
      return (
        `<article class="hero-slide" data-key="${esc(it.key)}" style="--hero-img:url('${esc(it.backdrop)}')" aria-label="${esc(it.title)}" aria-hidden="${i === 0 ? "false" : "true"}">` +
        `<div class="hero-bg" aria-hidden="true"></div><div class="hero-shade" aria-hidden="true"></div>` +
        `<div class="hero-body">` +
        (logoUrl
          ? `<h2 class="hero-title has-logo" aria-label="${esc(it.title)}"><img class="hero-logo" src="${esc(logoUrl)}" alt=""></h2>`
          : `<h2 class="hero-title">${esc(it.title)}</h2>`) +
        `<div class="hero-meta">${metaBits.join(`<i aria-hidden="true">•</i>`)}</div>` +
        `<p class="hero-ov">${esc(it.overview || "")}</p>` +
        `<div class="hero-actions">` +
        `<button type="button" class="hero-btn play" data-act="hero-play" data-key="${esc(it.key)}">${icon("play")}<span>Play Now</span></button>` +
        `<button type="button" class="hero-btn more" data-act="open" data-key="${esc(it.key)}"><span class="hero-i">i</span><span>More Info</span></button>` +
        `</div></div></article>`
      );
    }).join("") +
    `</div>` +
    (items.length > 1
      ? `<div class="hero-dots" role="tablist" aria-label="Choose featured title">${items
          .map((it, i) => `<button type="button" class="hero-dot${i === 0 ? " active" : ""}" data-hero-dot="${i}" role="tab" aria-label="${esc(it.title)}" aria-selected="${i === 0 ? "true" : "false"}"></button>`)
          .join("")}</div>`
      : "") +
    `</section>`
  );
}

function initHeroCarousel() {
  clearHeroTimer();
  if (state.tab !== "home") return;
  const carousel = viewsEl.querySelector(".hero-carousel");
  if (!carousel) return;
  const track = carousel.querySelector(".hero-track");
  const dots = Array.from(carousel.querySelectorAll(".hero-dot"));
  if (!track) return;
  loadHeroLogos(homeHeroItems());
  if (dots.length < 2) return;
  let idx = 0;
  const setActive = (i) => {
    idx = Math.max(0, Math.min(dots.length - 1, i));
    dots.forEach((d, j) => {
      d.classList.toggle("active", j === idx);
      d.setAttribute("aria-selected", j === idx ? "true" : "false");
    });
    Array.from(track.children).forEach((s, j) => {
      const on = j === idx;
      s.setAttribute("aria-hidden", on ? "false" : "true");
      // Inactive slides must leave the D-pad and accessibility tree; otherwise
      // focus can land on a hidden Play Now button and the focus ring vanishes.
      if (on) {
        s.removeAttribute("inert");
        s.inert = false;
      } else {
        s.setAttribute("inert", "");
        s.inert = true;
      }
    });
  };
  let scrollTimer = 0;
  track.addEventListener(
    "scroll",
    () => {
      clearTimeout(scrollTimer);
      scrollTimer = setTimeout(() => {
        const i = Math.round(track.scrollLeft / Math.max(1, track.clientWidth));
        if (i !== idx) setActive(i);
      }, 90);
    },
    { passive: true }
  );
  const goTo = (i, smooth = true) => {
    setActive(i);
    try {
      track.scrollTo({ left: idx * track.clientWidth, behavior: smooth ? "smooth" : "auto" });
    } catch {
      track.scrollLeft = idx * track.clientWidth;
    }
  };
  const reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const focusInside = () => !!(document.activeElement && carousel.contains(document.activeElement));
  const restart = () => {
    clearHeroTimer();
    if (reduce) return;
    heroTimer = setInterval(() => {
      if (state.tab !== "home" || state.menuOpen || (player && player.isOpen) || document.body.classList.contains("modal-open") || document.hidden || focusInside()) return;
      goTo((idx + 1) % dots.length);
    }, 8000);
  };
  dots.forEach((d, i) =>
    d.addEventListener("click", () => {
      goTo(i);
      restart();
    })
  );
  setActive(0);
  // Hold the carousel still while a remote control focus sits on a hero button.
  carousel.addEventListener("focusin", clearHeroTimer);
  carousel.addEventListener("focusout", (e) => {
    if (!e.relatedTarget || !carousel.contains(e.relatedTarget)) restart();
  });
  restart();
}

function homeSub(item) {
  return `${heroTypeLabel(item)}${item.year ? ` • ${item.year}` : ""}`;
}

function collectionCardHtml(c) {
  const src = img(c.backdrop_path, "w780") || img(c.poster_path, "w500");
  return (
    `<div class="wcard-wrap"><button type="button" class="wcard collection-card" data-act="open-collection" data-id="${esc(c.id)}" aria-label="${esc(c.name)}">` +
    `<span class="wthumb"><img loading="lazy" src="${esc(src)}" alt="" onerror="this.style.visibility='hidden'"></span>` +
    `<span class="wmeta"><span class="wtitle">${esc(c.name)}</span></span></button></div>`
  );
}

/** One home row, in the order saved by Settings > Home layout (and hidden when turned off there). */
function homeSectionHtml(id, shownIds, grid, limit) {
  if (!shownIds.has(id)) return "";
  const title = HOME_RAIL_TITLES[id] || RAIL_TITLES[id] || id;
  if (id === "continue") {
    const cont = store.continueList();
    if (!cont.length) return "";
    return railHtml(
      "continue",
      cont
        .slice(0, limit)
        .map((rec) => {
          const pct = !rec.nextUp && rec.d > 0 ? Math.round((Number(rec.t) / Number(rec.d)) * 100) : 0;
          return wideCard({ item: rec.item, act: "open", key: rec.key, sub: continueSub(rec), pct: rec.nextUp ? 0 : pct, tag: rec.item.type === "tv" ? "TV" : "Movie", chip: { act: "remove-progress", label: "Remove from Continue Watching" }, edit: state.continueEdit });
        })
        .join(""),
      { title: RAIL_TITLES.continue, grid, wide: true, action: { act: "continue-edit", label: state.continueEdit ? "Done" : "Edit" } }
    );
  }
  if (id === "collections") {
    const cols = HOME_COLLECTIONS.map((cid) => collectionCache.get(cid)).filter(Boolean).map((c) => c.data).slice(0, limit);
    if (!cols.length) return "";
    return railHtml("collections", cols.map(collectionCardHtml).join(""), { title: "Dive Into Entire Universes", grid, wide: true });
  }
  if (id === "bookmarks") {
    const list = store.myList || [];
    if (!list.length) return "";
    return railHtml(
      "bookmarks",
      list.slice(0, limit).map((it) => cardHtml(it, { chip: { act: "remove-bookmark", label: "Remove bookmark", icon: icon("bookmark") } })).join(""),
      { title: RAIL_TITLES.bookmarks, grid, cls: "home-poster-rail" }
    );
  }
  if (id === "history") {
    const histTop = dedupeHistory(store.historyList());
    if (!histTop.length) return "";
    return railHtml(
      "history",
      histTop
        .slice(0, limit)
        .map((h) => {
          const pct = !h.finished && h.d > 0 ? Math.round((Number(h.t) / Number(h.d)) * 100) : null;
          const sub = [h.item.type === "tv" ? `S${h.season || 1} E${h.episode || 1}` : "Movie", h.finished ? "Finished" : pct != null ? `${pct}% watched` : "", h.updatedAt ? timeAgo(h.updatedAt) : ""].filter(Boolean).join(" · ");
          return wideCard({ item: h.item, act: "open", key: h.key || h.item.key, sub, pct, tag: h.finished ? "Finished" : "", chip: { act: "remove-history", label: "Remove from history" }, hkey: h.hkey });
        })
        .join(""),
      { title: RAIL_TITLES.history, grid, wide: true }
    );
  }
  const c = railCache.get(id);
  const items = ((c && c.items) || []).slice(0, limit);
  if (!items.length) return "";
  const cls = id === "anime" ? "home-poster-rail anime-rail" : "home-poster-rail";
  return railHtml(id, items.map((it) => cardHtml(it, { sub: homeSub(it) })).join(""), { title, grid, cls });
}

function homeRailsHtml() {
  const s = store.settings;
  const grid = s.viewMode === "grid";
  const order = visibleHomeIds();
  const shownIds = new Set(order);
  const greeting = greetingLine();
  const limit = Math.max(5, Math.min(40, Math.round(Number(s.carouselLimit) || 20)));

  const errorHtml = state.home.error
    ? `<div class="home-error" role="alert"><div class="home-error-text"><b>Some home rows could not load</b><span>${esc(state.home.error)} Check your connection, then try again.</span></div><button type="button" class="btn small primary" data-act="retry-home">${icon("refresh")} Try again</button></div>`
    : "";
  let rails = "";
  for (const id of order) rails += homeSectionHtml(id, shownIds, grid, limit);
  let html = homeHeroHtml() + errorHtml + rails;
  if (!rails.trim()) {
    html += `<section class="home-blank"><div class="state-card"><div class="state-ico">${icon("tv")}</div><h3>Nothing to show yet</h3><p>${esc(greeting.sub)}</p><div class="row-actions"><button type="button" class="btn primary" data-act="retry-home">Try again</button></div></div></section>`;
  }
  return html;
}

async function renderHome(opts = {}) {
  const token = ++state.home.token;
  renderChrome();
  const need = Object.keys(RAIL_FETCH);
  if (!need.every((id) => railCache.has(id)) || !HOME_COLLECTIONS.every((id) => collectionCache.has(id))) {
    setView(`<section class="view home-view home-loading"><div class="spinner"></div></section>`);
  }
  const errors = [];
  await Promise.all([
    ...need.map(async (id) => {
      try {
        await loadRailItems(id);
      } catch (e) {
        errors.push((e && e.message) || "Network error");
      }
    }),
    loadCollections(),
  ]);
  if (token !== state.home.token || state.tab !== "home") return;
  state.home.error = errors.length ? String(errors[0]) : "";
  setView(`<section class="view home-view">${homeRailsHtml()}<div class="footer-space"></div></section>`);
  initHeroCarousel();
  if (opts.focus) {
    const el = viewsEl.querySelector(opts.focus) || viewsEl.querySelector('[data-act="hero-play"], .card, .brand-pill');
    if (el) spatial.focus(el, { scroll: false, instant: true });
  } else {
    const restored = applyPendingRestore();
    if (!restored && opts.focusTopbar) {
      const el = topbarEl.querySelector(opts.focusTopbar);
      if (el) spatial.focus(el, { scroll: false, instant: true });
    }
  }
}

// ---------------------------------------------------------------------------
// Collections (old ZStream sheet: title, sort pills, overview, 3-up poster grid)
// ---------------------------------------------------------------------------

function collectionParts() {
  const c = state.collection;
  const parts = ((c && c.data && c.data.parts) || []).slice();
  if (c && c.sort === "rating") parts.sort((a, b) => (b.vote_average || 0) - (a.vote_average || 0));
  else parts.sort((a, b) => String(a.release_date || "9999").localeCompare(String(b.release_date || "9999")));
  return parts;
}

function collectionSheetHtml() {
  const c = state.collection;
  const close = `<button type="button" class="collection-close" data-act="close-collection" aria-label="Close">${icon("close")}</button>`;
  if (!c) return `<section class="view page collection-view"><div class="collection-sheet">${close}</div></section>`;
  if (c.error && !c.data)
    return (
      `<section class="view page collection-view"><div class="collection-sheet">${close}<h1 class="collection-title">Collection</h1>` +
      `<div class="state-card"><div class="state-ico">${icon("bookmark")}</div><h3>Could not load this collection</h3><p>${esc(c.error)}</p><div class="row-actions"><button type="button" class="btn primary" data-act="collection-retry">${icon("refresh")} Try again</button></div></div></div></section>`
    );
  if (!c.data)
    return `<section class="view page collection-view"><div class="collection-sheet">${close}<div class="collection-loading"><div class="spinner"></div></div></div></section>`;
  const data = c.data;
  const parts = collectionParts();
  const items = parts.map((p) => normalizeItem({ ...p, media_type: "movie" }, "movie")).filter(Boolean);
  registerItems(items);
  const cards = items.map((it) => cardHtml(it, { sub: it.year ? String(it.year) : "" })).join("");
  const sort = c.sort === "rating" ? "rating" : "release";
  return (
    `<section class="view page collection-view"><div class="collection-sheet">${close}` +
    `<h1 class="collection-title">${esc(data.name || "Collection")}</h1>` +
    `<div class="collection-meta"><span>${parts.length} movie${parts.length === 1 ? "" : "s"}</span>` +
    `<button type="button" class="collection-bookmark" data-act="collection-bookmark">${icon("bookmark")}<span>Bookmark all</span></button></div>` +
    `<div class="collection-sort"><span>Sort by:</span>` +
    `<button type="button" class="collection-sort-btn${sort === "release" ? " active" : ""}" data-act="collection-sort" data-sort="release">Release</button>` +
    `<button type="button" class="collection-sort-btn${sort === "rating" ? " active" : ""}" data-act="collection-sort" data-sort="rating">Rating</button></div>` +
    (data.overview ? `<p class="collection-ov">${esc(data.overview)}</p>` : "") +
    `<div class="poster-grid collection-grid">${cards}</div>` +
    `</div></section>`
  );
}

function renderCollection() {
  setView(collectionSheetHtml());
  applyPendingRestore();
}

async function loadCollection() {
  const c = state.collection;
  if (!c) return;
  const token = c.token;
  if (!c.data) {
    try {
      const data = await tmdb.collection(c.id);
      if (!state.collection || state.collection.token !== token) return;
      c.data = data;
      if (data && data.id) collectionCache.set(c.id, { ts: Date.now(), data });
    } catch (e) {
      if (!state.collection || state.collection.token !== token) return;
      c.error = (e && e.message) || "Network error";
    }
  }
  if (state.tab === "collection" && state.collection && state.collection.token === token) renderCollection();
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
    const recent = Array.isArray(s.recent) ? s.recent.filter((r) => typeof r === "string" && r) : [];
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

/** Show search results in place of the Browse filters while the query has 2 or more characters. */
function renderSearchResults() {
  const searching = state.search.q.trim().length >= 2;
  // Also show the search panel while the box has focus, so recent and suggested searches are reachable.
  const panelOpen = searching || !!state.search.focused;
  const panel = document.getElementById("search-panel");
  const browse = document.getElementById("disc-browse");
  if (panel) panel.classList.toggle("hidden", !panelOpen);
  if (browse) browse.classList.toggle("hidden", panelOpen);
  $$('[data-act="search-filter"]').forEach((c) => c.classList.toggle("active", c.dataset.filter === state.search.filter));
  if (!panelOpen) return;
  const box = document.getElementById("search-results");
  if (box) box.innerHTML = searchResultsHtml();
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
  const prevRecent = Array.isArray(s.recent) ? s.recent.filter((x) => typeof x === "string" && x) : [];
  const rec = [q, ...prevRecent.filter((x) => x.toLowerCase() !== q.toLowerCase())].slice(0, 8);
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
  if (d.type === "anime") {
    if (apiType === "tv") params.with_origin_country = "JP";
    else params.with_original_language = "ja";
  }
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

function discGroup(label, act, options) {
  return (
    `<div class="disc-group"><h3 class="disc-group-title">${esc(label)}</h3><div class="disc-list" role="group" aria-label="${esc(label)}">` +
    options
      .map(
        (o) =>
          `<button type="button" class="disc-opt${o.active ? " active" : ""}" data-act="${esc(act)}" data-value="${esc(o.value)}" aria-pressed="${o.active ? "true" : "false"}"><span class="disc-opt-label">${esc(o.label)}</span>${o.active ? `<span class="disc-tick" aria-hidden="true">${icon("check")}</span>` : ""}</button>`
      )
      .join("") +
    `</div></div>`
  );
}

function discoverHtml() {
  const d = state.discover;
  const s = state.search;
  const searching = s.q.trim().length >= 2;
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
        ? `<div class="disc-auto" id="disc-auto" aria-hidden="true">${d.loading ? `<span class="spinner tiny"></span>` : ""}</div>`
        : d.items.length
        ? `<p class="panel-note disc-end">That is the end of the list. Change a filter to see more.</p>`
        : "");
  }
  const filters =
    discGroup("Type", "discover-type", DISCOVER_TYPES.map((t) => ({ value: t.id, label: t.name, active: d.type === t.id }))) +
    discGroup("Order", "discover-sort", DISCOVER_SORTS.map((s) => ({ value: s.id, label: s.name, active: d.sort === s.id }))) +
    discGroup(
      "Genre",
      "discover-genre",
      [{ value: "0", label: "Any genre", active: !d.genre }].concat(genres.map((g) => ({ value: String(g.id), label: g.name, active: Number(d.genre) === Number(g.id) })))
    ) +
    discGroup("Year", "discover-year", DISCOVER_YEARS.map((y) => ({ value: y, label: y || "Any year", active: String(d.year || "") === y }))) +
    discGroup("Rating", "discover-rating", DISCOVER_RATINGS.map((r) => ({ value: r.id, label: r.name, active: String(d.rating || "") === r.id })));
  const searchBar =
    `<div class="search-bar browse-search"><span class="search-ico">${icon("search")}</span><input id="search-input" class="search-input" type="search" placeholder="Search movies, TV shows, anime…" value="${esc(s.q)}" autocomplete="off" spellcheck="false" enterkeyhint="search" aria-label="Search or browse"><button type="button" class="search-clear${s.q ? "" : " hidden"}" id="search-clear" data-act="search-clear" aria-label="Clear search">${icon("close")}</button></div>`;
  const panelOpen = searching || !!s.focused;
  const searchPanel =
    `<div id="search-panel"${panelOpen ? "" : ` class="hidden"`}>` +
    `<div class="chips">${SEARCH_FILTERS.map((f) => `<button type="button" class="chip${s.filter === f.id ? " active" : ""}" data-act="search-filter" data-filter="${f.id}">${esc(f.name)}</button>`).join("")}</div>` +
    `<div id="search-results">${panelOpen ? searchResultsHtml() : ""}</div>` +
    `</div>`;
  return (
    `<section class="view page discover-view">` +
    `<div class="page-head"><div><h1 class="page-title">${icon("compass")} Search &amp; Browse</h1><p class="page-lead">Search titles at the top, or pick filters on the left.</p></div>` +
    (!searching && discoverHasFilters(d) ? `<button type="button" class="btn small" data-act="discover-reset">${icon("close")} Reset filters</button>` : "") +
    `</div>` +
    searchBar +
    searchPanel +
    `<div id="disc-browse"${panelOpen ? ` class="hidden"` : ""}>` +
    `<div class="disc-layout">` +
    `<aside class="disc-panel disc-side" aria-label="Browse filters">` +
    `<div class="disc-side-head"><span class="disc-side-title">Filters</span>${discoverHasFilters(d) ? `<button type="button" class="disc-reset-link" data-act="discover-reset">Reset</button>` : ""}</div>` +
    filters +
    `</aside>` +
    `<div class="disc-results-col">` +
    `<div class="disc-summary"><span>${esc(discoverSummary(d))}</span>${d.items.length ? `<span class="disc-count">${d.items.length} title${d.items.length === 1 ? "" : "s"} loaded</span>` : ""}</div>` +
    `<div id="discover-results">${results}</div>` +
    `</div>` +
    `</div>` +
    `</div>` +
    `<div class="footer-space"></div></section>`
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
    // Keep going until TMDB has no more pages (TMDB stops at page 500).
    const total = Number(res.total_pages) || 0;
    d.more = items.length > 0 && (total ? d.page < Math.min(total, 500) : items.length >= 20);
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
  // Back from a title keeps the loaded pages and scroll position; only a fresh open reloads page 1.
  if (state.discover.items.length && pendingRestore) return;
  loadDiscover();
}

/** Open Browse with optional filters (genre chips on a detail page, or a clean start). */
function openDiscover(opts = {}) {
  const d = state.discover;
  // Genre links open Browse in filter mode, so drop any search text that was left in the box.
  clearTimeout(searchTimer);
  state.search.token++;
  state.search.q = "";
  state.search.results = [];
  state.search.loading = false;
  state.search.error = "";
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
  const seq = ++personSeq;
  const label = name || "Actor";
  modal.open(
    `<div class="kicker">Cast</div><h2 class="modal-title">${esc(label)}</h2><p class="modal-status" id="person-status">Loading profile and filmography…</p><div class="modal-actions"><button type="button" class="btn" data-act="upd-close">Close</button></div>`,
    { kind: "person", focus: '[data-act="upd-close"]' }
  );
  try {
    const p = await tmdb.person(id);
    if (seq !== personSeq || !state.modal || state.modal.kind !== "person") return;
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
      `<div class="person-head">${photo ? `<span class="person-photo"><img src="${esc(photo)}" alt=""></span>` : ""}<div><h2 class="modal-title" id="modal-title">${esc(p.name || label)}</h2><p class="person-facts">${facts.map((x) => esc(x)).join(" · ")}</p></div></div>` +
      (bio ? `<p class="person-bio">${esc(bio.length > 520 ? `${bio.slice(0, 520).trimEnd()}…` : bio)}</p>` : "") +
      `<h3 class="person-sec">Known for</h3>${creditsHtml}` +
      `<div class="modal-actions"><button type="button" class="btn" data-act="upd-close">Close</button></div>`;
    box.scrollTop = 0;
    const closeBtn = box.querySelector(".modal-actions .btn");
    if (closeBtn) spatial.focus(closeBtn, { scroll: false, instant: true });
  } catch (e) {
    if (seq !== personSeq || !state.modal || state.modal.kind !== "person") return;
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

function bookmarkGroupsOf(item) {
  return Array.isArray(item && item.groups) ? item.groups.filter((g) => typeof g === "string" && g.trim()) : [];
}

/** Bookmarks tab: sections for Catflix groups, MeowTV lists (Planned / Completed) and plain bookmarks. */
function bookmarksBodyHtml(list) {
  const order = (sync && sync.groupOrder) || [];
  const byGroup = new Map();
  const rest = [];
  for (const it of list) {
    const gs = bookmarkGroupsOf(it);
    if (!gs.length) {
      rest.push(it);
      continue;
    }
    for (const g of gs) {
      if (!byGroup.has(g)) byGroup.set(g, []);
      byGroup.get(g).push(it);
    }
  }
  const mwLabels = { planned: "Planned on MeowTV", completed: "Completed on MeowTV" };
  const mw = new Map();
  const plain = [];
  for (const it of rest) {
    const st = String(it.mwStatus || "");
    if (mwLabels[st]) {
      if (!mw.has(st)) mw.set(st, []);
      mw.get(st).push(it);
    } else plain.push(it);
  }
  const chip = { act: "remove-bookmark", label: "Remove bookmark", icon: icon("bookmark") };
  const grid = (items) => `<div class="poster-grid">${items.map((it) => cardHtml(it, { chip })).join("")}</div>`;
  if (!byGroup.size && !mw.size) return grid(list);
  const rank = (name) => {
    const i = order.indexOf(name);
    return i < 0 ? 1e6 : i;
  };
  const names = [...byGroup.keys()].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
  let html = "";
  for (const name of names) {
    const items = byGroup.get(name);
    html += `<section class="bm-group"><h3 class="bm-group-title">${icon("party")}<span>${esc(name)}</span><em>${items.length}</em></h3>${grid(items)}</section>`;
  }
  for (const st of ["planned", "completed"]) {
    const items = mw.get(st);
    if (!items) continue;
    html += `<section class="bm-group"><h3 class="bm-group-title">${icon("list")}<span>${esc(mwLabels[st])}</span><em>${items.length}</em></h3>${grid(items)}</section>`;
  }
  if (plain.length) html += `<section class="bm-group"><h3 class="bm-group-title">${icon("bookmark")}<span>Bookmarks</span><em>${plain.length}</em></h3>${grid(plain)}</section>`;
  return html;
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
            return wideCard({ item: rec.item, act: "open", key: rec.key, sub: continueSub(rec), pct: rec.nextUp ? 0 : pct, tag: rec.item.type === "tv" ? "TV" : "Movie", chip: { act: "remove-progress", label: "Remove from Continue Watching" }, edit: state.continueEdit });
          })
          .join("")}</div>`
      : `<div class="state-card"><div class="state-ico">${icon("play")}</div><h3>No Continue Watching yet</h3><p>Start a movie or episode. Your position is saved for this profile and pushed to your connected accounts.</p><div class="row-actions"><button type="button" class="btn primary" data-act="nav-home">Browse home</button></div></div>`;
  } else if (tab === "bookmarks") {
    const list = store.myList || [];
    body = list.length
      ? bookmarksBodyHtml(list)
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
    `</div><div class="mylist-sync"><span class="mylist-sync-text">${account.loggedIn ? (st.state === "syncing" ? "Syncing…" : st.lastSync ? `Synced ${timeAgo(st.lastSync)}` : "Ready to sync") : "Not connected · data stays on this device"}</span>` +
    (tab === "continue" && counts.cont > 0 ? `<button type="button" class="btn small${state.continueEdit ? " primary" : ""}" data-act="continue-edit">${state.continueEdit ? "Done" : `${icon("edit")} Edit`}</button>` : "") +
    `<button type="button" class="btn small" data-act="sync-now"${st.state === "syncing" ? " disabled" : ""}>${icon("refresh")} Sync</button></div></div>` +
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

/** True when the TMDB air date is today or already past (one day of slack). */
function episodeAired(airDate) {
  const d = String(airDate || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return true;
  const limit = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  return d <= limit;
}

function shapeTmdbEpisodes(sdata) {
  return ((sdata && sdata.episodes) || [])
    .map((e) => {
      const airDate = e.air_date || "";
      return {
        number: Number(e.episode_number),
        title: e.name || "",
        overview: e.overview || "",
        air_date: airDate,
        still: img(e.still_path, "w300"),
        runtime: Number(e.runtime) || 0,
        aired: episodeAired(airDate),
      };
    })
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
  clearTopBack();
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
  state.menuOpen = false;
  state.detail = { item, loading: true, token, season: 1, seasons: [], episodes: [], epShown: 60, loadingEpisodes: false, episodesError: "", data: null, error: "", miruro: null, focusPending: true };
  mainEl.scrollTop = 0;
  window.scrollTo(0, 0);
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
    full.releaseDate = dateStr;
    full.language = String(d.original_language || "").toUpperCase();
    full.cert = detailCert(item.type, d);
    full.seasonTotal = Array.isArray(d.seasons) ? d.seasons.length : Number(d.number_of_seasons) || 0;
    full.collection = item.type === "movie" && d.belongs_to_collection && d.belongs_to_collection.id ? { id: d.belongs_to_collection.id, name: d.belongs_to_collection.name || "Collection" } : null;
    full.logoUrl = "";
    full.logoUrls = [];
    if (store.settings.imageLogos !== false) {
      try {
        const imgs = await tmdb.images(item.type, item.id);
        if (token !== state.detailToken) return;
        full.logoUrls = logoTryUrls((imgs && imgs.logos) || []);
        full.logoUrl = full.logoUrls[0] || "";
      } catch (_) {
        full.logoUrl = "";
        full.logoUrls = [];
      }
    }
    full.recs = (((d.recommendations && d.recommendations.results) || []).map((r) => normalizeItem(r, item.type)).filter(Boolean)).slice(0, 14);
    registerItems(full.recs);
    full.isAnime = !!item.isAnime || isAnimeMeta(d);
    full.imdbId = (d.external_ids && d.external_ids.imdb_id) || full.imdbId || "";
    const seasons = d.seasons ? seasonsOf(d) : [];
    let season = seasons[0] ? seasons[0].number : 1;
    const saved = store.getProgress(item.key);
    if (saved && saved.season != null && seasons.some((s) => Number(s.number) === Number(saved.season))) season = Number(saved.season);
    state.detail = { ...state.detail, item: full, data: d, seasons, season, loading: false, epShown: 60 };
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
  const want = Number(season) || 1;
  d.season = want;
  d.loadingEpisodes = true;
  d.episodesError = "";
  d.episodes = [];
  d.epShown = 60;
  renderDetail();
  const stale = () => token !== state.detailToken || !state.detail || Number(state.detail.season) !== want;
  try {
    const sd = await tmdb.season(d.item.id, want);
    if (stale()) return;
    state.detail.episodes = shapeTmdbEpisodes(sd);
  } catch (e) {
    if (stale()) return;
    state.detail.episodesError = (e && e.message) || "Could not load episodes.";
  }
  if (stale()) return;
  state.detail.loadingEpisodes = false;
  renderDetail();
}

function detailPlayTarget(d) {
  const saved = store.getProgress(d.item.key);
  if (d.item.type === "tv") {
    const seasons = Array.isArray(d.seasons) ? d.seasons : [];
    const seasonNum = Number(d.season) || (seasons[0] ? Number(seasons[0].number) : 1) || 1;
    const eps = Array.isArray(d.episodes) ? d.episodes : [];
    const hasEp = (n) => !eps.length || eps.some((e) => Number(e.number) === Number(n));
    // Resume or continue only when the saved episode is in the season on screen.
    if (saved && Number(saved.season) === seasonNum && Number(saved.episode) > 0 && hasEp(saved.episode)) {
      if (!saved.nextUp) return { season: seasonNum, episode: Number(saved.episode), startAt: Number(saved.t) || 0, label: `Resume S${seasonNum} E${saved.episode}` };
      return { season: seasonNum, episode: Number(saved.episode), startAt: 0, label: `Play S${seasonNum} E${saved.episode}` };
    }
    // A picked season chip controls Play, so season 6 starts season 6.
    const firstAired = eps.find((e) => e.aired !== false) || eps[0];
    const firstEp = firstAired && Number.isFinite(Number(firstAired.number)) ? Number(firstAired.number) : 1;
    return { season: seasonNum, episode: firstEp, startAt: 0, label: seasons.length > 1 ? `Play S${seasonNum} E${firstEp}` : "Play episode 1" };
  }
  if (saved && Number(saved.t) > 10) return { season: 0, episode: 0, startAt: Number(saved.t), label: `Resume · ${fmtTime(saved.t)}` };
  return { season: 0, episode: 0, startAt: 0, label: "Play movie" };
}

function detailCert(type, d) {
  try {
    if (type === "movie") {
      const list = (d && d.release_dates && d.release_dates.results) || [];
      const us = list.find((x) => x && x.iso_3166_1 === "US") || list[0];
      const cert = us && (us.release_dates || []).map((r) => r && r.certification).find((c) => c && String(c).trim());
      return cert ? String(cert).trim() : "—";
    }
    const list = (d && d.content_ratings && d.content_ratings.results) || [];
    const us = list.find((x) => x && x.iso_3166_1 === "US") || list[0];
    return us && us.rating ? String(us.rating) : "—";
  } catch {
    return "—";
  }
}

function detailHistoryItem(item) {
  const out = {};
  for (const k of ["key", "source", "id", "type", "title", "poster", "backdrop", "year", "rating", "isAnime", "overview", "genres", "runtime"]) {
    if (item[k] !== undefined) out[k] = item[k];
  }
  return out;
}

function detailWatched(item, d) {
  if (!item || !d) return false;
  if (item.type === "tv") {
    const eps = d.episodes || [];
    return eps.length > 0 && eps.every((e) => store.isWatched(item.key, d.season, e.number));
  }
  const h = store.getHistory(`${item.key}|s0e0`);
  return !!(h && h.finished);
}

function detailCloseBtn() {
  return `<button type="button" class="od-close" data-act="detail-back" aria-label="Close">${icon("close")}</button>`;
}

function renderDetail() {
  const d = state.detail;
  if (!d || state.tab !== "detail") return;
  if (d.loading) {
    setView(`<section class="view detail-view od-view"><div class="od-sheet od-sheet-plain">${detailCloseBtn()}<div class="state-card"><div class="spinner"></div><p>Loading title…</p></div></div></section>`);
    return;
  }
  if (d.error) {
    setView(
      `<section class="view detail-view od-view"><div class="od-sheet od-sheet-plain">${detailCloseBtn()}` +
        `<div class="state-card"><div class="state-ico">${icon("info")}</div><h3>Could not open this title</h3><p>${esc(d.error)}</p><div class="row-actions"><button type="button" class="btn" data-act="detail-back">Back</button><button type="button" class="btn primary" data-act="detail-retry">${icon("refresh")} Try again</button></div></div></div></section>`
    );
    if (d.focusPending) {
      d.focusPending = false;
      const retry = viewsEl.querySelector('[data-act="detail-retry"]');
      if (retry) spatial.focus(retry, { scroll: false, instant: true });
    }
    return;
  }
  const item = d.item;
  const inList = store.inMyList(item.key);
  const hasCatflix = !!(account.active() && account.active().services.catflix);
  const watched = detailWatched(item, d);
  const genres = Array.isArray(item.genres) ? item.genres : [];
  const genresHtml = genres.length
    ? `<div class="od-chips">${genres
        .slice(0, 8)
        .map((g) => {
          const gid = g && typeof g === "object" ? g.id : 0;
          const gname = g && typeof g === "object" ? g.name : g;
          return gid
            ? `<button type="button" class="od-chip genre-link" data-act="genre-browse" data-genre-id="${gid}" data-genre-name="${esc(gname)}" aria-label="Browse ${esc(gname)} titles">${esc(gname)}</button>`
            : `<span class="od-chip">${esc(gname)}</span>`;
        })
        .join("")}</div>`
    : "";

  const metaBits = [];
  metaBits.push(`<span class="od-pill od-rating"><span class="tmdb-tag">TMDB</span>${item.rating ? `<b>${esc(Number(item.rating).toFixed(1))}</b>` : ""}</span>`);
  if (item.year) metaBits.push(`<span class="od-pill">${esc(item.year)}</span>`);
  metaBits.push(`<span class="od-pill">${item.isAnime ? "Anime" : item.type === "tv" ? "TV Series" : "Movie"}</span>`);
  const metaHtml = `<div class="od-meta">${metaBits.join("")}</div>`;

  const dateStr = item.releaseDate || (item.year ? String(item.year) : "");
  const facts =
    item.type === "tv"
      ? [["Seasons", String(item.seasonTotal || (d.seasons && d.seasons.length) || "—")], ["Release date", dateStr || "—"], ["Language", item.language || "—"], ["Rating", item.cert || "—"]]
      : [["Runtime", item.runtime ? `${Number(item.runtime)} min` : "—"], ["Release date", dateStr || "—"], ["Language", item.language || "—"], ["Rating", item.cert || "—"]];
  const factsHtml = `<div class="od-facts">${facts.map(([k, v]) => `<div class="od-fact"><span class="od-fact-label">${esc(k)}</span><span class="od-fact-value">${esc(v)}</span></div>`).join("")}</div>`;
  const posterHtml = item.poster
    ? `<div class="od-poster-card"><img loading="lazy" src="${esc(item.poster)}" alt="" onerror="this.parentElement.style.display='none'"></div>`
    : "";
  const summaryMain = (item.overview ? `<p class="od-ov">${esc(item.overview)}</p>` : "") + genresHtml;
  const summaryHtml =
    posterHtml || summaryMain
      ? `<div class="od-summary${posterHtml ? " has-poster" : ""}">${posterHtml}${summaryMain ? `<div class="od-summary-main">${summaryMain}</div>` : ""}</div>`
      : "";

  const collHtml = item.collection
    ? `<button type="button" class="od-collection" data-act="open-collection" data-id="${esc(item.collection.id)}"><span class="od-coll-ico">${icon("film")}</span><span class="od-coll-text"><span class="od-coll-label">Collection</span><span class="od-coll-name">${esc(item.collection.name)}</span></span><span class="od-coll-chev" aria-hidden="true">›</span></button>`
    : "";

  let seasonsHtml = "";
  if (item.type === "tv") {
    const chipLabel = (s) => {
      const name = seasonDisplayName(s.name, s.number);
      return name ? `S${s.number} · ${name}` : `S${s.number}`;
    };
    const activeSeason = d.seasons.find((s) => Number(s.number) === Number(d.season));
    const activeSeasonName = activeSeason ? seasonDisplayName(activeSeason.name, activeSeason.number) : "";
    const chips = d.seasons.length
      ? `<div class="od-season-chips">${d.seasons.map((s) => `<button type="button" class="od-season-chip${Number(s.number) === Number(d.season) ? " active" : ""}" data-act="season" data-season="${s.number}" title="${esc(chipLabel(s))}">${esc(chipLabel(s))}</button>`).join("")}</div>`
      : "";
    let epsBody = "";
    if (d.loadingEpisodes) epsBody = `<div class="od-empty">Loading episodes…</div>`;
    else if (d.episodesError) epsBody = `<div class="od-empty">${esc(d.episodesError)}</div><button type="button" class="od-more" data-act="season-retry">Try again</button>`;
    else if (!d.episodes.length) epsBody = `<div class="od-empty">No episodes listed for this season.</div>`;
    else {
      const list = d.episodes.slice(0, d.epShown);
      epsBody =
        `<div class="od-ep-list">` +
        list
          .map((e) => {
            const seen = store.isWatched(item.key, d.season, e.number);
            const upcoming = e.aired === false;
            const epTitle = e.title && e.title.trim() !== `Episode ${e.number}` ? e.title : "";
            const sub = [epTitle, upcoming ? `Upcoming${e.air_date ? ` · ${e.air_date}` : ""}` : ""].filter(Boolean).join(" · ");
            return (
              `<button type="button" class="od-ep${seen ? " is-watched" : ""}${upcoming ? " is-upcoming" : ""}" data-act="episode" data-season="${d.season}" data-episode="${e.number}" aria-label="Episode ${e.number}${e.title ? `: ${esc(e.title)}` : ""}${upcoming ? " (upcoming)" : ""}">` +
              `<span class="od-ep-thumb">${e.still ? `<img loading="lazy" src="${esc(e.still)}" alt="">` : ""}<b>E${esc(e.number)}</b></span>` +
              `<span class="od-ep-info"><span class="od-ep-title">Episode ${esc(e.number)}</span>${sub ? `<span class="od-ep-sub">${esc(sub)}</span>` : ""}</span></button>`
            );
          })
          .join("") +
        `</div>` +
        (d.episodes.length > d.epShown ? `<button type="button" class="od-more" data-act="more-episodes">Show more episodes</button>` : "");
    }
    seasonsHtml = `<h2 class="od-sec-title od-seasons-first">Seasons</h2>${chips}<h2 class="od-sec-title">Episodes${activeSeasonName ? `<span class="od-sec-name"> · ${esc(activeSeasonName)}</span>` : ""}</h2>${epsBody}`;
  }

  const cast = Array.isArray(item.cast) ? item.cast : [];
  const castHtml = cast.length
    ? `<h2 class="od-sec-title">Cast</h2><div class="od-cast">` +
      cast
        .map(
          (c) =>
            `<button type="button" class="od-cast-item" data-act="person-open" data-person="${esc(c.id)}" data-name="${esc(c.name)}">` +
            `<span class="od-cast-ava"><i>${esc(String(c.name || "?").charAt(0).toUpperCase())}</i>${c.profile ? `<img loading="lazy" src="${esc(c.profile)}" alt="" onerror="this.style.display='none'">` : ""}</span>` +
            `<span class="od-cast-name">${esc(c.name)}</span>${c.character ? `<span class="od-cast-role">${esc(c.character)}</span>` : ""}</button>`
        )
        .join("") +
      `</div>`
    : "";
  const recs = Array.isArray(item.recs) ? item.recs : [];
  const recsHtml = recs.length ? `<h2 class="od-sec-title">Similar</h2><div class="od-similar-rail">${recs.map((it) => cardHtml(it)).join("")}</div>` : "";
  const audioPref = store.settings.miruroAudio === "dub" ? "dub" : "sub";
  const playLabel = detailPlayTarget(d).label;
  const audioHtml = item.isAnime
    ? `<div class="od-audio-row"><span class="od-audio-label">${icon("audio")}<span>Audio</span></span><div class="od-audio-seg" role="group" aria-label="Anime audio">` +
      `<button type="button" class="od-audio-btn${audioPref === "sub" ? " active" : ""}" data-act="anime-audio" data-value="sub" aria-pressed="${audioPref === "sub"}">Sub</button>` +
      `<button type="button" class="od-audio-btn${audioPref === "dub" ? " active" : ""}" data-act="anime-audio" data-value="dub" aria-pressed="${audioPref === "dub"}">Dub</button>` +
      `</div><span class="od-audio-note">${audioPref === "dub" ? "English dub" : "Subtitles"} · saved for all anime</span></div>`
    : "";

  setView(
    `<section class="view detail-view od-view" style="--detail-img:url('${esc(item.backdrop || item.poster || "")}')">` +
      `<div class="od-backdrop" aria-hidden="true"></div>` +
      `<div class="od-sheet">` +
      `<div class="od-hero"><div class="od-hero-bg" aria-hidden="true"></div><div class="od-hero-shade" aria-hidden="true"></div>${detailCloseBtn()}` +
      `<div class="od-hero-body">` +
      (item.logoUrl ? `<h1 class="od-title has-logo" aria-label="${esc(item.title)}"><img class="od-logo" src="${esc(item.logoUrl)}" alt=""></h1>` : `<h1 class="od-title">${esc(item.title)}</h1>`) +
      metaHtml +
      `<div class="od-actions">` +
      `<button type="button" class="od-play" data-act="detail-play">${icon("play")}<span>${esc(playLabel)}</span></button>` +
      `<button type="button" class="od-round" data-act="detail-share" aria-label="Share" title="Share">${icon("share")}</button>` +
      `<button type="button" class="od-round${inList ? " is-on" : ""}" data-act="toggle-list" data-key="${esc(item.key)}" aria-label="${inList ? "Remove from Bookmarks" : "Add to Bookmarks"}" title="${inList ? "Remove from Bookmarks" : "Add to Bookmarks"}">${icon("bookmark")}</button>` +
      (inList && hasCatflix ? `<button type="button" class="od-round" data-act="detail-groups" aria-label="Bookmark groups" title="Bookmark groups">${icon("party")}</button>` : "") +
      `<button type="button" class="od-round${watched ? " is-on" : ""}" data-act="detail-watched" aria-label="${watched ? "Mark as not watched" : "Mark as watched"}" title="${watched ? "Mark as not watched" : "Mark as watched"}">${icon("eye")}</button>` +
      `</div></div></div>` +
      `<div class="od-content">` +
      summaryHtml +
      factsHtml +
      collHtml +
      audioHtml +
      seasonsHtml +
      castHtml +
      recsHtml +
      `<div class="footer-space"></div>` +
      `</div></div></section>`
  );
  const detailLogo = viewsEl.querySelector("img.od-logo");
  if (detailLogo) {
    const urls = Array.isArray(item.logoUrls) && item.logoUrls.length ? item.logoUrls : [detailLogo.src];
    wireLogoFallback(detailLogo, urls, item.title || "", detailLogo.closest(".od-title"));
  }
  if (d.focusPending) {
    d.focusPending = false;
    const first = viewsEl.querySelector('[data-act="detail-play"]') || viewsEl.querySelector('[data-act="detail-back"]');
    if (first) spatial.focus(first, { scroll: false, instant: true });
  }
}

function sourceLine(item) {
  const ids = sourcePlan({ ...item, source: "tmdb" });
  if (!ids.length) return "No sites are turned on in Settings › Connections.";
  return `Sources checked in order: ${ids.map((id) => sourceName(id)).join(" → ")}`;
}

/** Pick a source before search: Find it now (Auto), or search only one site. */
function openSourcePicker({ item, season = 1, episode = 1, seasonName = "", startAt = 0, sources = [] }) {
  const sched = Array.isArray(sources) && sources.length ? sources : sourcePlan(item);
  if (!sched.length) {
    startPlayback({ item, season, episode, startAt, source: "auto" });
    return;
  }
  pendingPlay = { item, season, episode, startAt };
  const labelOf = (id) => sourceName(id) || id;
  const siteList = sched.map(labelOf).join(", ");
  const epLine = item.type === "tv" ? `<div class="source-pick-ep">Season ${season} · Episode ${episode}${seasonName ? ` · ${esc(seasonName)}` : ""}</div>` : "";
  const autoDesc = `Auto · searches ${siteList}`;
  const rows =
    `<button type="button" class="source-pick is-auto" data-act="play-source" data-source="auto">` +
      `<span class="source-pick-ico">${icon("search")}</span>` +
      `<span class="source-pick-text"><b>Find it now</b><em>${esc(autoDesc)}</em></span>` +
      `<span class="source-pick-chev">${icon("next")}</span>` +
    `</button>` +
    sched
      .map((id) => {
        const name = labelOf(id);
        return (
          `<button type="button" class="source-pick" data-act="play-source" data-source="${esc(id)}">` +
            `<span class="source-pick-ico">${icon("layers")}</span>` +
            `<span class="source-pick-text"><b>${esc(name)}</b><em>Search only ${esc(name)}</em></span>` +
            `<span class="source-pick-chev">${icon("next")}</span>` +
          `</button>`
        );
      })
      .join("");
  modal.open(
    `<div class="kicker">Start playback</div><h2 class="modal-title source-pick-title">${esc(item.title)}</h2>` +
      epLine +
      `<p class="modal-status source-pick-lead">Pick one site, or let YahStream find a working stream now.</p>` +
      `<div class="source-pick-list">${rows}</div>` +
      `<div class="modal-actions"><button type="button" class="btn" data-act="play-source-cancel">Cancel</button></div>`,
    {
      kind: "play-source",
      focus: '[data-act="play-source"][data-source="auto"]',
      onClose: () => {
        pendingPlay = null;
      },
    }
  );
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

function openFinding(item, season, episode, seasonName = "", source = "auto") {
  const pick = source && source !== "auto" ? String(source) : "auto";
  const f = { cancelled: false, item, season, episode, seasonName, retry: null, source: pick };
  finding = f;
  const sched = sourcePlan(item, pick);
  const manualName = pick !== "auto" ? sourceName(pick) || pick : "";
  const rows = sched.length
    ? sched.map((id) => `<div class="find-row" data-find="${esc(id)}"><span class="find-dot"></span><span class="find-name">${esc(sourceName(id) || id)}</span><span class="find-state">Searching…</span></div>`).join("")
    : "";
  modal.open(
    `<div class="kicker">Finding sources</div><h2 class="modal-title">${esc(item.title)}${item.type === "tv" ? ` · S${season} E${episode}${seasonName ? ` · ${esc(seasonName)}` : ""}` : ""}</h2>` +
      (rows ? `<div class="find-list" id="find-list">${rows}</div>` : "") +
      `<p class="modal-status" id="find-note">${
        sched.length
          ? manualName
            ? `Searching ${esc(manualName)} only for a working stream.`
            : item.isAnime
              ? `Asking the sites for a working ${store.settings.miruroAudio === "dub" ? "English dub" : "Sub"} stream.`
              : "Asking the sites for a working stream."
          : "No sources are turned on for this title. Turn a site on in Settings › Connections."
      }</p>` +
      `<div class="modal-actions"><button type="button" class="btn" data-act="find-cancel">Cancel</button></div>`,
    { kind: "finding", focus: '[data-act="find-cancel"]' }
  );
  return f;
}

function updateFinding(sec) {
  if (!sec || !state.modal || state.modal.kind !== "finding") return;
  const row = document.querySelector(`#find-list [data-find="${sec.id}"]`);
  const name = sourceName(sec.id) || sec.name;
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
  if (note && (sec.streams || []).length) note.textContent = `${name} answered with streams. Loading the player…`;
}

/** Per-source status rows under a failed site row (for example every Catflix source). */
function findSourceRows(sec) {
  const list = Array.isArray(sec && sec.providers) ? sec.providers.filter((p) => p && p.name) : [];
  if (!list.length) return "";
  return (
    `<div class="find-sub-list">` +
    list
      .map((p) => {
        const ok = !!p.ok;
        const count = Number(p.count) || 0;
        const state = ok ? `${count || 1} stream${(count || 1) === 1 ? "" : "s"}` : p.error || "Not working";
        return `<div class="find-row find-sub ${ok ? "ok" : "err"}"><span class="find-dot"></span><span class="find-name">${esc(p.name)}</span><span class="find-state">${esc(state)}</span></div>`;
      })
      .join("") +
    `</div>`
  );
}

function failFinding(result) {
  const item = finding.item;
  const manualName = finding.source && finding.source !== "auto" ? sourceName(finding.source) || finding.source : "";
  const msg =
    (result && result.error) ||
    (manualName
      ? `${manualName} did not return a working stream for this ${item.type === "tv" ? "episode" : "title"}. Pick another source or use Find it now.`
      : "No working stream was found. The sites may be busy, or the title may not be on the sites that are turned on.");
  finding.retry = () => startPlayback({ item, season: finding.season, episode: finding.episode, startAt: 0, source: finding.source || "auto" });
  const seasonLabel = finding.seasonName ? ` · ${esc(finding.seasonName)}` : "";
  modal.open(
    `<div class="kicker">No stream yet</div><h2 class="modal-title">${esc(item.title)}${item.type === "tv" ? ` · S${finding.season} E${finding.episode}${seasonLabel}` : ""}</h2>` +
      `<p class="modal-status">${esc(msg)}</p>` +
      (result && (result.sections || []).length
        ? `<div class="find-list">${result.sections.map((s) => {
            const siteOk = s.ok !== false && !!(s.streams && s.streams.length);
            const stateText = siteOk ? `${s.streams.length} stream${s.streams.length === 1 ? "" : "s"}` : s.error || "No streams";
            return `<div class="find-site"><div class="find-row ${siteOk ? "ok" : "err"}"><span class="find-dot"></span><span class="find-name">${esc(s.name || s.id)}</span><span class="find-state">${esc(stateText)}</span></div>${findSourceRows(s)}</div>`;
          }).join("")}</div>`
        : "") +
      `<p class="modal-status">${manualName ? `Tips: try again in a moment, or pick another source. ${esc(manualName)} can be busy or may not have this title.` : "Tips: try again in a moment, pick one site, or switch the first site in Settings › Connections."}</p>` +
      (finding.seasonName ? `<p class="modal-status">The sites were also asked for “${esc(finding.seasonName)}” as its own show. Sources often list a named season separately, and may not have it yet.</p>` : "") +
      `<div class="modal-actions"><button type="button" class="btn" data-act="find-cancel">Close</button><button type="button" class="btn" data-act="find-pick">Pick a source</button><button type="button" class="btn primary" data-act="find-retry">${icon("refresh")} Try again</button></div>`,
    { kind: "finding", focus: '[data-act="find-retry"]' }
  );
}

async function startPlayback({ item, season = 1, episode = 1, startAt = 0, source = null }) {
  if (!item) return;
  if (player && player.isOpen) return;
  const isTv = item.type === "tv";
  const sNum = isTv ? Number(season) || 1 : 0;
  const eNum = isTv ? Number(episode) || 1 : 0;
  let detailData = null;
  try {
    detailData = await getDetailCached(item.type, item.id);
  } catch {}
  const isAnime = !!item.isAnime || isAnimeMeta(detailData);
  const allSeasons = detailData ? seasonsOf(detailData) : [];
  const seasonList = allSeasons.map((s) => ({
    number: Number(s.number),
    name: s.name || `Season ${s.number}`,
    displayName: seasonDisplayName(s.name, s.number) || s.name || `Season ${s.number}`,
    episodeCount: Number(s.episodeCount) || 0,
  }));
  const seasonFor = (num) => allSeasons.find((x) => Number(x.number) === Number(num));
  const seasonNameAt = (num, fallback = "") => {
    const s = seasonFor(num);
    return (s && seasonDisplayName(s.name, s.number)) || fallback || "";
  };
  const seasonName = isTv ? seasonNameAt(sNum, item.seasonName) : "";
  const detailMiruro = state.detail && state.detail.item && state.detail.item.key === item.key ? state.detail.miruro : null;
  const playItem = { ...item, isAnime, seasonName, miruro: item.miruro || detailMiruro || null };
  let episodesList = [];
  if (isTv) {
    try {
      episodesList = shapeTmdbEpisodes(await tmdb.season(item.id, sNum));
    } catch {
      episodesList = [];
    }
  }
  // Every episode stays in the picker, including upcoming ones (marked). Next-up
  // and playback skip upcoming episodes. The full list also maps episode titles
  // and air dates on sites that split seasons into parts.
  const airedEpisodes = episodesList.filter((e) => e.aired !== false);
  const reqMeta = episodesList.find((e) => Number(e.number) === eNum);
  const seasonOffset = (s) => (isTv && isAnime && allSeasons.length ? allSeasons.filter((x) => Number(x.number) < Number(s)).reduce((a, x) => a + (Number(x.episodeCount) || 0), 0) : 0);
  const nextSeasonAfter = (s) => (isTv && allSeasons.length ? allSeasons.find((x) => Number(x.number) > Number(s)) || null : null);
  const progressKey = item.key;
  if (isTv && reqMeta && reqMeta.aired === false) {
    openFinding(playItem, sNum, eNum, seasonName);
    failFinding({
      error: `Episode ${eNum} has not aired yet.${reqMeta.air_date ? ` It airs on ${reqMeta.air_date}.` : ""}`,
      sections: [],
    });
    return;
  }
  // Pick one site (search only that site) or Auto to find a stream now.
  let chosenSource = source;
  if (chosenSource == null) {
    const sched = sourcePlan(playItem);
    if (sched.length > 1) {
      openSourcePicker({ item: playItem, season: sNum, episode: eNum, seasonName, startAt, sources: sched });
      return;
    }
    chosenSource = "auto";
  }
  const myFinding = openFinding(playItem, sNum, eNum, seasonName, chosenSource);
  let result;
  try {
    result = await resolveSources({
      item: playItem,
      season: sNum,
      episode: eNum,
      miruroEpisode: eNum + seasonOffset(sNum),
      seasonEpisodes: episodesList,
      source: chosenSource,
      onSection: (sec) => {
        if (finding === myFinding) updateFinding(sec);
      },
    });
  } catch (e) {
    result = { sections: [], error: (e && e.message) || String(e) };
  }
  // A newer Play press, Cancel, Back or another dialog replaced this search.
  if (finding !== myFinding || myFinding.cancelled || !state.modal || state.modal.kind !== "finding") return;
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
    sourcePick: chosenSource,
    progressKey,
    startAt: Number(startAt) || 0,
    episodesList,
    seasonEpisodes: episodesList,
    seasons: seasonList,
    nextSeason: nextSeasonObj ? Number(nextSeasonObj.number) : null,
    episodeTitle: epMeta.title || (result.sections && result.sections[0] && result.sections[0].episodeTitle) || "",
    onSeasonList: async (seasonNum) => {
      try {
        return shapeTmdbEpisodes(await tmdb.season(item.id, Number(seasonNum) || 1));
      } catch {
        return [];
      }
    },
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
      if (!list.some((e) => Number(e.number) === n)) n = list.length ? Number(list[0].number) || 1 : n;
      offset = seasonOffset(targetSeason);
    }
    const picked = list.find((e) => Number(e.number) === n);
    if (picked && picked.aired === false) {
      throw new Error(`Episode ${n} has not aired yet${picked.air_date ? `. It airs on ${picked.air_date}.` : "."}`);
    }
    const seasonItem = { ...playItem, seasonName: isTv ? seasonNameAt(targetSeason, playItem.seasonName) : "" };
    const r = await resolveSources({ item: seasonItem, season: targetSeason, episode: n, miruroEpisode: n + offset, seasonEpisodes: list, source: chosenSource });
    if (!r.best) throw new Error(`No working source for episode ${n}`);
    const m = picked || {};
    const nsObj = nextSeasonAfter(targetSeason);
    return {
      ...ctx,
      season: targetSeason,
      episode: n,
      startAt: 0,
      result: r,
      episodesList: list,
      seasonEpisodes: list,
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
    modalRoot.innerHTML = `<div class="modal${opts.kind === "play-source" ? " modal-source-pick" : ""}" role="dialog" aria-modal="true">${html}</div>`;
    modalRoot.hidden = false;
    modalRoot.classList.remove("hidden");
    modalRoot.classList.toggle("modal-noblur", opts.kind === "play-source");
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
    modalRoot.classList.remove("modal-noblur");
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
    modalRoot.classList.remove("modal-noblur");
    document.body.classList.add("modal-open");
    syncAppLayers();
    spatial.setScope(modalRoot.querySelector(".modal"));
    spatial.focus(modalRoot.querySelector('[data-act="confirm-cancel"]'), { instant: true });
  },
};

// ---------------------------------------------------------------------------
// Startup profile gate ("Who's watching?") + router + app object
// ---------------------------------------------------------------------------

function openProfileGate() {
  state.gateOpen = true;
  state.gateUi = { edit: null };
  state.menuOpen = false;
  document.body.classList.add("gate-open");
  spatial.setScope(null);
  renderChrome();
  viewsEl.innerHTML = renderProfileGate(app);
  requestAnimationFrame(() => {
    const first = viewsEl.querySelector(".gate-profile-card, .gate-add-card");
    if (first) spatial.focus(first, { scroll: false, instant: true });
  });
}

/** Verify saved sign-ins and load the active profile's account data. */
function resumeProfileSession() {
  const active = account.active();
  if (!active || !(active.services.catflix || active.services.meowtv)) {
    sync.reset();
    return;
  }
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

function clearTopBack() {
  if (topBack.timer) clearTimeout(topBack.timer);
  topBack = { armedAt: 0, saved: null, timer: 0 };
}

function topPageY() {
  return Math.max(window.scrollY || 0, mainEl.scrollTop || 0);
}

function focusTopOfTab(tab) {
  if (tab === "home") {
    const el = topbarEl.querySelector(".top-search");
    if (el) spatial.focus(el, { scroll: false, instant: true });
    return;
  }
  const el =
    (state.search.q.trim().length >= 2 && viewsEl.querySelector("#search-input")) ||
    viewsEl.querySelector(".discover-view .disc-opt") ||
    viewsEl.querySelector("#search-input");
  if (el) spatial.focus(el, { scroll: false, instant: true });
}

/** Back on Home or Browse: first go to the top; a second Back within 3 s exits the app. */
function handleTopTabBack() {
  const tab = state.tab;
  const now = Date.now();
  if (topPageY() >= 24) {
    topBack.saved = { tab, scrollTop: mainEl.scrollTop, winY: window.scrollY || 0, focus: focusSignature(document.activeElement) };
    if (topBack.timer) clearTimeout(topBack.timer);
    window.scrollTo(0, 0);
    mainEl.scrollTop = 0;
    focusTopOfTab(tab);
    topBack.armedAt = now;
    topBack.timer = setTimeout(() => {
      topBack.armedAt = 0;
      topBack.saved = null;
    }, 8000);
    toast("Press Back again to exit", 1800);
    return true;
  }
  if (topBack.armedAt && now - topBack.armedAt < 3000) {
    clearTopBack();
    return false; // second Back: close the app
  }
  topBack.saved = null;
  topBack.armedAt = now;
  if (topBack.timer) clearTimeout(topBack.timer);
  topBack.timer = setTimeout(() => {
    topBack.armedAt = 0;
  }, 3000);
  toast("Press Back again to exit", 1800);
  return true;
}

/** Press Down after Back jumped to the top: return to the card and scroll spot the user came from. */
function restoreTopTabSpot() {
  const saved = topBack.saved;
  if (!saved || saved.tab !== state.tab) return false;
  topBack.saved = null;
  topBack.armedAt = 0;
  if (topBack.timer) clearTimeout(topBack.timer);
  if (saved.focus) restoreFocus(saved.focus);
  if (typeof saved.scrollTop === "number") mainEl.scrollTop = saved.scrollTop;
  window.scrollTo(0, Number(saved.winY) || 0);
  return true;
}

/** Runs before the D-pad handler, so a Down press from the top search bar can undo Back. */
function initTopBackRestore() {
  window.addEventListener(
    "keydown",
    (e) => {
      if (e.key !== "ArrowDown" || !topBack.saved) return;
      if (state.gateOpen || state.modal || state.menuOpen || (player && player.isOpen)) return;
      const ae = document.activeElement;
      const fromTop =
        state.tab === "home"
          ? !!(ae && topbarEl.contains(ae))
          : !!(ae && ((ae.classList && ae.classList.contains("disc-opt") && ae === viewsEl.querySelector(".discover-view .disc-opt")) || ae.id === "search-input"));
      if (fromTop && restoreTopTabSpot()) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    },
    true
  );
}

function go(tab, opts = {}) {
  if (tab === "search") tab = "discover"; // Search now lives inside Browse.
  const allowed = ["home", "anime", "live", "discover", "mylist", "account", "settings", "collection"];
  if (!allowed.includes(tab)) tab = "home";
  clearTopBack();
  if (state.tab !== tab) state.continueEdit = false;
  state.tab = tab;
  state.menuOpen = false;
  if (tab !== "detail") state.detail = null;
  if (tab !== "discover") state.search.token++;
  mainEl.scrollTop = 0;
  window.scrollTo(0, 0);
  spatial.setScope(null);
  renderChrome();
  if (tab === "home") renderHome({ focusTopbar: opts.focusTopbar || "" });
  else if (tab === "anime") renderAnime();
  else if (tab === "live") setView(renderLive(app));
  else if (tab === "mylist") renderMyList();
  else if (tab === "account") setView(renderAccount(app));
  else if (tab === "settings") setView(renderSettings(app));
  else if (tab === "discover") renderDiscoverPage();
  else if (tab === "collection") {
    renderCollection();
    loadCollection();
  }
  // Home and Anime render asynchronously and apply the saved scroll/focus after their own render.
  if (tab !== "home" && tab !== "anime") {
    const restored = applyPendingRestore();
    // Never leave a fresh page with no remote focus. Restore wins when a page comes back.
    const ae = document.activeElement;
    const hasFocus = !!(ae && ae !== document.body && viewsEl.contains(ae));
    if (!restored && !hasFocus && tab !== "detail") {
      const sel =
        tab === "settings"
          ? ".settings-view .set-tab.active"
          : tab === "account"
          ? ".account-view .acct-tab.active"
          : tab === "discover"
          ? ".discover-view .disc-panel .disc-opt"
          : tab === "collection"
          ? ".collection-grid .card"
          : "";
      const el = (sel && viewsEl.querySelector(sel)) || null;
      if (el) spatial.focus(el, { scroll: false, instant: true });
      else if (tab === "collection") {
        const close = viewsEl.querySelector(".collection-close");
        if (close) spatial.focus(close, { scroll: false, instant: true });
      } else spatial.focusFirst(viewsEl);
    }
  }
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
  else if (state.tab === "detail") renderDetail();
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
  playerOpen: () => !!(player && player.isOpen),
  renderGate(focus = "") {
    if (!state.gateOpen) return;
    viewsEl.innerHTML = renderProfileGate(app);
    const el = focus ? viewsEl.querySelector(focus) : viewsEl.querySelector(".gate-profile-card, .gate-add-card");
    if (el) spatial.focus(el, { scroll: false, instant: true });
  },
  enterProfile(profileId) {
    if (profileId) account.selectProfile(profileId);
    store.switchScope(account.scopeId());
    sync.reset();
    state.gateOpen = false;
    state.gateUi.edit = null;
    document.body.classList.remove("gate-open");
    go("home", { focusTopbar: ".brand-pill" });
    resumeProfileSession();
  },
  openProfileGate,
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
      state.backTo = state.tab === "settings" && tab === "account" ? "settings" : "home";
      go(tab);
      break;
    }
    case "nav-home":
      go("home");
      break;
    case "home-cat": {
      const cat = el.dataset.cat || "movies";
      if (state.homeCat === cat) break;
      state.homeCat = cat;
      renderHome({ focus: `[data-act="home-cat"][data-cat="${cat}"]` });
      break;
    }
    case "open-collection": {
      const id = Number(el.dataset.id) || 0;
      if (!id) break;
      const cached = collectionCache.get(id);
      state.collection = { id, data: (cached && cached.data) || null, sort: "release", error: "", token: ((state.collection && state.collection.token) || 0) + 1 };
      state.menuOpen = false;
      go("collection");
      break;
    }
    case "close-collection":
      if (state.tab === "collection") go("home");
      break;
    case "collection-retry":
      if (state.collection) {
        state.collection.error = "";
        renderCollection();
        loadCollection();
      }
      break;
    case "collection-sort":
      if (state.collection) {
        state.collection.sort = el.dataset.sort === "rating" ? "rating" : "release";
        renderCollection();
        const btn = viewsEl.querySelector(`[data-act="collection-sort"][data-sort="${state.collection.sort}"]`);
        if (btn) spatial.focus(btn, { instant: true });
      }
      break;
    case "collection-bookmark": {
      const parts = collectionParts();
      let added = 0;
      for (const p of parts) {
        const it = normalizeItem({ ...p, media_type: "movie" }, "movie");
        if (!it || store.myList.some((x) => x.key === it.key)) continue;
        store.toggleMyList(it);
        added++;
      }
      toast(added ? `Added ${added} title${added === 1 ? "" : "s"} to Bookmarks` : "All titles are already in Bookmarks");
      renderCollection();
      break;
    }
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
    case "anime-audio": {
      const want = el.dataset.value === "dub" ? "dub" : "sub";
      store.settings.miruroAudio = want;
      store.saveSettings();
      toast(`Anime audio: ${want === "dub" ? "Dub" : "Sub"} (saved)`);
      if (state.tab === "detail" && state.detail) renderDetail();
      else render({ focus: `[data-act="anime-audio"][data-value="${want}"]` });
      break;
    }
    case "resume": {
      resumeContinue(el.dataset.key);
      break;
    }
    case "continue-edit": {
      if (!store.continueList().length) {
        state.continueEdit = false;
        break;
      }
      state.continueEdit = !state.continueEdit;
      const sel = state.continueEdit
        ? state.tab === "mylist"
          ? '[data-act="remove-progress"]'
          : '.rail-section[data-rail-section="continue"] .wremove'
        : '[data-act="continue-edit"]';
      await render({ focus: sel });
      break;
    }
    case "remove-progress": {
      const key = el.dataset.key;
      if (!key) break;
      store.setProgress(key, { done: true });
      toast("Removed from Continue Watching");
      const left = store.continueList().length;
      if (!left) state.continueEdit = false;
      if (state.tab === "home" || state.tab === "mylist") {
        const sel = state.continueEdit
          ? ".wremove"
          : left
            ? '[data-act="continue-edit"]'
            : state.tab === "mylist"
              ? '[data-act="mylist-tab"][data-tab="continue"]'
              : '[data-act="continue-edit"], [data-act="hero-play"], .card, .brand-pill';
        await render({ focus: sel });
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
    // Search (shown in place of the Browse filters while the query has 2+ characters)
    case "search-filter": {
      state.search.filter = el.dataset.filter || "all";
      $$('[data-act="search-filter"]').forEach((c) => c.classList.toggle("active", c.dataset.filter === state.search.filter));
      renderSearchResults();
      spatial.focus(el, { instant: true });
      break;
    }
    case "search-clear": {
      clearTimeout(searchTimer);
      state.search.q = "";
      state.search.results = [];
      state.search.loading = false;
      state.search.error = "";
      state.search.token++;
      const inp = document.getElementById("search-input");
      if (inp) {
        inp.value = "";
        inp.focus({ preventScroll: true });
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
      collectionCache.clear();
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
    case "detail-share": {
      const d = state.detail;
      if (!d || !d.item) break;
      const text = `${d.item.title}${d.item.year ? ` (${d.item.year})` : ""}`;
      try {
        if (navigator.share) await navigator.share({ title: text, text });
        else if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(text);
          toast("Copied title name");
        } else toast(text);
      } catch (err) {
        if (!err || err.name !== "AbortError") toast(text);
      }
      break;
    }
    case "detail-groups": {
      const d = state.detail;
      if (!d || !d.item) break;
      const cur = (store.myList || []).find((x) => x.key === d.item.key) || d.item;
      state.groupEdit = { key: d.item.key, groups: new Set(bookmarkGroupsOf(cur)) };
      openGroupsModal();
      break;
    }
    case "detail-watched": {
      const d = state.detail;
      if (!d || !d.item) break;
      const item = d.item;
      if (item.type === "tv") {
        const eps = d.episodes || [];
        if (!eps.length) {
          toast("Episodes are still loading");
          break;
        }
        const allSeen = eps.every((e) => store.isWatched(item.key, d.season, e.number));
        for (const e of eps) {
          const hkey = `${item.key}|s${d.season}e${e.number}`;
          if (allSeen) store.removeHistory(hkey);
          else store.recordHistory({ hkey, key: item.key, item: detailHistoryItem(item), season: Number(d.season) || 1, episode: Number(e.number) || 1, episodeTitle: e.title || "", t: 0, d: 0, finished: true });
        }
        toast(allSeen ? "Marked this season as not watched" : "Marked this season as watched");
        renderDetail();
      } else {
        const hkey = `${item.key}|s0e0`;
        const cur = store.getHistory(hkey);
        if (cur && cur.finished) {
          store.removeHistory(hkey);
          toast("Marked as not watched");
        } else {
          store.recordHistory({ hkey, key: item.key, item: detailHistoryItem(item), season: 0, episode: 0, episodeTitle: "", t: 0, d: 0, finished: true });
          store.setProgress(item.key, { done: true });
          toast("Marked as watched");
        }
        renderDetail();
      }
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
      d.epShown = (d.epShown || 60) + 60;
      renderDetail();
      const rows = $$(".detail-view .od-ep");
      const target = rows[Math.max(0, d.epShown - 60)] || viewsEl.querySelector('[data-act="more-episodes"]');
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

/** Catflix bookmark group picker for one bookmarked title (D-pad friendly chips). */
function openGroupsModal(focusSel, focusGroup) {
  const m = state.groupEdit;
  if (!m) return;
  const item = (store.myList || []).find((x) => x.key === m.key) || findItem(m.key);
  if (!item) return;
  const sel = m.groups;
  const all = new Set();
  for (const it of store.myList || []) for (const g of bookmarkGroupsOf(it)) all.add(g);
  for (const g of sel) all.add(g);
  const order = (sync && sync.groupOrder) || [];
  const rank = (name) => {
    const i = order.indexOf(name);
    return i < 0 ? 1e6 : i;
  };
  const names = [...all].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
  modal.open(
    `<div class="kicker">Bookmark groups</div><h2 class="modal-title">${esc(item.title || "Bookmark")}</h2>` +
      `<p class="modal-status">Pick the Catflix groups for this title. Save sends the change to Catflix and back to this app on every sync.</p>` +
      `<div class="grp-list">` +
      (names.length
        ? names
            .map(
              (g) =>
                `<button type="button" class="grp-chip${sel.has(g) ? " active" : ""}" data-act="grp-toggle" data-group="${esc(g)}" aria-pressed="${sel.has(g)}">${icon("check")}<span>${esc(g)}</span></button>`
            )
            .join("")
        : `<p class="modal-status">No groups yet. Type a name below to make the first one.</p>`) +
      `</div>` +
      `<label class="field grp-new-field"><span class="field-label">New group</span><span class="grp-new-row"><input id="grp-new" class="field-input" type="text" maxlength="40" autocomplete="off" placeholder="Group name"><button type="button" class="btn small" data-act="grp-add">Add</button></span></label>` +
      `<div class="modal-actions"><button type="button" class="btn" data-act="grp-cancel">Cancel</button><button type="button" class="btn primary" data-act="grp-save">Save groups</button></div>`,
    { kind: "groups", focus: focusSel || '[data-act="grp-save"]' }
  );
  if (focusGroup) {
    const chip = [...modalRoot.querySelectorAll('[data-act="grp-toggle"]')].find((b) => b.dataset.group === focusGroup);
    if (chip) spatial.focus(chip, { instant: true, scroll: false });
  }
}

async function onModalClick(e) {
  const el = e.target.closest("[data-act]");
  if (!el || el.disabled) return;
  const act = el.dataset.act;
  if (await handleModalAction(act, el, app)) return;
  // Backup modals (download-backup, do-import) use the Settings action handlers.
  if (await handleSettingsAction(act, el, app)) return;
  if (await handleLiveAction(act, el, app)) return;
  if (act === "grp-toggle") {
    const m = state.groupEdit;
    if (!m) return;
    const g = el.dataset.group || "";
    if (!g) return;
    if (m.groups.has(g)) m.groups.delete(g);
    else m.groups.add(g);
    openGroupsModal("", g);
  } else if (act === "grp-add") {
    const m = state.groupEdit;
    if (!m) return;
    const inp = modalRoot.querySelector("#grp-new");
    const name = String((inp && inp.value) || "").trim().replace(/\s+/g, " ").slice(0, 40);
    if (!name) {
      if (inp) inp.focus();
      return;
    }
    m.groups.add(name);
    openGroupsModal("#grp-new");
  } else if (act === "grp-cancel") {
    state.groupEdit = null;
    modal.close();
  } else if (act === "grp-save") {
    const m = state.groupEdit;
    if (!m) return;
    const entry = (store.myList || []).find((x) => x.key === m.key);
    if (entry) {
      const groups = [...m.groups];
      if (groups.length) entry.groups = groups;
      else delete entry.groups;
      store.saveMyList();
      const pushed = syncBookmarkGroups(entry);
      toast(pushed ? "Groups saved and sent to Catflix" : "Groups saved on this device");
    } else toast("Bookmark this title first to add it to a group");
    state.groupEdit = null;
    modal.close();
    if (state.tab === "mylist") refreshMyList();
    else if (state.tab === "detail") {
      renderDetail();
      const gb = viewsEl.querySelector('[data-act="detail-groups"]');
      if (gb) spatial.focus(gb, { scroll: false, instant: true });
    }
  } else if (act === "confirm-cancel") {
    modal.close();
  } else if (act === "confirm-ok") {
    const fn = modal._confirmOk;
    modal._confirmOk = null;
    modal.close();
    if (typeof fn === "function") await fn();
  } else if (act === "play-source") {
    const choice = el.dataset.source || "auto";
    const pick = pendingPlay;
    pendingPlay = null;
    modal.close();
    if (pick) startPlayback({ ...pick, source: choice });
  } else if (act === "play-source-cancel") {
    pendingPlay = null;
    modal.close();
  } else if (act === "find-pick") {
    const item = finding.item;
    const season = finding.season;
    const episode = finding.episode;
    modal.close();
    if (item) startPlayback({ item, season, episode, startAt: 0 });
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
    const act = el.dataset.act;
    if (act === "nav") {
      const tab = el.dataset.tab;
      go(tab, { focusTopbar: tab === "home" ? ".brand-pill" : "" });
      // The top bar search pill opens Browse with the search field ready.
      if (tab === "discover" && el.classList.contains("top-search")) {
        const inp = document.getElementById("search-input");
        if (inp) spatial.focus(inp, { scroll: false, instant: true });
      }
    }
    else if (act === "menu-toggle") setMenuOpen(!state.menuOpen);
    else if (act === "page-back") {
      state.menuOpen = false;
      const target = state.tab === "account" && state.backTo === "settings" ? "settings" : "home";
      state.backTo = "home";
      go(target);
    }
  });
  if (menuRoot) {
    menuRoot.addEventListener("click", (e) => {
      const el = e.target.closest("[data-act]");
      if (!el) return;
      const act = el.dataset.act;
      if (act === "menu-close") {
        setMenuOpen(false);
      } else if (act === "menu-go") {
        const id = el.dataset.menu;
        state.menuOpen = false;
        state.backTo = "home";
        if (id === "mylist-history") {
          state.mylistTab = "history";
          go("mylist");
        } else if (id === "mylist") {
          state.mylistTab = "bookmarks";
          go("mylist");
        } else go(id);
      }
    });
  }
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && state.menuOpen) setMenuOpen(false);
  });
  window.addEventListener("ys-gamepad-start", () => {
    if (state.gateOpen || (player && player.isOpen)) return;
    setMenuOpen(!state.menuOpen);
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

  // Show recent and suggested searches while the search box or its panel has focus.
  let searchBlurTimer = 0;
  viewsEl.addEventListener("focusin", (e) => {
    const t = e.target;
    if (!t || !t.closest) return;
    if (t.id !== "search-input" && !t.closest("#search-panel")) return;
    clearTimeout(searchBlurTimer);
    searchBlurTimer = 0;
    if (!state.search.focused) {
      state.search.focused = true;
      renderSearchResults();
    }
  });
  viewsEl.addEventListener("focusout", (e) => {
    const t = e.target;
    if (!t || !t.closest) return;
    if (t.id !== "search-input" && !t.closest("#search-panel")) return;
    const to = e.relatedTarget;
    if (to && to.closest && (to.id === "search-input" || to.closest("#search-panel"))) return;
    // Wait a moment so a tap on a recent-search chip still fires its click.
    clearTimeout(searchBlurTimer);
    searchBlurTimer = setTimeout(() => {
      searchBlurTimer = 0;
      const ae = document.activeElement;
      if (ae && ae.closest && (ae.id === "search-input" || ae.closest("#search-panel"))) return;
      if (state.search.focused) {
        state.search.focused = false;
        renderSearchResults();
      }
    }, 150);
  });

  viewsEl.addEventListener("input", (e) => {
    const t = e.target;
    if (!t) return;
    if (t.id === "search-input") {
      state.search.q = t.value;
      const clr = document.getElementById("search-clear");
      if (clr) clr.classList.toggle("hidden", !t.value);
      if (t.value.trim().length < 2) {
        // Back under two letters: cancel any search and show Browse again at once.
        clearTimeout(searchTimer);
        state.search.token++;
        state.search.loading = false;
        state.search.error = "";
        state.search.results = [];
        renderSearchResults();
      } else scheduleSearch();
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
      // Use the same back stack as the Android TV remote Back button, so
      // Escape closes an open player sheet or the dock before the player.
      if (typeof window.__onBack === "function") {
        e.preventDefault();
        window.__onBack();
      }
    }
  });

  window.__onBack = () => {
    if (state.gateOpen) {
      // Back closes the New profile editor first; on the gate itself it exits the app.
      if (state.gateUi && state.gateUi.edit) {
        state.gateUi.edit = null;
        app.renderGate(".gate-add-card");
        return true;
      }
      return false;
    }
    if (state.menuOpen) {
      setMenuOpen(false);
      return true;
    }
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
    if (state.tab === "account" && state.backTo === "settings") {
      state.backTo = "home";
      go("settings", { focusTopbar: '[data-act="nav"][data-tab="settings"]' });
      return true;
    }
    if (state.tab !== "home" && state.tab !== "discover") {
      const from = state.tab;
      const focusTopbar = from === "settings" ? '[data-act="nav"][data-tab="settings"]' : ".brand-pill";
      go("home", { focusTopbar });
      return true;
    }
    return handleTopTabBack();
  };

  // Keep the background view in step with store changes (bookmark toggles, sync merges).
  let storeTimer = 0;
  store.on((evt) => {
    if (!evt || evt.type === "scope" || evt.type === "replaced") return;
    if (player && player.isOpen) return;
    clearTimeout(storeTimer);
    storeTimer = setTimeout(() => {
      if (player && player.isOpen) return;
      if (state.tab === "mylist" && !state.continueEdit) refreshMyList();
      else if (state.tab === "home" && !state.modal && !state.continueEdit) {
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

  // YahStream account: keep the Account page in step with sign-in and sync.
  ysAccount.init({
    onStatus() {
      if (state.tab !== "account" || state.gateOpen || state.modal || state.menuOpen) return;
      if (player && player.isOpen) return;
      const ae = document.activeElement;
      if (ae && (ae.tagName === "INPUT" || ae.tagName === "TEXTAREA" || ae.tagName === "SELECT")) return;
      render();
    },
    onApply() {
      if (state.gateOpen || state.modal || (player && player.isOpen)) return;
      const ae = document.activeElement;
      if (ae && (ae.tagName === "INPUT" || ae.tagName === "TEXTAREA" || ae.tagName === "SELECT")) return;
      if (state.tab === "mylist") refreshMyList();
      else if (state.tab === "home" || state.tab === "settings" || state.tab === "discover") render();
    },
  });
}

const PHONE_VIEWPORT = "width=device-width, initial-scale=1, viewport-fit=cover";
// TV keeps the normal device-width viewport; css/tv.css scales every size with
// --u = 100vw / 960, so the 960-unit canvas always fills the whole panel (720p, 1080p, 4K).
const TV_VIEWPORT = "width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no";

function detectTv() {
  try {
    const q = new URLSearchParams(location.search);
    if (q.get("tv") === "1") return true;
    if (q.get("tv") === "0") return false;
  } catch {}
  try {
    const forced = localStorage.getItem("ys.tv");
    if (forced === "1") return true;
    if (forced === "0") return false;
  } catch {}
  try {
    const bridge = window.YahStreamDevice || window.ZStreamDevice;
    if (bridge && typeof bridge.isTelevision === "function" && bridge.isTelevision()) return true;
  } catch {}
  try {
    const ua = navigator.userAgent || "";
    if (/Android ?TV|Google ?TV|GoogleTV|BRAVIA|AFT[A-Z]|SmartTV|Smart-TV|Tizen|Web0S|HbbTV|Large Screen/i.test(ua)) return true;
  } catch {}
  // TV boxes and TV browsers with no leanback flag and no touch: a big, wide, hover-less screen.
  try {
    const mq = (s) => !!(window.matchMedia && window.matchMedia(s).matches);
    const noTouch = (navigator.maxTouchPoints || 0) === 0 && !("ontouchstart" in window);
    const wide = Math.max(window.innerWidth || 0, screen.width || 0) >= 640;
    const ratio = (window.innerWidth || 1) / Math.max(1, window.innerHeight || 1);
    if (noTouch && mq("(hover: none)") && !mq("(pointer: fine)") && wide && ratio >= 1.4) return true;
  } catch {}
  return false;
}

function applyTvViewport(isTv) {
  const meta = document.querySelector('meta[name="viewport"]');
  if (!meta) return;
  const want = isTv ? TV_VIEWPORT : PHONE_VIEWPORT;
  if (meta.getAttribute("content") !== want) meta.setAttribute("content", want);
}

function boot() {
  const isTv = detectTv();
  document.documentElement.classList.toggle("tv", isTv);
  applyTvViewport(isTv);
  applyTheme();
  applySubtitleStyle();
  initTopBackRestore();
  initHomeTopQuiet();
  initDiscoverAutoMore();
  spatial.init();
  account.load();
  store.switchScope(account.scopeId());
  sync.init();
  player = new Player();
  syncAppLayers();
  initUpdates(app);
  bindEvents();
  openProfileGate();

  // Check for updates by itself (native app only). A new build opens a prompt
  // with Later and Install choices, so the user does not have to visit Settings.
  const autoUpdateCheck = () => {
    try {
      if (window.YahStreamUpdater || window.ZStreamUpdater) checkUpdates(app, { auto: true });
    } catch {}
  };
  setTimeout(autoUpdateCheck, 1200);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible") return;
    const last = Number(store.update.lastCheck) || 0;
    if (!last || Date.now() - last > 30 * 60 * 1000) setTimeout(autoUpdateCheck, 1000);
  });

}

// Expose a small debug surface for tests.
window.__ys = {
  state,
  app,
  player: () => player,
  store,
  account,
  sync,
  ysAccount,
  go,
  openDetail,
  startPlayback,
  version: APP_VERSION,
  get isTv() {
    return document.documentElement.classList.contains("tv");
  },
};

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
else boot();
