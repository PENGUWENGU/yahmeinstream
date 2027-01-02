// Pages beyond the main catalog: Account, Settings, Live TV and the Updates UI.
// app.js calls these render functions and sends data-act clicks to the matching
// handle*Action functions.
import {
  store,
  esc,
  icon,
  toast,
  APP_VERSION,
  DEFAULT_SETTINGS,
  THEMES,
  ACCENTS,
  CARD_SIZES,
  CARD_STYLES,
  APP_FONTS,
  SUB_FONTS,
  SUB_COLORS,
  FILL_MODES,
  HOME_SECTION_DEFS,
  UPSCALER_MODES,
  SPATIAL_MODES,
  QUALITY_PREFS,
  SPEED_STEPS,
  SWITCH_WHEN_STEPS,
  SOURCE_FIRST_ANIME,
  SOURCE_FIRST_TV,
  DEFAULT_UPDATE_URL,
  applySubtitleStyle,
  fixCaps,
  optionName,
} from "./core.js";
import { account, PROFILE_ICONS, PROFILE_COLORS, profileIconMarkup } from "./account.js";
import { sync } from "./sync.js";
import { ysAccount } from "./ys_account.js";
import { httpJson } from "./api.js";
import { endpoint } from "./endpoints.js";
import { updaterInfo, fetchUpdateManifest, startUpdateInstall, normalizeUpdateSource, formatBytes, setUpdateProgressHandler } from "./updater.js";
import { customSites, customSiteById, newCustomSiteId, MAX_SITES } from "./custom_sites.js";

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

// The inline custom-theme editor: null = closed, {id:""} = new theme, {id,...} = edit.
let themeEditor = null;

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

export function timeAgo(ts) {
  const t = Number(ts) || 0;
  if (!t) return "";
  const s = Math.max(0, Math.floor((Date.now() - t) / 1000));
  if (s < 45) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  if (s < 7 * 86400) return `${Math.round(s / 86400)} d ago`;
  return new Date(t).toLocaleDateString();
}

export function avatarHtml(profile, size = 44) {
  const p = profile || {};
  const a = /^#[0-9a-f]{6}$/i.test(String(p.colorA || "")) ? p.colorA : "#ff8a2a";
  const b = /^#[0-9a-f]{6}$/i.test(String(p.colorB || "")) ? p.colorB : "#0a54ff";
  const ic = Math.round(size * 0.56);
  return (
    `<span class="avatar" style="width:${size}px;height:${size}px;background:linear-gradient(135deg, ${a}, ${b})">` +
    `<svg viewBox="0 0 24 24" width="${ic}" height="${ic}" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${profileIconMarkup(p.icon)}</svg></span>`
  );
}

function ui(state) {
  if (!state.accountUi) {
    state.accountUi = {
      cfMode: "login",
      mwMode: "login",
      busy: false,
      busySvc: "",
      cfError: "",
      cfMsg: "",
      mwError: "",
      mwMsg: "",
      cfDraft: null,
      mwDraft: null,
      ysMode: "login",
      ysError: "",
      ysMsg: "",
      ysDraft: null,
      edit: null,
      error: "",
      acctTab: "profiles",
      csEdit: null,
      csError: "",
    };
  }
  return state.accountUi;
}

function syncStateText(svcState) {
  if (svcState === "ok") return "Synced";
  if (svcState === "syncing") return "Syncing…";
  if (svcState === "error") return "Error";
  return "Off";
}

function boolValue(key) {
  const s = store.settings;
  const defTrue = ["autoplayNext", "autoQuality", "subSdhOnly", "subAutoSync", "subBgBlur", "useMiruro", "useMeowTV", "useCatflix", "hoverThumbs", "featured", "imageLogos"];
  if (key === "subLang") return s.subLang !== "off";
  if (defTrue.includes(key)) return s[key] !== false;
  return !!s[key];
}

const CYCLE_KEYS = {
  switchWhen: { list: SWITCH_WHEN_STEPS, fmt: (v) => `${v} s before the end`, label: "Next episode prompt" },
  speed: { list: SPEED_STEPS, fmt: (v) => (Number(v) === 1 ? "1× (Normal)" : `${v}×`), label: "Default playback speed" },
  qualityPref: { list: ["auto", "2160", "1080", "720", "480", "360"], fmt: (v) => (v === "auto" ? "Auto" : v === "2160" ? "4K" : `${v}p`), label: "Preferred quality" },
  animeSourceFirst: { list: SOURCE_FIRST_ANIME.map((x) => x.id), fmt: (v) => (SOURCE_FIRST_ANIME.find((x) => x.id === v) || {}).name || v, label: "Anime priority" },
  tvSourceFirst: { list: SOURCE_FIRST_TV.map((x) => x.id), fmt: (v) => (SOURCE_FIRST_TV.find((x) => x.id === v) || {}).name || v, label: "Movies & TV priority" },
  miruroAudio: { list: ["sub", "dub"], fmt: (v) => (v === "dub" ? "English dub first" : "Sub first"), label: "Miruro audio" },
  upscaler: { list: UPSCALER_MODES.map((x) => x.id), fmt: (v) => optionName(UPSCALER_MODES, v), label: "Upscaler" },
  spatial: { list: SPATIAL_MODES.map((x) => x.id), fmt: (v) => optionName(SPATIAL_MODES, v), label: "Spatial audio" },
};

function inputText(id) {
  const el = document.getElementById(id);
  return el && typeof el.value === "string" ? el.value : "";
}

function draftValue(draft, key, fallback = "") {
  return esc(String(draft && draft[key] != null ? draft[key] : fallback));
}

async function runSync(app, { silent = true } = {}) {
  let res = null;
  try {
    res = await sync.syncNow({ silent: true });
  } catch (e) {
    res = { ok: false, errors: [(e && e.message) || String(e)] };
  }
  if (!silent) {
    if (res && res.ok) toast(res.partial ? `Synced with some errors: ${(res.errors || []).join(" · ")}` : "Library synced", 3600);
    else toast(`Sync error: ${(res && res.errors && res.errors[0]) || "Could not sync"}`, 5000);
  }
  return res;
}

// ---------------------------------------------------------------------------
// Account page
// ---------------------------------------------------------------------------

function switchRow(iconName, title, desc, on) {
  return (
    `<div class="set-row">` +
    `<span class="set-ico">${icon(iconName)}</span>` +
    `<span class="set-text"><span class="set-label">${esc(title)}</span>${desc ? `<span class="set-desc">${esc(desc)}</span>` : ""}</span>` +
    `<span class="switch${on ? " on" : ""}" aria-hidden="true"><i></i></span>` +
    `</div>`
  );
}

// Startup "Who's watching?" screen. It shows every profile and an Add profile
// card. The Guest card only appears when no profile exists yet; once there is
// a profile, Guest is not mentioned.
export function renderProfileGate(app) {
  const state = app.state || {};
  const gu = state.gateUi || (state.gateUi = { edit: null });
  const profiles = account.profiles || [];
  const activeId = account.activeId;
  // Old builds seeded a placeholder Guest profile on first run. Hide it while
  // a real profile exists, but keep its data for when it is the only profile.
  const isSeedGuest = (p) =>
    String(p.name || "").trim().toLowerCase() === "guest" &&
    p.icon === "ghost" &&
    String(p.colorA).toLowerCase() === "#7c5cff" &&
    String(p.colorB).toLowerCase() === "#3b82f6" &&
    !(p.services && (p.services.catflix || p.services.meowtv));
  const real = profiles.filter((p) => !isSeedGuest(p));
  const shown = real.length ? real : profiles;
  const hasProfiles = profiles.length > 0;
  const cards = shown
    .map((p) => {
      const sub = p.services.catflix || p.services.meowtv ? "Connected profile" : "Local profile";
      return (
        `<button type="button" class="gate-profile-card${p.id === activeId ? " is-last" : ""}" data-act="gate-pick" data-id="${esc(p.id)}" aria-label="${esc(p.name)}">` +
        `${avatarHtml(p, 92)}<span class="gp-name">${esc(p.name)}</span><span class="gp-sub">${esc(sub)}</span></button>`
      );
    })
    .join("");
  const guestCard = hasProfiles
    ? ""
    : `<button type="button" class="gate-profile-card gate-guest-card" data-act="gate-guest" aria-label="Continue as Guest">` +
      `<span class="avatar gate-avatar" style="background:linear-gradient(135deg,#7c5cff,#3b82f6)">${icon("user")}</span>` +
      `<span class="gp-name">Guest</span><span class="gp-sub">Continue without an account</span></button>`;
  const addCard =
    `<button type="button" class="gate-profile-card gate-add-card" data-act="gate-add" aria-label="Add profile">` +
    `<span class="avatar gate-avatar add-art">${icon("plus")}</span><span class="gp-name">Add profile</span><span class="gp-sub">New viewer on this device</span></button>`;

  let body;
  const ed = gu.edit;
  if (ed) {
    body =
      `<div class="gate-editor" role="dialog" aria-label="New profile">` +
      `<div class="pe-head">New profile</div>` +
      `<label class="field"><span class="field-label">Profile name</span><input id="gate-name" class="field-input" type="text" maxlength="24" value="${esc(ed.name || "")}" autocomplete="off" placeholder="Name"></label>` +
      `<div class="pe-row"><span class="field-label">Color</span><div class="swatches">` +
      PROFILE_COLORS.map((c) => `<button type="button" class="swatch${ed.colorA === c.id ? " active" : ""}" data-act="gate-color" data-color="${esc(c.id)}" style="--sw:${esc(c.id)}" aria-label="${esc(c.name)}"></button>`).join("") +
      `</div></div>` +
      `<div class="pe-row"><span class="field-label">Icon</span><div class="icon-picks">` +
      PROFILE_ICONS.map((ic) => `<button type="button" class="icon-pick${ed.icon === ic.id ? " active" : ""}" data-act="gate-icon" data-icon="${esc(ic.id)}" aria-label="${esc(ic.name)}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${profileIconMarkup(ic.id)}</svg></button>`).join("") +
      `</div></div>` +
      `<div class="row-actions"><button type="button" class="btn" data-act="gate-cancel">Cancel</button><button type="button" class="btn primary" data-act="gate-save">Save &amp; Continue</button></div></div>`;
  } else {
    body = `<div class="gate-grid">${cards}${guestCard}${addCard}</div>`;
  }

  return (
    `<section class="view profile-gate">` +
    `<div class="gate-brand">` +
    `<img class="gate-logo" src="img/skull.svg" alt=""><div><span class="gate-kicker">YahStream</span><h1 class="page-title gate-title">Who’s watching?</h1>` +
    `<p class="page-lead gate-lead">${hasProfiles ? "Pick a profile or add a new one." : "Add a new profile, or continue as Guest."}</p></div></div>` +
    body +
    `<div class="footer-space"></div></section>`
  );
}

const ACCOUNT_TABS = [
  { id: "profiles", name: "Profiles" },
  { id: "sync", name: "Sync" },
  { id: "yahstream", name: "YahStream" },
  { id: "catflix", name: "Catflix" },
  { id: "meowtv", name: "MeowTV" },
  { id: "miruro", name: "Miruro" },
  { id: "custom", name: "Custom sites" },
];

function customSitesPanelHtml(u) {
  const list = customSites();
  const ed = u.csEdit;
  const rows = list
    .map((site) => {
      const on = site.enabled !== false;
      return (
        `<div class="cs-item${on ? "" : " is-off"}">` +
        `<div class="cs-head">` +
        `<span class="cs-logo" aria-hidden="true">${icon("layers")}</span>` +
        `<div class="cs-info"><div class="cs-name">${esc(site.name)}</div><div class="cs-url">${esc(site.url)}</div></div>` +
        `<button type="button" class="switch cs-switch${on ? " on" : ""}" data-act="cs-toggle" data-id="${esc(site.id)}" role="switch" aria-checked="${on}" aria-label="Use ${esc(site.name)} on playback searches"><i></i></button>` +
        `</div>` +
        `<div class="row-actions"><button type="button" class="btn small" data-act="cs-edit" data-id="${esc(site.id)}">${icon("edit")} Edit</button><button type="button" class="btn small danger-ghost" data-act="cs-delete" data-id="${esc(site.id)}">${icon("trash")} Delete</button></div>` +
        `</div>`
      );
    })
    .join("");
  const form = ed
    ? `<div class="cs-form"><div class="cs-form-head">${ed.id ? "Edit site" : "Add a custom site"}</div>` +
      `<div class="form-grid">` +
      `<label class="field"><span class="field-label">Site name</span><input id="cs-name" class="field-input" type="text" maxlength="40" autocomplete="off" placeholder="My site" value="${esc(ed.name || "")}"></label>` +
      `<label class="field"><span class="field-label">Address pattern</span><input id="cs-url" class="field-input" type="url" inputmode="url" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="https://example.com/search?q={title}" value="${esc(ed.url || "")}"></label>` +
      `</div>` +
      `<p class="panel-note">YahStream opens this address and copies the video sources on the page into the source picker. Use <b>{title}</b>, <b>{season}</b>, <b>{episode}</b>, <b>{tmdb}</b>, <b>{type}</b> or <b>{imdb}</b> where the address needs them. A direct .m3u8 or .mp4 link also works.</p>` +
      (u.csError ? `<p class="form-error" role="alert">${esc(u.csError)}</p>` : "") +
      `<div class="row-actions"><button type="button" class="btn" data-act="cs-cancel">Cancel</button><button type="button" class="btn primary" data-act="cs-save">${ed.id ? "Save site" : "Add site"}</button></div>` +
      `</div>`
    : "";
  return (
    `<div class="panel service-panel cs-panel"><div class="svc-head"><span class="svc-logo custom" aria-hidden="true">${icon("layers")}</span><div class="svc-info"><div class="svc-name">Custom sites</div><div class="svc-desc">Add your own site addresses. YahStream copies their video sources into the source picker.</div></div><span class="svc-state ${list.length ? "ok" : "off"}">${list.length}/${MAX_SITES}</span></div>` +
    `<p class="panel-note">A custom site can be a search address with placeholders, or a direct video link. Only use sites you trust. Sites that need a login or DRM cannot be copied.</p>` +
    form +
    (rows ? `<div class="cs-list">${rows}</div>` : ed ? "" : `<p class="panel-note cs-empty">No custom sites yet. Add one to copy its sources into the source picker.</p>`) +
    (!ed ? `<div class="row-actions"><button type="button" class="btn primary" data-act="cs-new"${list.length >= MAX_SITES ? " disabled" : ""}>${icon("plus")} Add custom site</button></div>` : "") +
    `</div>`
  );
}

export function renderAccount(app) {
  const state = app.state;
  const u = ui(state);
  const profiles = account.profiles;
  const active = account.active();
  const st = sync.status || { services: {} };
  const cfOn = account.catflixConnected;
  const mwOn = account.meowtvConnected;

  const profileChips = profiles
    .map((p) => {
      const on = active && p.id === active.id;
      const dots = `${p.services.catflix ? `<i class="svc-dot catflix" title="Catflix"></i>` : ""}${p.services.meowtv ? `<i class="svc-dot meowtv" title="MeowTV"></i>` : ""}`;
      return `<button type="button" class="profile-chip${on ? " active" : ""}" data-act="switch-profile" data-id="${esc(p.id)}">${avatarHtml(p, 44)}<span class="pc-name">${esc(p.name)}</span><span class="pc-dots">${dots || `<i class="svc-dot off"></i>`}</span></button>`;
    })
    .join("");

  let editorHtml = "";
  if (u.edit) {
    const ed = u.edit;
    editorHtml =
      `<div class="profile-editor"><div class="pe-head">${ed.mode === "new" ? "New profile" : "Edit profile"}</div>` +
      `<label class="field"><span class="field-label">Profile name</span><input id="pf-name" class="field-input" type="text" maxlength="24" value="${esc(ed.name || "")}" autocomplete="off"></label>` +
      `<div class="pe-row"><span class="field-label">Color</span><div class="swatches">` +
      PROFILE_COLORS.map((c) => `<button type="button" class="swatch${ed.colorA === c.id ? " active" : ""}" data-act="pf-color" data-color="${esc(c.id)}" style="--sw:${esc(c.id)}" aria-label="${esc(c.name)}"></button>`).join("") +
      `</div></div>` +
      `<div class="pe-row"><span class="field-label">Icon</span><div class="icon-picks">` +
      PROFILE_ICONS.map((ic) => `<button type="button" class="icon-pick${ed.icon === ic.id ? " active" : ""}" data-act="pf-icon" data-icon="${esc(ic.id)}" aria-label="${esc(ic.name)}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${profileIconMarkup(ic.id)}</svg></button>`).join("") +
      `</div></div>` +
      `<div class="row-actions"><button type="button" class="btn" data-act="pf-cancel">Cancel</button>` +
      (ed.mode === "edit" ? `<button type="button" class="btn danger-ghost" data-act="pf-delete">Delete profile</button>` : "") +
      `<button type="button" class="btn primary" data-act="pf-save">Save profile</button></div></div>`;
  } else if (active) {
    editorHtml = `<div class="active-profile"><span class="ap-hello">Watching as <strong>${esc(active.name)}</strong></span><button type="button" class="btn small" data-act="pf-edit">${icon("edit")} Edit profile</button></div>`;
  }

  const statusLine = cfOn || mwOn ? (st.state === "syncing" ? "Syncing your library…" : st.lastSync ? `Last synced ${timeAgo(st.lastSync)}` : "Not synced yet") : "Connect a service to sync your library.";

  const ysOn = ysAccount.signedIn;
  const ysUser = ysAccount.user;
  const ysSt = ysAccount.status || {};
  const ysDraft = u.ysDraft || {};
  const ysSyncText = ysSt.state === "syncing" ? "Syncing…" : ysSt.state === "error" ? "Sync error" : ysSt.lastSync ? `Last synced ${timeAgo(ysSt.lastSync)}` : "Not synced yet";
  const ysForm =
    u.ysMode === "register"
      ? `<label class="field"><span class="field-label">Email</span><input id="ys-email" class="field-input" type="email" autocomplete="email" autocapitalize="none" spellcheck="false" placeholder="you@example.com" value="${draftValue(ysDraft, "email")}"></label>` +
        `<label class="field"><span class="field-label">Username</span><input id="ys-user" class="field-input" type="text" autocomplete="username" autocapitalize="none" spellcheck="false" placeholder="3–20 letters, numbers, . _ -" value="${draftValue(ysDraft, "user")}"></label>` +
        `<label class="field"><span class="field-label">Password</span><input id="ys-pass" class="field-input" type="password" autocomplete="new-password" placeholder="At least 6 characters" value="${draftValue(ysDraft, "pass")}"></label>` +
        `<label class="field"><span class="field-label">Confirm password</span><input id="ys-pass2" class="field-input" type="password" autocomplete="new-password" value="${draftValue(ysDraft, "pass2")}"></label>`
      : `<label class="field"><span class="field-label">Email or username</span><input id="ys-login" class="field-input" type="text" autocomplete="username" autocapitalize="none" spellcheck="false" placeholder="you@example.com or username" value="${draftValue(ysDraft, "login")}"></label>` +
        `<label class="field"><span class="field-label">Password</span><input id="ys-pass" class="field-input" type="password" autocomplete="current-password" value="${draftValue(ysDraft, "pass")}"></label>`;
  const ysPanel =
    `<div class="panel service-panel"><div class="svc-head"><span class="svc-logo ys" aria-hidden="true">Y</span><div class="svc-info"><div class="svc-name">YahStream Account</div><div class="svc-desc">App-only account · bookmarks, Continue Watching, watch history, themes and settings</div></div><span class="svc-state ${ysOn && ysSt.state !== "error" ? "ok" : "off"}">${esc(ysOn ? (ysSt.state === "error" ? "Sync error" : ysSt.state === "syncing" ? "Syncing…" : "Signed in") : "Not signed in")}</span></div>` +
    (ysOn
      ? `<div class="svc-account"><div><div class="svc-user">${esc((ysUser && (ysUser.username || ysUser.email)) || "Signed in")}</div><div class="svc-sub">${esc((ysUser && ysUser.email) || "")}${active ? ` · Profile: ${esc(active.name)}` : " · Profile: Guest"}</div></div><button type="button" class="btn" data-act="ys-signout"${u.busy ? " disabled" : ""}>Sign out</button></div>` +
        `<p class="panel-note">Everything in this profile (bookmarks, Continue Watching, watch history) and your themes and settings are saved to your account. ${esc(ysSyncText)}.</p>` +
        (u.ysError || ysSt.error ? `<p class="form-error" role="alert">${esc(u.ysError || ysSt.error)}</p>` : "") +
        `<div class="row-actions"><button type="button" class="btn primary" data-act="ys-sync"${u.busy || ysSt.state === "syncing" ? " disabled" : ""}>${icon("refresh")} ${ysSt.state === "syncing" ? "Syncing…" : "Sync now"}</button></div>`
      : `<div class="seg-row" role="tablist">` +
        `<button type="button" class="seg-btn${u.ysMode === "login" ? " active" : ""}" data-act="ys-mode" data-mode="login" role="tab" aria-selected="${u.ysMode === "login"}">Sign in</button>` +
        `<button type="button" class="seg-btn${u.ysMode === "register" ? " active" : ""}" data-act="ys-mode" data-mode="register" role="tab" aria-selected="${u.ysMode === "register"}">Create account</button>` +
        `</div>` +
        `<div class="form-grid">${ysForm}</div>` +
        (u.ysError || ysSt.error ? `<p class="form-error" role="alert">${esc(u.ysError || ysSt.error)}</p>` : "") +
        (u.ysMsg ? `<p class="form-ok">${esc(u.ysMsg)}</p>` : "") +
        `<div class="row-actions"><button type="button" class="btn primary" data-act="ys-submit"${u.busy ? " disabled" : ""}>${u.busy && u.busySvc === "yahstream" ? "Please wait…" : u.ysMode === "register" ? "Create YahStream account" : "Sign in to YahStream"}</button></div>` +
        `<p class="panel-note">This account is only for YahStream. It saves bookmarks, Continue Watching, watch history, themes and settings for each profile you sign in on. It is separate from Catflix and MeowTV.</p>`) +
    `</div>`;

  const cfDraft = u.cfDraft || {};
  const mwDraft = u.mwDraft || {};
  const cfForm =
    u.cfMode === "register"
      ? `<label class="field"><span class="field-label">Username</span><input id="cf-user" class="field-input" type="text" autocomplete="username" autocapitalize="none" spellcheck="false" placeholder="3–32 letters, numbers, . _ -" value="${draftValue(cfDraft, "user")}"></label>` +
        `<label class="field"><span class="field-label">Password</span><input id="cf-pass" class="field-input" type="password" autocomplete="new-password" placeholder="At least 8 characters" value="${draftValue(cfDraft, "pass")}"></label>` +
        `<label class="field"><span class="field-label">Confirm password</span><input id="cf-pass2" class="field-input" type="password" autocomplete="new-password" value="${draftValue(cfDraft, "pass2")}"></label>`
      : `<label class="field"><span class="field-label">Username</span><input id="cf-user" class="field-input" type="text" autocomplete="username" autocapitalize="none" spellcheck="false" placeholder="Your Catflix username" value="${draftValue(cfDraft, "user")}"></label>` +
        `<label class="field"><span class="field-label">Password</span><input id="cf-pass" class="field-input" type="password" autocomplete="current-password" placeholder="Your Catflix password" value="${draftValue(cfDraft, "pass")}"></label>`;

  const mwForm =
    u.mwMode === "signup"
      ? `<label class="field"><span class="field-label">Email</span><input id="mw-email" class="field-input" type="email" autocomplete="email" autocapitalize="none" spellcheck="false" value="${draftValue(mwDraft, "email")}"></label>` +
        `<label class="field"><span class="field-label">Username</span><input id="mw-user" class="field-input" type="text" autocomplete="username" autocapitalize="none" spellcheck="false" value="${draftValue(mwDraft, "user")}"></label>` +
        `<label class="field"><span class="field-label">Display name</span><input id="mw-name" class="field-input" type="text" autocomplete="name" value="${draftValue(mwDraft, "name")}"></label>` +
        `<label class="field"><span class="field-label">Password</span><input id="mw-pass" class="field-input" type="password" autocomplete="new-password" value="${draftValue(mwDraft, "pass")}"></label>`
      : `<label class="field"><span class="field-label">Email or username</span><input id="mw-id" class="field-input" type="text" autocomplete="username" autocapitalize="none" spellcheck="false" placeholder="You@example.com or username" value="${draftValue(mwDraft, "id")}"></label>` +
        `<label class="field"><span class="field-label">Password</span><input id="mw-pass" class="field-input" type="password" autocomplete="current-password" value="${draftValue(mwDraft, "pass")}"></label>`;

  const profilesPanel =
    `<div class="panel"><div class="panel-title">${icon("user")}<span>Who’s watching</span></div>` +
    `<div class="profile-row">${profileChips}<button type="button" class="profile-chip add" data-act="profile-add"><span class="avatar add-art">${icon("plus")}</span><span class="pc-name">Add profile</span></button></div>` +
    editorHtml +
    `</div>` +
    `<div class="panel"><div class="panel-title">${icon("logout")}<span>Session</span></div>` +
    `<p class="panel-note">Sign out of every connected service on all profiles of this device. Your local bookmarks and history stay in each profile.</p>` +
    `<div class="row-actions"><button type="button" class="btn danger-ghost" data-act="signout-all"${u.busy || !account.hasAny ? " disabled" : ""}>Sign out of all services</button></div></div>`;

  const syncPanel =
    `<div class="panel"><div class="panel-title">${icon("refresh")}<span>Sync</span><span class="panel-side">${esc(statusLine)}</span></div>` +
    `<div class="sync-services">` +
    `<div class="sync-svc"><span class="svc-dot catflix"></span><span>Catflix</span><span class="sync-pill ${esc(st.services && st.services.catflix ? st.services.catflix : "off")}">${esc(cfOn ? syncStateText(st.services && st.services.catflix) : "Not connected")}</span></div>` +
    `<div class="sync-svc"><span class="svc-dot meowtv"></span><span>MeowTV</span><span class="sync-pill ${esc(st.services && st.services.meowtv ? st.services.meowtv : "off")}">${esc(mwOn ? syncStateText(st.services && st.services.meowtv) : "Not connected")}</span></div>` +
    `</div>` +
    (st.error ? `<p class="form-error">${esc(st.error)}</p>` : "") +
    `<p class="panel-note">Bookmarks, Continue Watching and history are pulled from your connected accounts and pushed back when you add, play or finish something. Changes made on the websites show up here after a sync.</p>` +
    `<div class="row-actions"><button type="button" class="btn primary" data-act="sync-now"${u.busy || st.state === "syncing" ? " disabled" : ""}>${icon("refresh")} ${st.state === "syncing" ? "Syncing…" : "Sync now"}</button></div>` +
    `</div>`;

  const catflixPanel =
    `<div class="panel service-panel"><div class="svc-head"><span class="svc-logo catflix" aria-hidden="true">C</span><div class="svc-info"><div class="svc-name">Catflix</div><div class="svc-desc">catflix.mov · bookmarks, Continue Watching, watch history</div></div><span class="svc-state ${cfOn ? "ok" : "off"}">${cfOn ? "Connected" : "Not connected"}</span></div>` +
    (cfOn
      ? `<div class="svc-account"><div><div class="svc-user">${esc((account.catflix.user && (account.catflix.user.nickname || account.catflix.user.username)) || active.name)}</div><div class="svc-sub">Sign in active${account.device ? ` · ${esc(account.device)}` : ""}</div></div><button type="button" class="btn" data-act="cf-signout"${u.busy ? " disabled" : ""}>Sign out</button></div>`
      : `<div class="seg-row" role="tablist">` +
        `<button type="button" class="seg-btn${u.cfMode === "login" ? " active" : ""}" data-act="cf-mode" data-mode="login" role="tab" aria-selected="${u.cfMode === "login"}">Sign in</button>` +
        `<button type="button" class="seg-btn${u.cfMode === "register" ? " active" : ""}" data-act="cf-mode" data-mode="register" role="tab" aria-selected="${u.cfMode === "register"}">Create account</button>` +
        `</div>` +
        `<div class="form-grid">${cfForm}<label class="field"><span class="field-label">Device name</span><input id="cf-device" class="field-input" type="text" maxlength="32" value="${draftValue(cfDraft, "device", account.deviceName())}"></label></div>` +
        (u.cfError ? `<p class="form-error" role="alert">${esc(u.cfError)}</p>` : "") +
        (u.cfMsg ? `<p class="form-ok">${esc(u.cfMsg)}</p>` : "") +
        `<div class="row-actions"><button type="button" class="btn primary" data-act="cf-submit"${u.busy ? " disabled" : ""}>${u.busy && u.busySvc === "catflix" ? "Please wait…" : u.cfMode === "register" ? "Create Catflix account" : "Sign in to Catflix"}</button></div>` +
        `<p class="panel-note">Use the same username and password as catflix.mov.</p>`) +
    `</div>`;

  const meowtvPanel =
    `<div class="panel service-panel"><div class="svc-head"><span class="svc-logo meowtv" aria-hidden="true">M</span><div class="svc-info"><div class="svc-name">MeowTV</div><div class="svc-desc">meowtv.ru · watchlist, Continue Watching, watch progress</div></div><span class="svc-state ${mwOn ? "ok" : "off"}">${mwOn ? "Connected" : "Not connected"}</span></div>` +
    (mwOn
      ? `<div class="svc-account"><div><div class="svc-user">${esc((account.meowtv.user && (account.meowtv.user.displayName || account.meowtv.user.username || account.meowtv.user.email)) || active.name)}</div><div class="svc-sub">${esc((account.meowtv.user && account.meowtv.user.email) || "Signed in")}</div></div><button type="button" class="btn" data-act="mw-signout"${u.busy ? " disabled" : ""}>Sign out</button></div>`
      : `<div class="seg-row" role="tablist">` +
        `<button type="button" class="seg-btn${u.mwMode === "login" ? " active" : ""}" data-act="mw-mode" data-mode="login" role="tab" aria-selected="${u.mwMode === "login"}">Sign in</button>` +
        `<button type="button" class="seg-btn${u.mwMode === "signup" ? " active" : ""}" data-act="mw-mode" data-mode="signup" role="tab" aria-selected="${u.mwMode === "signup"}">Create account</button>` +
        `</div>` +
        `<div class="form-grid">${mwForm}</div>` +
        (u.mwError ? `<p class="form-error" role="alert">${esc(u.mwError)}</p>` : "") +
        (u.mwMsg ? `<p class="form-ok">${esc(u.mwMsg)}</p>` : "") +
        `<div class="row-actions"><button type="button" class="btn primary" data-act="mw-submit"${u.busy ? " disabled" : ""}>${u.busy && u.busySvc === "meowtv" ? "Please wait…" : u.mwMode === "signup" ? "Create MeowTV account" : "Sign in to MeowTV"}</button></div>` +
        `<p class="panel-note">Use the same account as meowtv.ru. The sign-in is protected by a small proof-of-work check.</p>`) +
    `</div>`;

  const miruroPanel =
    `<div class="panel service-panel"><div class="svc-head"><span class="svc-logo miruro" aria-hidden="true">M</span><div class="svc-info"><div class="svc-name">Miruro</div><div class="svc-desc">miruro.cx · anime streams, subtitles, skip times</div></div><span class="svc-state off">Streaming only</span></div>` +
    `<p class="panel-note">Miruro account sign-in is protected by Cloudflare and cannot be linked from the app. Miruro anime still plays, and Miruro picks are saved in this profile’s bookmarks, Continue Watching and history.</p></div>`;

  const acctTab = ACCOUNT_TABS.some((t) => t.id === u.acctTab) ? u.acctTab : "profiles";
  const panel =
    acctTab === "sync" ? syncPanel :
    acctTab === "yahstream" ? ysPanel :
    acctTab === "catflix" ? catflixPanel :
    acctTab === "meowtv" ? meowtvPanel :
    acctTab === "miruro" ? miruroPanel :
    acctTab === "custom" ? customSitesPanelHtml(u) :
    profilesPanel;

  return (
    `<section class="view page account-view">` +
    `<div class="page-head"><h1 class="page-title">Account</h1><p class="page-lead">Profiles, connected services and sync for your bookmarks, Continue Watching and watch history.</p></div>` +
    `<div class="acct-tabs" role="tablist" aria-label="Account sections">` +
    ACCOUNT_TABS.map((t) => `<button type="button" class="acct-tab${acctTab === t.id ? " active" : ""}" data-act="acct-tab" data-tab="${t.id}" role="tab" aria-selected="${acctTab === t.id}">${esc(t.name)}</button>`).join("") +
    `</div>` +
    panel +
    `<div class="footer-space"></div></section>`
  );
}

export async function handleAccountAction(act, el, app) {
  const u = ui(app.state);
  const active = account.active();
  switch (act) {
    case "acct-tab": {
      const t = el.dataset.tab || "profiles";
      if (!ACCOUNT_TABS.some((x) => x.id === t)) return true;
      u.acctTab = t;
      u.csEdit = null;
      u.csError = "";
      app.render({ focus: `[data-act="acct-tab"][data-tab="${t}"]` });
      return true;
    }
    case "cs-new": {
      const list = customSites();
      if (list.length >= MAX_SITES) {
        toast(`You can keep up to ${MAX_SITES} custom sites`);
        return true;
      }
      u.csEdit = { id: "", name: "", url: "" };
      u.csError = "";
      app.render({ focus: "#cs-name" });
      return true;
    }
    case "cs-edit": {
      const site = customSiteById(el.dataset.id);
      if (!site) return true;
      u.csEdit = { id: site.id, name: site.name, url: site.url };
      u.csError = "";
      app.render({ focus: "#cs-name" });
      return true;
    }
    case "cs-cancel": {
      u.csEdit = null;
      u.csError = "";
      app.render({ focus: '[data-act="cs-new"], [data-act="cs-edit"]' });
      return true;
    }
    case "cs-save": {
      if (!u.csEdit) return true;
      const nameEl = $("#cs-name");
      const urlEl = $("#cs-url");
      const rawName = nameEl && typeof nameEl.value === "string" ? nameEl.value : u.csEdit.name || "";
      const rawUrl = urlEl && typeof urlEl.value === "string" ? urlEl.value : u.csEdit.url || "";
      const name = String(rawName).trim().replace(/\s+/g, " ").slice(0, 40);
      const url = String(rawUrl).trim().slice(0, 600);
      const fail = (msg, focus) => {
        u.csEdit = { id: u.csEdit.id || "", name: String(rawName), url: String(rawUrl) };
        u.csError = msg;
        app.render({ focus });
        return true;
      };
      if (!name) return fail("Type a site name.", "#cs-name");
      if (!/^https?:\/\/[^\s]+$/i.test(url)) return fail("Type a full site address that starts with http:// or https://.", "#cs-url");
      const list = customSites().map((x) => ({ ...x }));
      if (!u.csEdit.id && list.length >= MAX_SITES) {
        toast(`You can keep up to ${MAX_SITES} custom sites`);
        return true;
      }
      const old = u.csEdit.id ? list.find((x) => x.id === u.csEdit.id) : null;
      const entry = { id: old ? old.id : newCustomSiteId(), name, url, enabled: old ? old.enabled !== false : true };
      if (old) list[list.indexOf(old)] = entry;
      else list.push(entry);
      store.settings.customSites = list;
      store.saveSettings();
      u.csEdit = null;
      u.csError = "";
      toast(old ? "Custom site saved" : "Custom site added");
      app.render({ focus: `[data-act="cs-edit"][data-id="${entry.id}"]` });
      return true;
    }
    case "cs-toggle": {
      const id = el.dataset.id || "";
      const list = customSites().map((x) => ({ ...x }));
      const site = list.find((x) => x.id === id);
      if (!site) return true;
      site.enabled = site.enabled === false;
      store.settings.customSites = list;
      store.saveSettings();
      toast(site.enabled ? `${site.name} is on` : `${site.name} is off`);
      app.render({ focus: `[data-act="cs-toggle"][data-id="${id}"]` });
      return true;
    }
    case "cs-delete": {
      const site = customSiteById(el.dataset.id);
      if (!site) return true;
      app.modal.confirm({
        title: `Delete ${site.name}?`,
        body: "Its sources will no longer show in the source picker.",
        okLabel: "Delete site",
        danger: true,
        onOk: () => {
          store.settings.customSites = customSites().filter((x) => x.id !== site.id);
          store.saveSettings();
          if (u.csEdit && u.csEdit.id === site.id) u.csEdit = null;
          u.csError = "";
          toast("Custom site deleted");
          app.render({ focus: '[data-act="cs-new"], [data-act="cs-edit"]' });
        },
      });
      return true;
    }
    // ---- Startup profile gate -------------------------------------------------
    case "gate-pick": {
      if (el.dataset.id) app.enterProfile(el.dataset.id);
      return true;
    }
    case "gate-guest": {
      let p = account.profiles.find((x) => String(x.name || "").trim().toLowerCase() === "guest");
      if (!p) p = account.addProfile({ name: "Guest", colorA: "#7c5cff", colorB: "#3b82f6", icon: "ghost" });
      app.enterProfile(p.id);
      return true;
    }
    case "gate-add": {
      const n = account.profiles.length;
      app.state.gateUi = {
        edit: {
          name: "",
          colorA: PROFILE_COLORS[n % PROFILE_COLORS.length].id,
          colorB: PROFILE_COLORS[(n + 2) % PROFILE_COLORS.length].id,
          icon: PROFILE_ICONS[n % PROFILE_ICONS.length].id,
        },
      };
      app.renderGate("#gate-name");
      return true;
    }
    case "gate-color": {
      const ed = app.state.gateUi && app.state.gateUi.edit;
      if (!ed) return true;
      const nameEl = $("#gate-name");
      if (nameEl) ed.name = nameEl.value;
      ed.colorA = el.dataset.color || ed.colorA;
      const idx = PROFILE_COLORS.findIndex((c) => c.id === ed.colorA);
      ed.colorB = PROFILE_COLORS[(idx + 2) % PROFILE_COLORS.length].id;
      app.renderGate(`[data-act="gate-color"][data-color="${ed.colorA}"]`);
      return true;
    }
    case "gate-icon": {
      const ed = app.state.gateUi && app.state.gateUi.edit;
      if (!ed) return true;
      const nameEl = $("#gate-name");
      if (nameEl) ed.name = nameEl.value;
      ed.icon = el.dataset.icon || ed.icon;
      app.renderGate(`[data-act="gate-icon"][data-icon="${ed.icon}"]`);
      return true;
    }
    case "gate-cancel": {
      app.state.gateUi = { edit: null };
      app.renderGate();
      return true;
    }
    case "gate-save": {
      const ed = app.state.gateUi && app.state.gateUi.edit;
      if (!ed) return true;
      const nameEl = $("#gate-name");
      const name = String((nameEl && nameEl.value) || ed.name || "").trim().slice(0, 24);
      if (!name) {
        toast("Type a profile name");
        app.renderGate("#gate-name");
        return true;
      }
      const p = account.addProfile({ name, colorA: ed.colorA, colorB: ed.colorB, icon: ed.icon });
      app.state.gateUi = { edit: null };
      app.enterProfile(p.id);
      return true;
    }
    case "switch-profile": {
      if (u.busy || !el.dataset.id || el.dataset.id === account.activeId) return true;
      account.selectProfile(el.dataset.id);
      store.switchScope(account.scopeId());
      sync.reset();
      u.cfError = u.mwError = u.cfMsg = u.mwMsg = "";
      u.cfDraft = null;
      u.mwDraft = null;
      u.ysError = u.ysMsg = "";
      u.ysDraft = null;
      u.edit = null;
      app.go("home");
      const p = account.active();
      if (p && (p.services.catflix || p.services.meowtv)) runSync(app);
      return true;
    }
    case "profile-add": {
      if (u.busy) return true;
      const n = account.profiles.length;
      const p = account.addProfile({ name: `Viewer ${n + 1}` });
      store.switchScope(account.scopeId());
      sync.reset();
      u.edit = { mode: "new", id: p.id, name: p.name, colorA: p.colorA, colorB: p.colorB, icon: p.icon };
      app.render({ focus: "#pf-name" });
      return true;
    }
    case "pf-edit": {
      if (!active) return true;
      u.edit = { mode: "edit", id: active.id, name: active.name, colorA: active.colorA, colorB: active.colorB, icon: active.icon };
      app.render({ focus: "#pf-name" });
      return true;
    }
    case "pf-cancel": {
      if (u.edit && u.edit.mode === "new") {
        // Remove the empty profile again if the user cancels right away.
        account.removeProfile(u.edit.id);
        store.switchScope(account.scopeId());
        sync.reset();
      }
      u.edit = null;
      app.render();
      return true;
    }
    case "pf-color": {
      if (!u.edit) return true;
      const nameEl = $("#pf-name");
      if (nameEl) u.edit.name = nameEl.value;
      u.edit.colorA = el.dataset.color || u.edit.colorA;
      const idx = PROFILE_COLORS.findIndex((c) => c.id === u.edit.colorA);
      u.edit.colorB = PROFILE_COLORS[(idx + 2) % PROFILE_COLORS.length].id;
      u.edit.keepFocus = "pf-color:" + u.edit.colorA;
      app.render({ focus: `[data-act="pf-color"][data-color="${u.edit.colorA}"]` });
      return true;
    }
    case "pf-icon": {
      if (!u.edit) return true;
      const nameEl = $("#pf-name");
      if (nameEl) u.edit.name = nameEl.value;
      u.edit.icon = el.dataset.icon || u.edit.icon;
      app.render({ focus: `[data-act="pf-icon"][data-icon="${u.edit.icon}"]` });
      return true;
    }
    case "pf-save": {
      if (!u.edit) return true;
      const nameEl = $("#pf-name");
      const name = String((nameEl && nameEl.value) || u.edit.name || "").trim();
      if (!name) {
        toast("Type a profile name");
        if (nameEl) nameEl.focus();
        return true;
      }
      account.updateProfile(u.edit.id, { name, colorA: u.edit.colorA, colorB: u.edit.colorB, icon: u.edit.icon });
      u.edit = null;
      toast("Profile saved");
      app.render();
      return true;
    }
    case "pf-delete": {
      if (!u.edit) return true;
      const id = u.edit.id;
      const name = u.edit.name || "this profile";
      app.modal.confirm({
        title: `Delete ${name}?`,
        body: "Its local bookmarks, Continue Watching and history on this device are removed. Your online accounts are not deleted.",
        okLabel: "Delete profile",
        danger: true,
        onOk: () => {
          account.removeProfile(id);
          try {
            ysAccount.forgetProfile(id);
          } catch {}
          store.switchScope(account.scopeId());
          sync.reset();
          u.edit = null;
          toast("Profile deleted");
          app.render();
        },
      });
      return true;
    }
    case "ys-mode": {
      u.ysMode = el.dataset.mode === "register" ? "register" : "login";
      u.ysError = "";
      u.ysMsg = "";
      u.ysDraft = null;
      app.render({ focus: `[data-act="ys-mode"][data-mode="${u.ysMode}"]` });
      return true;
    }
    case "ys-submit": {
      if (u.busy) return true;
      const register = u.ysMode === "register";
      const email = String(($("#ys-email") || {}).value || "").trim();
      const username = String(($("#ys-user") || {}).value || "").trim();
      const loginName = String(($("#ys-login") || {}).value || "").trim();
      const password = String(($("#ys-pass") || {}).value || "");
      const confirmPw = String(($("#ys-pass2") || {}).value || "");
      // Keep the typed values across validation errors and the busy re-render.
      u.ysDraft = { email, user: username, login: loginName, pass: password, pass2: confirmPw };
      u.ysError = "";
      u.ysMsg = "";
      const fail = (msg, focus) => {
        u.ysError = msg;
        app.render({ focus });
        return true;
      };
      if (register) {
        if (!email) return fail("Type your email address.", "#ys-email");
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return fail("Type a valid email address.", "#ys-email");
        if (!username) return fail("Type a username.", "#ys-user");
        if (!/^[A-Za-z0-9._-]{3,20}$/.test(username)) return fail("Use 3 to 20 letters, numbers, dots, dashes or underscores for the username.", "#ys-user");
        if (password.length < 6) return fail("Password must be at least 6 characters.", "#ys-pass");
        if (password !== confirmPw) return fail("The passwords do not match.", "#ys-pass2");
      } else {
        if (!loginName) return fail("Type your email or username.", "#ys-login");
        if (!password) return fail("Type your password.", "#ys-pass");
      }
      u.busy = true;
      u.busySvc = "yahstream";
      app.render();
      try {
        if (register) await ysAccount.signup({ email, username, password });
        else await ysAccount.login({ login: loginName, password });
        u.ysDraft = null;
        u.busy = false;
        u.busySvc = "";
        u.ysMsg = "Signed in. Syncing your bookmarks, history, themes and settings…";
        app.render();
        const res = await ysAccount.syncNow();
        u.ysMsg = "";
        if (res && res.ok) toast(register ? "Account made. Your bookmarks, history, themes and settings are saved." : "Signed in. Your bookmarks, history, themes and settings are synced.", 3600);
        else toast(`Signed in, but sync failed: ${(res && res.error) || "press Sync now to try again."}`, 5500);
        app.render();
      } catch (e) {
        u.busy = false;
        u.busySvc = "";
        u.ysError = (e && e.message) || "Sign in failed.";
        app.render({ focus: register ? "#ys-email" : "#ys-login" });
      }
      return true;
    }
    case "ys-signout": {
      if (u.busy) return true;
      u.busy = true;
      u.busySvc = "yahstream";
      app.render();
      try {
        await ysAccount.logout();
      } catch {}
      u.busy = false;
      u.busySvc = "";
      u.ysError = "";
      u.ysMsg = "";
      u.ysDraft = null;
      toast("YahStream account signed out");
      app.render();
      return true;
    }
    case "ys-sync": {
      if (u.busy) return true;
      u.busy = true;
      u.busySvc = "yahstream";
      u.ysError = "";
      app.render();
      const res = await ysAccount.syncNow();
      u.busy = false;
      u.busySvc = "";
      if (res && res.ok) toast("Account synced", 2600);
      else toast(`Sync failed: ${(res && res.error) || "Try again."}`, 5000);
      app.render();
      return true;
    }
    case "cf-mode": {
      u.cfMode = el.dataset.mode === "register" ? "register" : "login";
      u.cfError = "";
      u.cfMsg = "";
      u.cfDraft = null;
      app.render({ focus: `[data-act="cf-mode"][data-mode="${u.cfMode}"]` });
      return true;
    }
    case "mw-mode": {
      u.mwMode = el.dataset.mode === "signup" ? "signup" : "login";
      u.mwError = "";
      u.mwMsg = "";
      u.mwDraft = null;
      app.render({ focus: `[data-act="mw-mode"][data-mode="${u.mwMode}"]` });
      return true;
    }
    case "cf-submit": {
      if (u.busy) return true;
      const register = u.cfMode === "register";
      const username = String(($("#cf-user") || {}).value || "").trim();
      const password = String(($("#cf-pass") || {}).value || "");
      const confirmPw = String(($("#cf-pass2") || {}).value || "");
      const device = String(($("#cf-device") || {}).value || "").trim() || account.deviceName();
      // Keep the typed values across validation errors and the busy re-render.
      u.cfDraft = { user: username, pass: password, pass2: confirmPw, device };
      u.cfError = "";
      u.cfMsg = "";
      if (!username) {
        u.cfError = "Type your Catflix username.";
        app.render({ focus: "#cf-user" });
        return true;
      }
      if (!password) {
        u.cfError = "Type your Catflix password.";
        app.render({ focus: "#cf-pass" });
        return true;
      }
      if (register && password.length < 8) {
        u.cfError = "Password must be at least 8 characters.";
        app.render({ focus: "#cf-pass" });
        return true;
      }
      if (register && password !== confirmPw) {
        u.cfError = "The passwords do not match.";
        app.render({ focus: "#cf-pass2" });
        return true;
      }
      u.cfUser = username;
      u.busy = true;
      u.busySvc = "catflix";
      app.render();
      try {
        await account.signInCatflix({ mode: u.cfMode, username, password, device });
        u.cfDraft = null;
        u.busy = false;
        u.busySvc = "";
        u.cfMsg = "Signed in. Loading bookmarks, Continue Watching and history…";
        app.render();
        const sres = await runSync(app, { silent: true });
        u.cfMsg = "";
        if (sres && sres.ok) toast("Catflix connected. Your library is synced.", 3600);
        else toast(`Catflix connected, but sync failed: ${(sres && sres.errors && sres.errors[0]) || "press Sync now to try again."}`, 5500);
        app.render();
      } catch (e) {
        u.busy = false;
        u.busySvc = "";
        u.cfError = (e && e.message) || "Sign in failed.";
        app.render({ focus: "#cf-user" });
      }
      return true;
    }
    case "cf-signout": {
      if (u.busy) return true;
      u.busy = true;
      u.busySvc = "catflix";
      app.render();
      try {
        await account.signOutCatflix();
      } catch {}
      u.busy = false;
      u.busySvc = "";
      sync.reset();
      toast("Catflix signed out");
      app.render();
      return true;
    }
    case "mw-submit": {
      if (u.busy) return true;
      const signup = u.mwMode === "signup";
      u.mwDraft = {
        id: inputText("mw-id"),
        email: inputText("mw-email"),
        user: inputText("mw-user"),
        name: inputText("mw-name"),
        pass: inputText("mw-pass"),
      };
      u.mwError = "";
      u.mwMsg = "";
      const fail = (msg, focus) => {
        u.mwError = msg;
        app.render({ focus });
        return true;
      };
      let args;
      if (signup) {
        const email = String(($("#mw-email") || {}).value || "").trim();
        const username = String(($("#mw-user") || {}).value || "").trim();
        const displayName = String(($("#mw-name") || {}).value || "").trim();
        const password = String(($("#mw-pass") || {}).value || "");
        if (!email || !username || !password) return fail("Fill in email, username and password.", !email ? "#mw-email" : !username ? "#mw-user" : "#mw-pass");
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return fail("Type a valid email address.", "#mw-email");
        if (password.length < 8) return fail("Password must be at least 8 characters.", "#mw-pass");
        args = { email, username, displayName: displayName || username, password };
      } else {
        const identifier = String(($("#mw-id") || {}).value || "").trim();
        const password = String(($("#mw-pass") || {}).value || "");
        if (!identifier || !password) return fail("Type your MeowTV email (or username) and password.", !identifier ? "#mw-id" : "#mw-pass");
        args = { identifier, password };
      }
      u.busy = true;
      u.busySvc = "meowtv";
      app.render();
      try {
        if (signup) await account.signUpMeowTV(args);
        else await account.signInMeowTV(args);
        u.mwDraft = null;
        u.busy = false;
        u.busySvc = "";
        u.mwMsg = "Signed in. Loading your MeowTV watchlist and progress…";
        app.render();
        const sres = await runSync(app, { silent: true });
        u.mwMsg = "";
        if (sres && sres.ok) toast("MeowTV connected. Your library is synced.", 3600);
        else toast(`MeowTV connected, but sync failed: ${(sres && sres.errors && sres.errors[0]) || "press Sync now to try again."}`, 5500);
        app.render();
      } catch (e) {
        u.busy = false;
        u.busySvc = "";
        u.mwError = (e && e.message) || "Sign in failed.";
        app.render({ focus: "#mw-id" });
      }
      return true;
    }
    case "mw-signout": {
      if (u.busy) return true;
      u.busy = true;
      u.busySvc = "meowtv";
      app.render();
      try {
        await account.signOutMeowTV();
      } catch {}
      u.busy = false;
      u.busySvc = "";
      sync.reset();
      toast("MeowTV signed out");
      app.render();
      return true;
    }
    case "signout-all": {
      if (u.busy) return true;
      app.modal.confirm({
        title: "Sign out of all services?",
        body: "Every profile on this device is signed out of Catflix and MeowTV. Local bookmarks and history stay on this device.",
        okLabel: "Sign out everywhere",
        danger: true,
        onOk: async () => {
          u.busy = true;
          app.render();
          try {
            await account.logoutAll();
          } catch {}
          u.busy = false;
          sync.reset();
          toast("Signed out of all services");
          app.render();
        },
      });
      return true;
    }
    default:
      return false;
  }
}

// ---------------------------------------------------------------------------
// Settings page
// ---------------------------------------------------------------------------

const SETTINGS_TABS = [
  { id: "account", name: "Account" },
  { id: "preferences", name: "Preferences" },
  { id: "appearance", name: "Appearance" },
  { id: "player", name: "Player" },
  { id: "subtitles", name: "Subtitles" },
  { id: "connections", name: "Connections" },
  { id: "data", name: "Data" },
];

function toggleRow(key, label, desc) {
  return (
    `<button type="button" class="set-row${key === "autoSkip" ? " is-sub" : ""}" data-act="set-toggle" data-key="${esc(key)}" role="switch" aria-checked="${boolValue(key)}">` +
    `<span class="set-text"><span class="set-label">${esc(label)}</span>${desc ? `<span class="set-desc">${esc(desc)}</span>` : ""}</span>` +
    `<span class="switch${boolValue(key) ? " on" : ""}" aria-hidden="true"><i></i></span></button>`
  );
}

function cycleRow(key, desc = "") {
  const c = CYCLE_KEYS[key];
  const cur = store.settings[key];
  return (
    `<button type="button" class="set-row" data-act="set-cycle" data-key="${esc(key)}">` +
    `<span class="set-text"><span class="set-label">${esc(c.label)}</span>${desc ? `<span class="set-desc">${esc(desc)}</span>` : ""}</span>` +
    `<span class="set-val">${esc(c.fmt(cur))} ${icon("next")}</span></button>`
  );
}

function segRow(key, label, options, desc = "") {
  const cur = store.settings[key];
  return (
    `<div class="set-block"><div class="set-block-head"><span class="set-label">${esc(label)}</span>${desc ? `<span class="set-desc">${esc(desc)}</span>` : ""}</div>` +
    `<div class="seg-wrap">` +
    options
      .map((o) => `<button type="button" class="seg-btn${cur === o.id ? " active" : ""}" data-act="set-seg" data-key="${esc(key)}" data-value="${esc(o.id)}" aria-pressed="${cur === o.id}">${esc(o.name || o.label)}</button>`)
      .join("") +
    `</div></div>`
  );
}

function rangeRow(key, label, min, max, step, fmt, note = "") {
  const val = rangeValue(key);
  return (
    `<div class="set-block range-block"><div class="set-block-head"><span class="set-label">${esc(label)}</span><span class="val-text" data-range-val="${esc(key)}">${esc(fmt(val))}</span></div>` +
    `<input type="range" class="sheet-range" data-setting-range="${esc(key)}" min="${min}" max="${max}" step="${step}" value="${val}" aria-label="${esc(label)}">` +
    (note ? `<p class="block-note">${esc(note)}</p>` : "") +
    `</div>`
  );
}

function rangeValue(key) {
  const s = store.settings;
  if (key === "subBg") return Math.round((Number(s.subBg) || 0) * 100);
  return s[key];
}

function rangeFmt(key, v) {
  switch (key) {
    case "subSize":
      return `${Math.round(v)}%`;
    case "subBg":
      return `${Math.round(v)}%`;
    case "subLineSp":
      return `${Number(v).toFixed(2)}×`;
    case "subVPos":
      return `+${Math.round(v)}%`;
    case "brightness":
    case "contrast":
    case "saturation":
      return `${Math.round(v)}%`;
    case "hue":
      return `${v > 0 ? "+" : ""}${Math.round(v)}°`;
    case "volumeBoost":
      return `${Math.round(v)}%${v > 100 ? ` (+${(20 * Math.log10(v / 100)).toFixed(1)} dB)` : ""}`;
    default:
      return String(v);
  }
}

export function handleSettingRange(key, raw, done, app) {
  const s = store.settings;
  const v = Number(raw);
  if (!Number.isFinite(v)) return false;
  switch (key) {
    case "subSize":
      s.subSize = Math.max(50, Math.min(1000, Math.round(v)));
      break;
    case "subBg":
      s.subBg = Math.max(0, Math.min(100, Math.round(v))) / 100;
      break;
    case "subLineSp":
      s.subLineSp = Math.round(v * 100) / 100;
      break;
    case "carouselLimit":
      s.carouselLimit = Math.max(5, Math.min(40, Math.round(v)));
      break;
    case "subVPos":
      s.subVPos = Math.round(v);
      break;
    case "brightness":
      s.brightness = Math.round(v);
      break;
    case "contrast":
      s.contrast = Math.max(50, Math.min(150, Math.round(v)));
      break;
    case "saturation":
      s.saturation = Math.max(0, Math.min(200, Math.round(v)));
      break;
    case "hue":
      s.hue = Math.max(-180, Math.min(180, Math.round(v)));
      break;
    case "volumeBoost":
      s.volumeBoost = Math.round(v);
      break;
    default:
      return false;
  }
  store.saveSettings();
  if (key.startsWith("sub")) applySubtitleStyle();
  const label = $(`[data-range-val="${key}"]`);
  if (label) label.textContent = rangeFmt(key, v);
  return true;
}

// ---- Custom theme color picker: pick a part of the theme, then use Hue / Saturation / Brightness ----
const CT_FIELDS = [
  ["bg", "Background"],
  ["surface", "Panels"],
  ["surface2", "Cards and menus"],
  ["text", "Text"],
  ["accent", "Accent"],
];
const CT_HUE_TRACK = "linear-gradient(90deg, #ff0000 0%, #ffff00 17%, #00ff00 33%, #00ffff 50%, #0000ff 67%, #ff00ff 83%, #ff0000 100%)";

function ctLabel(field) {
  const f = CT_FIELDS.find((x) => x[0] === field);
  return f ? f[1] : field;
}

function hsvFromHex(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ""));
  let r = 0, g = 0, b = 0;
  if (m) {
    const n = parseInt(m[1], 16);
    r = ((n >> 16) & 255) / 255;
    g = ((n >> 8) & 255) / 255;
    b = (n & 255) / 255;
  }
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  let h = 0;
  if (d > 0) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return { h: Math.round(h) % 360, s: Math.round((max > 0 ? d / max : 0) * 100), v: Math.round(max * 100) };
}

function hexFromHsv(h, s, v) {
  const hh = ((Number(h) % 360) + 360) % 360;
  const ss = Math.max(0, Math.min(100, Number(s) || 0)) / 100;
  const vv = Math.max(0, Math.min(100, Number(v) || 0)) / 100;
  const c = vv * ss;
  const x = c * (1 - Math.abs(((hh / 60) % 2) - 1));
  const m = vv - c;
  let r = 0, g = 0, b = 0;
  if (hh < 60) [r, g, b] = [c, x, 0];
  else if (hh < 120) [r, g, b] = [x, c, 0];
  else if (hh < 180) [r, g, b] = [0, c, x];
  else if (hh < 240) [r, g, b] = [0, x, c];
  else if (hh < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  const two = (n) => Math.round((n + m) * 255).toString(16).padStart(2, "0");
  return `#${two(r)}${two(g)}${two(b)}`;
}

function ctFieldHtml(field, label, value, active) {
  const hex = /^#[0-9a-f]{6}$/i.test(String(value || "")) ? String(value).toLowerCase() : "#000000";
  return (
    `<button type="button" class="ct-field-btn${active ? " active" : ""}" data-ct-pick="${field}" aria-pressed="${active}">` +
    `<span class="ct-field-label">${esc(label)}</span>` +
    `<span class="ct-field-row"><span class="ct-chip" data-ct-chip="${field}" style="background:${hex}"></span><span class="ct-val" data-ct-val="${field}">${hex}</span></span>` +
    `</button>`
  );
}

function ctSliderHtml(k, label, value, max, unit) {
  return (
    `<label class="ct-hsv"><span class="ct-hsv-lab">${label}</span>` +
    `<input type="range" class="ct-range" data-ct-hsv="${k}" min="0" max="${max}" step="1" value="${value}" aria-label="${label}">` +
    `<output class="ct-hsv-out" data-ct-out="${k}">${value}${unit}</output></label>`
  );
}

function customThemeEditorHtml() {
  const t = themeEditor;
  if (!t) return "";
  const pick = CT_FIELDS.some((f) => f[0] === t.pick) ? t.pick : "bg";
  const hex = /^#[0-9a-f]{6}$/i.test(String(t[pick] || "")) ? String(t[pick]).toLowerCase() : "#000000";
  const hsv = hsvFromHex(hex);
  const satTrack = `linear-gradient(90deg, ${hexFromHsv(hsv.h, 0, hsv.v)}, ${hexFromHsv(hsv.h, 100, hsv.v)})`;
  const valTrack = `linear-gradient(90deg, #000000, ${hexFromHsv(hsv.h, hsv.s, 100)})`;
  return (
    `<div class="ct-editor" id="ct-editor">` +
    `<div class="ct-editor-head">${t.id ? "Edit theme" : "New theme"}</div>` +
    `<label class="ct-field ct-name-field"><span class="ct-field-label">Theme name</span><input type="text" class="field-input" id="ct-name" value="${esc(t.name || "")}" maxlength="40" autocomplete="off" placeholder="My theme"></label>` +
    `<div class="ct-preview" id="ct-preview" style="--ct-bg:${esc(t.bg)};--ct-surface:${esc(t.surface)};--ct-surface2:${esc(t.surface2)};--ct-text:${esc(t.text)};--ct-accent:${esc(t.accent)}" aria-hidden="true">` +
    `<div class="ct-pv-bar"><i></i><i></i><i class="ct-pv-pill"></i></div>` +
    `<div class="ct-pv-body"><span class="ct-pv-card"></span><span class="ct-pv-card"></span><span class="ct-pv-lines"><b></b><em></em><u></u></span></div>` +
    `</div>` +
    `<div class="ct-fields">` + CT_FIELDS.map(([f, label]) => ctFieldHtml(f, label, t[f], f === pick)).join("") + `</div>` +
    `<div class="ct-picker" id="ct-picker" data-ct-current="${pick}">` +
    `<div class="ct-picker-head"><span class="ct-picker-swatch" id="ct-picker-swatch" style="background:${hex}" aria-hidden="true"></span>` +
    `<span class="ct-picker-meta"><b id="ct-picker-name">${esc(ctLabel(pick))}</b><em id="ct-picker-hex">${hex}</em></span></div>` +
    `<label class="ct-hsv"><span class="ct-hsv-lab">Hue</span><input type="range" class="ct-range" data-ct-hsv="h" min="0" max="360" step="1" value="${hsv.h}" style="--ct-track:${CT_HUE_TRACK}" aria-label="Hue"><output class="ct-hsv-out" data-ct-out="h">${hsv.h}°</output></label>` +
    `<label class="ct-hsv"><span class="ct-hsv-lab">Saturation</span><input type="range" class="ct-range" data-ct-hsv="s" min="0" max="100" step="1" value="${hsv.s}" style="--ct-track:${satTrack}" aria-label="Saturation"><output class="ct-hsv-out" data-ct-out="s">${hsv.s}%</output></label>` +
    `<label class="ct-hsv"><span class="ct-hsv-lab">Brightness</span><input type="range" class="ct-range" data-ct-hsv="v" min="0" max="100" step="1" value="${hsv.v}" style="--ct-track:${valTrack}" aria-label="Brightness"><output class="ct-hsv-out" data-ct-out="v">${hsv.v}%</output></label>` +
    `</div>` +
    `<p class="block-note">Pick a part of the theme, then slide Hue, Saturation and Brightness. The preview updates live.</p>` +
    `<div class="row-actions"><button type="button" class="btn" data-act="ct-cancel">Cancel</button><button type="button" class="btn primary" data-act="ct-save">Save theme</button></div>` +
    `</div>`
  );
}

/** Load the selected theme part into the HSV sliders, swatch and labels. */
function paintCtPicker() {
  const t = themeEditor;
  const picker = document.getElementById("ct-picker");
  if (!t || !picker) return;
  const pick = CT_FIELDS.some((f) => f[0] === picker.dataset.ctCurrent) ? picker.dataset.ctCurrent : "bg";
  const hex = /^#[0-9a-f]{6}$/i.test(String(t[pick] || "")) ? String(t[pick]).toLowerCase() : "#000000";
  const hsv = hsvFromHex(hex);
  const q = (sel) => picker.querySelector(sel);
  const setRange = (k, val, txt) => {
    const inp = q(`[data-ct-hsv="${k}"]`);
    if (inp) inp.value = String(val);
    const out = q(`[data-ct-out="${k}"]`);
    if (out) out.textContent = txt;
  };
  setRange("h", hsv.h, `${hsv.h}°`);
  setRange("s", hsv.s, `${hsv.s}%`);
  setRange("v", hsv.v, `${hsv.v}%`);
  const track = (k, css) => {
    const inp = q(`[data-ct-hsv="${k}"]`);
    if (inp) inp.style.setProperty("--ct-track", css);
  };
  track("h", CT_HUE_TRACK);
  track("s", `linear-gradient(90deg, ${hexFromHsv(hsv.h, 0, hsv.v)}, ${hexFromHsv(hsv.h, 100, hsv.v)})`);
  track("v", `linear-gradient(90deg, #000000, ${hexFromHsv(hsv.h, hsv.s, 100)})`);
  const sw = document.getElementById("ct-picker-swatch");
  if (sw) sw.style.background = hex;
  const hx = document.getElementById("ct-picker-hex");
  if (hx) hx.textContent = hex;
  const nm = document.getElementById("ct-picker-name");
  if (nm) nm.textContent = ctLabel(pick);
}

document.addEventListener("click", (e) => {
  const btn = e.target && e.target.closest ? e.target.closest("[data-ct-pick]") : null;
  const picker = document.getElementById("ct-picker");
  if (!btn || !picker || !themeEditor) return;
  const field = btn.dataset.ctPick || "bg";
  if (!CT_FIELDS.some((f) => f[0] === field)) return;
  picker.dataset.ctCurrent = field;
  document.querySelectorAll("[data-ct-pick]").forEach((b) => {
    const on = b === btn;
    b.classList.toggle("active", on);
    b.setAttribute("aria-pressed", String(on));
  });
  paintCtPicker();
});

document.addEventListener("input", (e) => {
  const t = e.target;
  const picker = document.getElementById("ct-picker");
  if (!t || !t.matches || !t.matches("[data-ct-hsv]") || !picker || !themeEditor) return;
  const pick = CT_FIELDS.some((f) => f[0] === picker.dataset.ctCurrent) ? picker.dataset.ctCurrent : "bg";
  const val = (k) => {
    const el = picker.querySelector(`[data-ct-hsv="${k}"]`);
    return el ? Number(el.value) : 0;
  };
  const h = val("h"), s = val("s"), v = val("v");
  const hex = hexFromHsv(h, s, v);
  themeEditor[pick] = hex;
  const out = (k, txt) => {
    const el = picker.querySelector(`[data-ct-out="${k}"]`);
    if (el) el.textContent = txt;
  };
  out("h", `${h}°`);
  out("s", `${s}%`);
  out("v", `${v}%`);
  const track = (k, css) => {
    const el = picker.querySelector(`[data-ct-hsv="${k}"]`);
    if (el) el.style.setProperty("--ct-track", css);
  };
  track("s", `linear-gradient(90deg, ${hexFromHsv(h, 0, v)}, ${hexFromHsv(h, 100, v)})`);
  track("v", `linear-gradient(90deg, #000000, ${hexFromHsv(h, s, 100)})`);
  const pv = document.getElementById("ct-preview");
  if (pv) pv.style.setProperty(`--ct-${pick}`, hex);
  const chip = document.querySelector(`[data-ct-chip="${pick}"]`);
  if (chip) chip.style.background = hex;
  const valEl = document.querySelector(`[data-ct-val="${pick}"]`);
  if (valEl) valEl.textContent = hex;
  const sw = document.getElementById("ct-picker-swatch");
  if (sw) sw.style.background = hex;
  const hx = document.getElementById("ct-picker-hex");
  if (hx) hx.textContent = hex;
});

// Holding Left/Right on an HSV slider moves one step at first, then a bit more
// every 0.4 s, up to a small cap. A quick tap still moves only one step.
let ctHold = { el: null, key: "", start: 0 };
function ctHoldKey(e) {
  const kc = Number(e.keyCode || e.which || 0);
  if (e.key === "ArrowLeft" || kc === 37) return "ArrowLeft";
  if (e.key === "ArrowRight" || kc === 39) return "ArrowRight";
  return "";
}
function ctHoldStop() {
  ctHold = { el: null, key: "", start: 0 };
}
document.addEventListener(
  "keydown",
  (e) => {
    const t = e.target;
    if (!t || !t.matches || !t.matches("[data-ct-hsv]")) return;
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const key = ctHoldKey(e);
    if (!key) return;
    if (!themeEditor || !document.getElementById("ct-picker")) return;
    const now = performance.now();
    if (ctHold.el !== t || ctHold.key !== key) ctHold = { el: t, key, start: now };
    const max = Number(t.max) || 100;
    const min = Number(t.min) || 0;
    const cap = max > 100 ? 6 : 3;
    const held = Math.max(0, now - ctHold.start);
    const step = Math.min(cap, 1 + Math.floor(held / 400));
    const cur = Number(t.value) || 0;
    const next = Math.max(min, Math.min(max, cur + (key === "ArrowRight" ? step : -step)));
    e.preventDefault();
    if (next === cur) return;
    t.value = String(next);
    t.dispatchEvent(new Event("input", { bubbles: true }));
  },
  true
);
document.addEventListener(
  "keyup",
  (e) => {
    if (ctHold.key && ctHoldKey(e) === ctHold.key) ctHoldStop();
  },
  true
);
document.addEventListener("pointerdown", ctHoldStop, true);
document.addEventListener("focusout", ctHoldStop, true);

function customThemesPanelHtml() {
  const s = store.settings;
  const list = s.customThemes || [];
  const rows = list
    .map(
      (t) =>
        `<div class="ct-saved-row"><span class="ct-saved-dot" style="--d1:${esc(t.bg)};--d2:${esc(t.surface)};--d3:${esc(t.accent)}" aria-hidden="true"></span>` +
        `<span class="ct-saved-text"><b>${esc(t.name)}</b><em>${s.theme === `custom:${t.id}` ? "Active" : "Custom theme"}</em></span>` +
        `<button type="button" class="btn small" data-act="ct-edit" data-id="${esc(t.id)}">Edit</button>` +
        `<button type="button" class="btn small danger-ghost" data-act="ct-delete" data-id="${esc(t.id)}">Delete</button></div>`
    )
    .join("");
  return (
    `<div class="panel custom-theme-panel"><div class="panel-title">${icon("palette")}<span>My themes</span><span class="panel-side">${list.length}/16</span></div>` +
    `<p class="panel-note">Make your own colors. You are not limited to the preset themes or swatches: choose any background, panel, text and accent color, then save it as a theme.</p>` +
    (rows ? `<div class="ct-saved-list">${rows}</div>` : "") +
    (themeEditor ? customThemeEditorHtml() : `<div class="row-actions"><button type="button" class="btn" data-act="ct-new">New custom theme</button></div>`) +
    `</div>`
  );
}

function settingsAppearance() {
  const s = store.settings;
  const tiles = [
    ...THEMES,
    ...(s.customThemes || []).map((t) => ({ id: `custom:${t.id}`, name: t.name, accent: t.accent, bg: t.bg, surface: t.surface, surface2: t.surface2, text: t.text, custom: true })),
  ];
  return (
    `<div class="set-sec-label">Home page</div>` +
    `<div class="panel">` +
    toggleRow("featured", "Featured", "Show featured content in discover") +
    toggleRow("imageLogos", "Image Logos", "Show logo images for media") +
    rangeRow("carouselLimit", "Carousel item limit", 5, 40, 1, (v) => String(v)) +
    `<button type="button" class="set-row" data-act="edit-home-sections"><span class="set-text"><span class="set-label">Edit home sections</span></span><span class="set-val set-chev" aria-hidden="true">›</span></button>` +
    `</div>` +
    `<div class="panel"><div class="panel-title">${icon("palette")}<span>Theme</span></div><div class="theme-grid">` +
    tiles
      .map(
        (t) =>
          `<button type="button" class="theme-tile${s.theme === t.id ? " active" : ""}" data-act="theme" data-id="${esc(t.id)}" style="--t-bg:${t.bg};--t-surface:${t.surface};--t-surface2:${t.surface2};--t-accent:${t.accent}">` +
          `<span class="tt-preview"><i class="tt-bar"></i><i class="tt-card"></i><i class="tt-card"></i><i class="tt-pill"></i></span><span class="tt-name">${esc(t.name)}</span></button>`
      )
      .join("") +
    `</div></div>` +
    customThemesPanelHtml() +
    `<div class="panel"><div class="panel-title">${icon("drop")}<span>Accent color</span></div><div class="swatches">` +
    ACCENTS.map(
      (a) =>
        `<button type="button" class="swatch dark${(s.accent || "") === a.id ? " active" : ""}" data-act="accent" data-id="${esc(a.id)}" style="--sw:${a.id ? esc(a.id) : "var(--accent)"}" aria-label="${esc(a.name)}" title="${esc(a.name)}">${a.id ? "" : `<i>auto</i>`}</button>`
    ).join("") +
    `</div><p class="panel-note">Theme default follows the theme. Pick a color to override it everywhere.</p>` +
    segRow("appFont", "App font", APP_FONTS, "The typeface used across the app.") +
    segRow("cardStyle", "Card style", CARD_STYLES, "Minimal hides badges and ratings on posters.") +
    segRow("cardSize", "Poster size", CARD_SIZES.map((c) => ({ id: c.id, name: c.name }))) +
    segRow("viewMode", "Home layout", [{ id: "rails", name: "Rows" }, { id: "grid", name: "Grid" }], "Rows scroll sideways; Grid wraps cards like a poster wall.") +
    `</div>` +
    settingsHome()
  );
}

function settingsPreferences() {
  return (
    `<div class="set-sec-label">Playback</div>` +
    `<div class="panel">` +
    toggleRow("autoplayNext", "Autoplay", "Automatically play the next episode") +
    toggleRow("autoSkip", "Skip Credits", "Auto-skip opening credits") +
    toggleRow("lowPerf", "Low Performance Mode", "Disable animations and visual effects") +
    `</div>`
  );
}

function settingsHome() {
  const s = store.settings;
  const hidden = new Set(s.homeHidden || []);
  const order = s.homeSections || HOME_SECTION_DEFS.map((d) => d.id);
  const defs = Object.fromEntries(HOME_SECTION_DEFS.map((d) => [d.id, d]));
  const rows = order
    .map((id, i) => {
      const d = defs[id];
      if (!d) return "";
      const isHidden = hidden.has(id);
      return (
        `<div class="home-row${isHidden ? " is-off" : ""}">` +
        `<button type="button" class="home-toggle" data-act="home-toggle" data-id="${esc(id)}" aria-pressed="${!isHidden}">` +
        `<span class="set-label">${esc(d.name)}</span><span class="home-state">${isHidden ? "Hidden" : "Shown"}</span></button>` +
        `<button type="button" class="icon-chip" data-act="home-up" data-id="${esc(id)}"${i === 0 ? " disabled" : ""} aria-label="Move ${esc(d.name)} up">${icon("up")}</button>` +
        `<button type="button" class="icon-chip" data-act="home-down" data-id="${esc(id)}"${i === order.length - 1 ? " disabled" : ""} aria-label="Move ${esc(d.name)} down">${icon("down")}</button>` +
        `</div>`
      );
    })
    .join("");
  return (
    `<div class="panel home-layout-panel"><div class="panel-title">${icon("home")}<span>Home layout</span></div>` +
    `<p class="panel-note">Turn home rows on or off and change their order. Continue Watching, Bookmarks and History show real account data for the active profile.</p>` +
    `<div class="home-list">${rows}</div></div>`
  );
}

function settingsPlayback() {
  return (
    `<div class="panel"><div class="panel-title">${icon("play")}<span>Playback</span></div>` +
    cycleRow("switchWhen", "When the Next episode card appears near the end.") +
    cycleRow("speed", "Speed for new videos. You can still change it in the player.") +
    cycleRow("qualityPref", "Preferred quality. Automatic quality adapts up to this level.") +
    toggleRow("autoQuality", "Automatic quality", "Adapt to your connection. Turn off to lock the chosen level.") +
    toggleRow("extendedBuffering", "Extended buffering", "Larger HLS buffers for slow connections. Uses more memory.") +
    toggleRow("compactEpisodes", "Compact episode list", "Show episodes as a grid of numbers instead of full rows.") +
    `</div>` +
    `<div class="panel"><div class="panel-title">${icon("fill")}<span>Picture defaults</span></div>` +
    segRow("fillMode", "Fill mode", FILL_MODES, "Fit keeps the whole picture. Crop trims edges to fill. Stretch fills without trimming.") +
    segRow("holdFill", "Hold Fullscreen: fill mode", [{ id: "crop", name: "Crop" }, { id: "stretch", name: "Stretch" }], "Used when playback holds fullscreen. Crop trims the edges; Stretch fills without trimming but changes proportions.") +
    rangeRow("brightness", "Brightness", 40, 160, 5, (v) => `${Math.round(v)}%`) +
    rangeRow("contrast", "Contrast", 50, 150, 5, (v) => `${Math.round(v)}%`) +
    rangeRow("saturation", "Color (saturation)", 0, 200, 5, (v) => `${Math.round(v)}%`) +
    rangeRow("hue", "Hue", -180, 180, 5, (v) => `${v > 0 ? "+" : ""}${Math.round(v)}°`) +
    rangeRow("volumeBoost", "Volume booster", 100, 300, 5, (v) => `${Math.round(v)}%${v > 100 ? ` (+${(20 * Math.log10(v / 100)).toFixed(1)} dB)` : ""}`, "Boost engine: idle (starts above 100%). Works with spatial audio.") +
    `<p class="panel-note">The player’s Video settings sheet can override fill, brightness, contrast, color and volume for just one title or for every viewing of a title.</p></div>`
  );
}

function subtitlePreviewHtml() {
  const s = store.settings;
  const raw = "The desert never forgets a name.\nWhere will you go next?";
  const text = s.subFixCaps ? fixCaps(raw.toUpperCase()) : raw;
  return (
    `<div class="panel sub-preview-panel"><div class="panel-title">${icon("cc")}<span>Live preview</span><span class="panel-side">Stays on screen while you scroll</span></div>` +
    `<div class="sub-preview" aria-label="Subtitle style preview"><div class="sub-preview-scene" aria-hidden="true"></div>` +
    `<div class="sub-preview-layer"><span class="sub-preview-text" id="sub-preview-text">${esc(text)}</span></div></div></div>`
  );
}

function settingsSubtitles() {
  const s = store.settings;
  return (
    subtitlePreviewHtml() +
    `<div class="panel"><div class="panel-title">${icon("cc")}<span>Subtitles</span></div>` +
    toggleRow("subLang", "English subtitles by default", "Load the best English subtitle automatically when a stream has one.") +
    toggleRow("subSdhOnly", "Anime: prefer SDH subtitles", "List hearing-impaired tracks first for anime and pick them by default.") +
    toggleRow("subAutoSync", "Auto-sync subtitles", "Listen to the audio and line up the subtitles (ElevenLabs word timing, or on-device audio analysis).") +
    toggleRow("subNative", "Native video subtitles", "Use subtitles built into the stream instead of the overlay.") +
    `</div>` +
    `<div class="panel"><div class="panel-title">${icon("text")}<span>Subtitle style</span></div>` +
    rangeRow("subSize", "Text size", 50, 1000, 5, (v) => `${Math.round(v)}%`, "Any size from 50% to 1000%.") +
    rangeRow("subBg", "Background opacity", 0, 100, 1, (v) => `${Math.round(v)}%`) +
    toggleRow("subBgBlur", "Background blur", "Blur the picture behind the subtitle text.") +
    rangeRow("subLineSp", "Line spacing", 0.8, 2, 0.05, (v) => `${Number(v).toFixed(2)}×`) +
    rangeRow("subVPos", "Vertical position", 0, 40, 1, (v) => `+${Math.round(v)}%`, "Raises the subtitles from the bottom of the player.") +
    segRow("subFont", "Font", SUB_FONTS) +
    toggleRow("subBold", "Bold text") +
    toggleRow("subFixCaps", "Fix capitalization", "Turn ALL CAPS subtitle lines into normal sentence case.") +
    toggleRow("subOutline", "Text outline", "Dark edge so text reads on bright scenes.") +
    `<div class="set-block"><div class="set-block-head"><span class="set-label">Text color</span></div><div class="swatches">` +
    SUB_COLORS.map((c) => `<button type="button" class="swatch${s.subColor === c.id ? " active" : ""}" data-act="sub-color" data-color="${esc(c.id)}" style="--sw:${esc(c.id)}" aria-label="${esc(c.name)}" title="${esc(c.name)}"></button>`).join("") +
    `</div></div>` +
    `<div class="row-actions"><button type="button" class="btn" data-act="reset-substyle">Reset subtitle style</button></div>` +
    `</div>` +
    `<div class="panel"><div class="panel-title">${icon("wand")}<span>ElevenLabs (optional)</span></div>` +
    `<label class="field"><span class="field-label">ElevenLabs API key</span><input id="set-el-key" class="field-input" type="password" autocomplete="off" spellcheck="false" placeholder="Paste a key for word-level sync" value="${esc(s.elevenLabsKey || "")}"></label>` +
    `<p class="panel-note">The key stays on this device. Without a key, subtitle sync still runs with audio analysis on the device.</p>` +
    `<div class="row-actions"><button type="button" class="btn" data-act="save-el-key">Save key</button></div></div>`
  );
}

function settingsSources() {
  return (
    `<div class="panel"><div class="panel-title">${icon("layers")}<span>Sites</span></div>` +
    toggleRow("useMiruro", "Miruro", "miruro.cx · anime streams, subtitles and skip times.") +
    toggleRow("useMeowTV", "MeowTV", "meowtv.ru · movies, TV and anime streams.") +
    toggleRow("useCatflix", "Catflix", "catflix.mov · movies and TV streams.") +
    cycleRow("animeSourceFirst", "Which site is asked first for anime.") +
    cycleRow("tvSourceFirst", "Which site is asked first for movies and TV.") +
    segRow("miruroAudio", "Anime audio", [{ id: "sub", name: "Sub" }, { id: "dub", name: "Dub" }], "Used for every anime. You can also change it on an anime title page; the app remembers it.") +
    `</div>` +
    `<div class="panel"><div class="panel-title">${icon("wand")}<span>Picture and sound</span></div>` +
    cycleRow("upscaler", "Real-time upscaling and sharpening in the player.") +
    cycleRow("spatial", "Spatial audio and sound modes in the player.") +
    `<p class="panel-note">Both are applied live in the player and can be changed there from More or Video settings.</p></div>` +
    `<div class="panel"><div class="panel-title">${icon("layers")}<span>Custom sites</span><span class="panel-side">${customSites().length}/${MAX_SITES}</span></div>` +
    `<p class="panel-note">Add your own site addresses in Account. YahStream copies the video sources on those pages into the source picker, next to Miruro, MeowTV and Catflix.</p>` +
    `<div class="row-actions"><button type="button" class="btn" data-act="goto-custom-sites">Manage custom sites</button></div></div>`
  );
}

function settingsData() {
  const cont = store.continueList().length;
  const list = store.myList.length;
  const hist = store.historyList().length;
  const active = account.active();
  return (
    `<div class="panel"><div class="panel-title">${icon("download")}<span>Library & data</span><span class="panel-side">${esc(active ? active.name : "Guest")}</span></div>` +
    `<div class="stat-grid"><div class="stat"><b>${cont}</b><span>Continue Watching</span></div><div class="stat"><b>${list}</b><span>Bookmarks</span></div><div class="stat"><b>${hist}</b><span>History entries</span></div></div>` +
    `<p class="panel-note">Data shown here belongs to the active profile. With a connected account it is a live copy of the account library; the sync panel shows the state of Catflix and MeowTV.</p>` +
    `<div class="row-actions"><button type="button" class="btn" data-act="clear-progress"${cont ? "" : " disabled"}>Clear Continue Watching</button><button type="button" class="btn" data-act="clear-history"${hist ? "" : " disabled"}>Clear watch history</button></div>` +
    `</div>` +
    `<div class="panel"><div class="panel-title">${icon("layers")}<span>Backup</span></div>` +
    `<p class="panel-note">Export this device’s library and settings as JSON, or paste a backup to restore it. Account passwords and tokens are never included.</p>` +
    `<div class="row-actions"><button type="button" class="btn" data-act="export-backup">Export backup</button><button type="button" class="btn" data-act="import-backup">Import backup</button></div></div>` +
    `<div class="panel"><div class="panel-title">${icon("trash")}<span>Reset</span></div>` +
    `<p class="panel-note">Reset settings and clear bookmarks, Continue Watching and history of this profile. Connected accounts are updated on the next sync.</p>` +
    `<div class="row-actions"><button type="button" class="btn danger-ghost" data-act="reset-all">Reset everything</button></div></div>`
  );
}

function updateOfferList(app) {
  const u = app.state.updates || {};
  if (Array.isArray(u.offers) && u.offers.length) return u.offers.filter((o) => o && o.manifest);
  const m = u.available;
  if (!m) return [];
  return [{ channel: m.channel === "experimental" ? "experimental" : "stable", manifest: m }];
}

function settingsUpdates(app) {
  const info = updaterInfo();
  const u = app.state.updates || {};
  const channel = store.update.channel === "experimental" ? "experimental" : "stable";
  const source = store.updateUrl(channel);
  const offers = updateOfferList(app);
  return (
    `<div class="panel"><div class="panel-title">${icon("refresh")}<span>Updates</span></div>` +
    `<div class="set-block"><div class="set-block-head"><span class="set-label">Update channel</span><span class="set-desc">Stable gets tested releases. Experimental gets test builds first. Switching back to Stable does not downgrade.</span></div>` +
    `<div class="seg-wrap" role="group" aria-label="Update channel">` +
    `<button type="button" class="seg-btn${channel === "stable" ? " active" : ""}" data-act="set-update-channel" data-channel="stable" aria-pressed="${channel === "stable"}">Stable</button>` +
    `<button type="button" class="seg-btn${channel === "experimental" ? " active" : ""}" data-act="set-update-channel" data-channel="experimental" aria-pressed="${channel === "experimental"}">Experimental</button>` +
    `</div></div>` +
    `<div class="set-row static"><span class="set-text"><span class="set-label">Installed version</span><span class="set-desc">YahStream ${esc(info.versionName || APP_VERSION)}${info.versionCode ? ` · build ${info.versionCode}` : " · browser preview"}</span></span></div>` +
    `<div class="set-row static"><span class="set-text"><span class="set-label">Last checked</span><span class="set-desc">${store.update.lastCheck ? esc(timeAgo(store.update.lastCheck)) : "Not checked yet"}</span></span></div>` +
    `<div class="set-row static"><span class="set-text"><span class="set-label">Update source</span><span class="set-desc">${esc(source || DEFAULT_UPDATE_URL)}</span></span></div>` +
    offers
      .map((o) => {
        const m = o.manifest || {};
        const exp = o.channel === "experimental";
        return `<div class="update-banner"><div><b>YahStream ${esc(m.versionName || "new version")}${exp ? " · Experimental" : ""} is ready</b><span>${m.size ? `${esc(formatBytes(m.size))} · ` : ""}You have ${esc(info.versionName || APP_VERSION)}.</span></div><button type="button" class="btn primary" data-act="install-update" data-channel="${exp ? "experimental" : "stable"}">${exp ? "Install experimental" : "Install update"}</button></div>`;
      })
      .join("") +
    `<div class="row-actions"><button type="button" class="btn primary" data-act="check-updates"${u.checking ? " disabled" : ""}>${u.checking ? "Checking…" : "Check for updates"}</button>` +
    (channel === "stable"
      ? `<button type="button" class="btn" data-act="edit-update-source">Change source</button>${store.update.url ? `<button type="button" class="btn" data-act="reset-update-source">Use default</button>` : ""}`
      : "") +
    `</div>` +
    `<p class="panel-note">The app checks for updates at launch and asks if you want to install a new build. Stable comes from GitHub releases. Experimental comes from the experimental branch of PENGUWENGU/yahmeinstream. The app downloads the APK, checks its signature and checksum, then opens the Android installer. Your profiles and synced accounts stay the same.</p>` +
    `</div>`
  );
}

function settingsAbout() {
  return (
    `<div class="panel about-panel"><div class="about-brand"><img class="about-logo" src="img/skull.svg" alt=""><div><div class="about-name">YahStream</div><div class="about-ver">Version ${esc(APP_VERSION)}</div></div></div>` +
    `<p class="panel-note">One streaming hub for three sites: Miruro (anime), MeowTV (movies, TV, anime and live TV) and Catflix (movies and TV). Catalog, posters and cast come from TMDB.</p></div>` +
    `<div class="panel"><div class="panel-title">${icon("check")}<span>What’s inside</span></div><ul class="about-list">` +
    [
      "Browse page with filters: type (movies, TV, anime), genre, year, rating and order, with more titles on demand. Genre chips on every title open it.",
      "Title pages with seasons and episodes, a cast row with actor profiles and filmography, and “More like this” suggestions.",
      "Classic YahStream player with top bar, seek bar, floating dock, right-side sheets on TV and bottom sheets on phones.",
      "Continue Watching, Bookmarks and History that really load from and save to Catflix and MeowTV.",
      "Anime first: Miruro search, episode lists, SDH subtitles, intro/outro skip times and sub/dub choice.",
      "Custom subtitles: delay, capitalization fix, exact size up to 1000%, opacity, blur, font, spacing, position and colours.",
      "Video settings: fill mode (Fit, Crop, Stretch), hold-fullscreen fill, brightness, volume boost, autoplay, hover thumbnails and cast overlay.",
      "Real-time upscaler and spatial audio, autoplay next, auto-skip, extended buffering and per-title overrides.",
      "Profiles (Who’s watching), phone and Fire TV / Android TV layouts with D-pad navigation, themes, fonts, home layout editor and backups.",
      "Automatic updates from GitHub releases with checksum and signature checks.",
    ]
      .map((t) => `<li>${esc(t)}</li>`)
      .join("") +
    `</ul></div>` +
    `<div class="panel"><div class="panel-title">${icon("info")}<span>Good to know</span></div><ul class="about-list limits">` +
    [
      "Watch Party syncs YahStream windows on the same device (second window, split screen or another browser profile) with a private code or the public room. Catflix public parties use a separate online relay that the app cannot reach, so “legacy Watch Party” is not available.",
      "Live TV reads the MeowTV server list for each channel, lets you pick a stream, and tries the other streams when one fails. When MeowTV’s live service itself is down, the page says so and offers Retry.",
      "MeowTV comments and MeowTV live streams are broken on meowtv.ru at the time of this build (the site answers HTTP 500).",
      "Miruro sign-in is behind Cloudflare and is not linked in the app; Miruro streams still work.",
      "“Who’s this?” shows the title’s cast index while paused; it does not scan faces in the video.",
      "Native downloads, casting to a TV and Simkl/Trakt sync are not part of this build.",
    ]
      .map((t) => `<li>${esc(t)}</li>`)
      .join("") +
    `</ul></div>`
  );
}

function backendHost(url) {
  return String(url || "").replace(/^https?:\/\//i, "").replace(/\/+$/, "");
}

function settingsAccount(app) {
  const active = account.active();
  const st = sync.status || { services: {} };
  return (
    `<div class="set-sec-label">Account</div>` +
    `<div class="native-btn-stack">` +
    `<button type="button" class="native-btn-block" data-act="nav" data-tab="account">Log in / Register</button>` +
    `<button type="button" class="native-btn-block" data-act="export-backup">Export Data</button>` +
    `<button type="button" class="native-btn-block" data-act="import-backup">Import Data</button>` +
    `</div>` +
    `<div class="set-sec-label">App info</div>` +
    `<div class="panel info-card">` +
    `<div class="info-row"><span>Backend URL</span><b>${esc(backendHost(endpoint("catflix")))}</b></div>` +
    `<div class="info-row"><span>MeowTV API</span><b>${esc(backendHost(endpoint("meowtv")))}</b></div>` +
    `<div class="info-row"><span>App Version</span><b>v${esc(APP_VERSION)}</b></div>` +
    `<div class="info-row"><span>Account sync</span><b>${esc(account.loggedIn ? (st.state === "syncing" ? "Syncing…" : st.lastSync ? `Synced ${timeAgo(st.lastSync)}` : "Connected") : "Not connected")}</b></div>` +
    `<button type="button" class="info-link" data-act="check-updates">Check for Updates</button>` +
    `</div>` +
    settingsUpdates(app)
  );
}

export function renderSettings(app) {
  const tab = SETTINGS_TABS.some((t) => t.id === app.state.settingsTab) ? app.state.settingsTab : "account";
  let body = "";
  if (tab === "account") body = settingsAccount(app);
  else if (tab === "preferences") body = settingsPreferences();
  else if (tab === "appearance") body = settingsAppearance();
  else if (tab === "player") body = settingsPlayback();
  else if (tab === "subtitles") body = settingsSubtitles();
  else if (tab === "connections") body = settingsSources();
  else body = settingsData();
  return (
    `<section class="view page settings-view settings-native">` +
    `<div class="set-tabs" role="tablist">` +
    SETTINGS_TABS.map((t) => `<button type="button" class="set-tab${tab === t.id ? " active" : ""}" data-act="set-tab" data-tab="${t.id}" role="tab" aria-selected="${tab === t.id}">${esc(t.name)}</button>`).join("") +
    `</div>` +
    body +
    `<div class="settings-end"><button type="button" class="btn small" data-act="settings-top">Back to top</button></div>` +
    `<div class="footer-space"></div></section>`
  );
}

function resetSubtitleStyleToDefault() {
  const s = store.settings;
  s.subDelay = 0;
  s.subFixCaps = false;
  s.subSize = 100;
  s.subBg = DEFAULT_SETTINGS.subBg;
  s.subBgBlur = true;
  s.subBold = false;
  s.subFont = "default";
  s.subLineSp = 1;
  s.subVPos = 0;
  s.subColor = "#ffffff";
  s.subOutline = true;
  s.subNative = false;
  store.saveSettings();
  applySubtitleStyle();
}

function backupData() {
  return JSON.stringify(
    {
      app: "YahStream",
      version: 1,
      exportedAt: new Date().toISOString(),
      settings: { ...store.settings, elevenLabsKey: "" },
      myList: store.myList,
      progress: store.progress,
      history: store.history,
    },
    null,
    2
  );
}

function importBackup(text) {
  let data;
  try {
    data = JSON.parse(String(text || ""));
  } catch {
    return { ok: false, error: "The backup is not valid JSON." };
  }
  if (!data || typeof data !== "object" || (data.app !== "YahStream" && !data.settings && !data.myList)) {
    return { ok: false, error: "This does not look like a YahStream backup." };
  }
  const list = Array.isArray(data.myList) ? data.myList.filter((x) => x && x.key) : [];
  // Keep only records that carry an item: a record without one cannot be shown or opened.
  const validRec = (v) => !!(v && typeof v === "object" && !Array.isArray(v) && v.item && typeof v.item === "object" && v.item.key);
  const progress = {};
  if (data.progress && typeof data.progress === "object" && !Array.isArray(data.progress)) {
    for (const [k, v] of Object.entries(data.progress)) if (validRec(v)) progress[k] = v;
  }
  const history = {};
  if (data.history && typeof data.history === "object" && !Array.isArray(data.history)) {
    for (const [k, v] of Object.entries(data.history)) if (validRec(v)) history[k] = v;
  }
  // Merge: backup entries fill gaps; newer local entries win.
  const mergedList = [...store.myList];
  for (const it of list) if (!mergedList.some((x) => x.key === it.key)) mergedList.push(it);
  const mergedProgress = { ...progress, ...store.progress };
  for (const [k, v] of Object.entries(progress)) {
    const local = store.progress[k];
    if (local && (local.updatedAt || 0) >= (v.updatedAt || 0)) mergedProgress[k] = local;
    else mergedProgress[k] = v;
  }
  const mergedHistory = { ...history };
  for (const [k, v] of Object.entries(store.history)) {
    const old = mergedHistory[k];
    if (!old || (v.updatedAt || 0) >= (old.updatedAt || 0)) mergedHistory[k] = v;
  }
  store.replaceData({ myList: mergedList, progress: mergedProgress, history: mergedHistory });
  if (data.settings && typeof data.settings === "object" && !Array.isArray(data.settings)) {
    const cur = store.settings;
    const next = { ...cur };
    for (const k of Object.keys(cur)) {
      // The local API key stays on this device and is never restored from a backup.
      if (k === "elevenLabsKey" || k === "titlePrefs") continue;
      if (data.settings[k] !== undefined) next[k] = data.settings[k];
    }
    const tp = data.settings.titlePrefs;
    if (tp && typeof tp === "object" && !Array.isArray(tp)) next.titlePrefs = { ...(cur.titlePrefs || {}), ...tp };
    // adoptSettings cleans every value (themes, colors, ranges), applies the theme and saves.
    store.adoptSettings(next);
    applySubtitleStyle();
  }
  return { ok: true, list: list.length, history: Object.keys(history).length };
}

function homeMove(id, dir, app) {
  const s = store.settings;
  const order = s.homeSections.slice();
  const i = order.indexOf(id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= order.length) return;
  [order[i], order[j]] = [order[j], order[i]];
  s.homeSections = order;
  store.saveSettings();
  app.render({ focus: `[data-act="home-${dir < 0 ? "up" : "down"}"][data-id="${id}"]` });
}

export async function handleSettingsAction(act, el, app) {
  const s = store.settings;
  switch (act) {
    case "set-tab": {
      const t = el.dataset.tab;
      if (!SETTINGS_TABS.some((x) => x.id === t) || t === app.state.settingsTab) return true;
      app.state.settingsTab = t;
      app.render({ focus: `[data-act="set-tab"][data-tab="${t}"]` });
      return true;
    }
    case "goto-custom-sites": {
      ui(app.state).acctTab = "custom";
      app.state.backTo = "settings";
      app.go("account");
      return true;
    }
    case "theme": {
      s.theme = el.dataset.id;
      // A user-made theme carries its own accent color.
      if (String(s.theme).startsWith("custom:")) s.accent = "";
      store.saveSettings();
      app.render({ focus: `[data-act="theme"][data-id="${s.theme}"]` });
      return true;
    }
    case "settings-top": {
      const main = document.getElementById("main");
      if (main) main.scrollTop = 0;
      window.scrollTo(0, 0);
      const tabEl = document.querySelector(".settings-view .set-tab.active");
      if (tabEl) tabEl.focus({ preventScroll: true });
      return true;
    }
    case "ct-new": {
      if ((s.customThemes || []).length >= 16) {
        toast("You can keep up to 16 custom themes");
        return true;
      }
      const cur = (s.customThemes || []).find((x) => `custom:${x.id}` === s.theme);
      const base = THEMES.find((x) => x.id === (cur ? "midnight" : s.theme)) || THEMES[0];
      themeEditor = cur ? { ...cur, pick: "bg" } : { id: "", name: "My theme", bg: base.bg, surface: base.surface, surface2: base.surface2, text: base.text || "#ffffff", accent: base.accent || "#bf80ff", pick: "bg" };
      app.render({ focus: "#ct-name" });
      return true;
    }
    case "ct-edit": {
      const ct = (s.customThemes || []).find((x) => x.id === el.dataset.id);
      if (!ct) return true;
      themeEditor = { ...ct, pick: "bg" };
      app.render({ focus: "#ct-name" });
      return true;
    }
    case "ct-cancel": {
      themeEditor = null;
      app.render();
      return true;
    }
    case "ct-save": {
      const cur = themeEditor || { id: "", name: "My theme", bg: "#0b0b12", surface: "#161622", surface2: "#252538", text: "#ffffff", accent: "#bf80ff" };
      const hexOf = (field, fb) => {
        const raw = String((cur && cur[field]) || "").trim().toLowerCase();
        return /^#[0-9a-f]{6}$/.test(raw) ? raw : fb;
      };
      const nameInp = document.querySelector("#ct-name");
      const next = {
        id: cur.id || `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`,
        name: String((nameInp && nameInp.value) || cur.name || "My theme").trim().replace(/\s+/g, " ").slice(0, 40) || "My theme",
        bg: hexOf("bg", cur.bg),
        surface: hexOf("surface", cur.surface),
        surface2: hexOf("surface2", cur.surface2),
        text: hexOf("text", cur.text),
        accent: hexOf("accent", cur.accent),
      };
      const list = Array.isArray(s.customThemes) ? s.customThemes.slice() : [];
      const at = list.findIndex((x) => x.id === next.id);
      if (at >= 0) list[at] = next;
      else list.push(next);
      s.customThemes = list;
      s.theme = `custom:${next.id}`;
      s.accent = "";
      store.saveSettings();
      themeEditor = null;
      toast(`Theme “${next.name}” saved and applied`);
      app.render({ focus: `[data-act="theme"][data-id="custom:${next.id}"]` });
      return true;
    }
    case "ct-delete": {
      const id = el.dataset.id || "";
      s.customThemes = (s.customThemes || []).filter((x) => x.id !== id);
      if (s.theme === `custom:${id}`) s.theme = "midnight";
      if (themeEditor && themeEditor.id === id) themeEditor = null;
      store.saveSettings();
      toast("Custom theme deleted");
      app.render();
      return true;
    }
    case "accent": {
      s.accent = s.accent === el.dataset.id ? "" : el.dataset.id || "";
      store.saveSettings();
      app.render({ focus: `[data-act="accent"][data-id="${s.accent}"]` });
      return true;
    }
    case "set-toggle": {
      const key = el.dataset.key;
      if (key === "subLang") s.subLang = s.subLang === "off" ? "en" : "off";
      else s[key] = !boolValue(key);
      store.saveSettings();
      if (key === "lowPerf") toast(s.lowPerf ? "Low performance mode on" : "Low performance mode off");
      if (key === "imageLogos" || key === "featured") toast(s[key] ? "On" : "Off", 1200);
      app.render({ focus: `[data-act="set-toggle"][data-key="${key}"]` });
      return true;
    }
    case "edit-home-sections": {
      const panel = document.querySelector(".home-layout-panel");
      if (panel) {
        panel.scrollIntoView({ behavior: "smooth", block: "start" });
        const first = panel.querySelector(".home-toggle");
        if (first) first.focus({ preventScroll: true });
      }
      return true;
    }
    case "set-cycle": {
      const key = el.dataset.key;
      const c = CYCLE_KEYS[key];
      if (!c) return true;
      const i = c.list.indexOf(s[key]);
      s[key] = c.list[(i + 1) % c.list.length];
      store.saveSettings();
      app.render({ focus: `[data-act="set-cycle"][data-key="${key}"]` });
      return true;
    }
    case "set-seg": {
      const key = el.dataset.key;
      const v = el.dataset.value;
      if (!(key in s)) return true;
      s[key] = v;
      store.saveSettings();
      app.render({ focus: `[data-act="set-seg"][data-key="${key}"][data-value="${v}"]` });
      return true;
    }
    case "sub-color": {
      s.subColor = el.dataset.color || "#ffffff";
      store.saveSettings();
      applySubtitleStyle();
      app.render({ focus: `[data-act="sub-color"][data-color="${s.subColor}"]` });
      return true;
    }
    case "reset-substyle": {
      resetSubtitleStyleToDefault();
      toast("Subtitle style reset");
      app.render();
      return true;
    }
    case "save-el-key": {
      const inp = $("#set-el-key");
      s.elevenLabsKey = String((inp && inp.value) || "").trim().slice(0, 200);
      store.saveSettings();
      toast(s.elevenLabsKey ? "ElevenLabs key saved" : "ElevenLabs key removed");
      app.render();
      return true;
    }
    case "home-toggle": {
      const id = el.dataset.id;
      const hidden = new Set(s.homeHidden || []);
      if (hidden.has(id)) hidden.delete(id);
      else hidden.add(id);
      if (hidden.size >= (s.homeSections || []).length) {
        toast("Keep at least one home row visible");
        return true;
      }
      s.homeHidden = Array.from(hidden);
      store.saveSettings();
      app.render({ focus: `[data-act="home-toggle"][data-id="${id}"]` });
      return true;
    }
    case "home-up":
      homeMove(el.dataset.id, -1, app);
      return true;
    case "home-down":
      homeMove(el.dataset.id, 1, app);
      return true;
    case "clear-progress": {
      app.modal.confirm({
        title: "Clear Continue Watching?",
        body: "Unfinished positions are removed from this profile and from connected accounts on the next sync. Watch history stays.",
        okLabel: "Clear Continue Watching",
        danger: true,
        onOk: () => {
          store.clearProgress();
          toast("Continue Watching cleared");
          app.render();
        },
      });
      return true;
    }
    case "clear-history": {
      app.modal.confirm({
        title: "Clear watch history?",
        body: "Every history entry of this profile is removed and deleted from connected accounts on the next sync.",
        okLabel: "Clear history",
        danger: true,
        onOk: () => {
          store.clearHistory();
          toast("Watch history cleared");
          app.render();
        },
      });
      return true;
    }
    case "reset-all": {
      app.modal.confirm({
        title: "Reset everything?",
        body: "Settings go back to defaults and this profile’s bookmarks, Continue Watching and history are cleared. Connected accounts are updated on the next sync.",
        okLabel: "Reset everything",
        danger: true,
        onOk: () => {
          store.clearAll();
          app.render();
          toast("YahStream reset to defaults");
        },
      });
      return true;
    }
    case "export-backup": {
      const text = backupData();
      app.modal.open(
        `<div class="kicker">Backup</div><h2 class="modal-title">Export backup</h2>` +
          `<p class="modal-status">Copy this text or download it as a file. Keep it safe: it holds this profile’s library and your settings, but no passwords or tokens.</p>` +
          `<textarea id="backup-text" class="modal-textarea" rows="9" readonly>${esc(text)}</textarea>` +
          `<div class="modal-actions"><button type="button" class="btn" data-act="upd-close">Close</button><button type="button" class="btn primary" data-act="download-backup">Download JSON</button></div>`,
        { kind: "backup", focus: "#backup-text" }
      );
      return true;
    }
    case "download-backup": {
      const ta = $("#backup-text");
      const text = (ta && ta.value) || backupData();
      const name = `yahstream-backup-${new Date().toISOString().slice(0, 10)}.json`;
      try {
        // Android WebView cannot save blob downloads, so the app bridge writes the file.
        const bridge = window.YahStreamDevice || window.ZStreamDevice;
        if (bridge && typeof bridge.saveBackup === "function") {
          let res = null;
          try {
            res = JSON.parse(bridge.saveBackup(name, text));
          } catch {}
          if (res && res.ok) toast(`Backup saved: ${res.location === "Downloads" ? "Downloads" : res.location}/${res.name}`, 4000);
          else toast("Could not save the file. Copy the text instead.");
          return true;
        }
        const blob = new Blob([text], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = name;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 4000);
        toast("Backup file created");
      } catch {
        toast("Could not create the file. Copy the text instead.");
      }
      return true;
    }
    case "import-backup": {
      app.modal.open(
        `<div class="kicker">Backup</div><h2 class="modal-title">Import backup</h2>` +
          `<p class="modal-status">Paste the text of a YahStream backup. Entries that are missing here are added; newer local entries are kept.</p>` +
          `<textarea id="import-text" class="modal-textarea" rows="9" placeholder="{ &quot;app&quot;: &quot;YahStream&quot;, ... }"></textarea>` +
          `<p class="form-error" id="import-error" role="alert" hidden></p>` +
          `<div class="modal-actions"><button type="button" class="btn" data-act="upd-close">Cancel</button><button type="button" class="btn primary" data-act="do-import">Import</button></div>`,
        { kind: "backup", focus: "#import-text" }
      );
      return true;
    }
    case "do-import": {
      const ta = $("#import-text");
      const err = $("#import-error");
      const res = importBackup(ta ? ta.value : "");
      if (!res.ok) {
        if (err) {
          err.hidden = false;
          err.textContent = res.error;
        }
        return true;
      }
      app.modal.close();
      toast(`Backup imported: ${res.list} bookmarks and ${res.history} history entries checked`);
      app.render();
      return true;
    }
    case "set-update-channel": {
      const next = el.dataset.channel === "experimental" ? "experimental" : "stable";
      if (store.update.channel === next) return true;
      store.update.channel = next;
      store.saveUpdate();
      const u = app.state.updates || (app.state.updates = {});
      u.available = null;
      u.offers = [];
      u.pendingOffers = null;
      u.notifiedKey = "";
      toast(next === "experimental" ? "Experimental updates are on" : "Stable updates are on");
      app.render();
      await checkUpdates(app, { quiet: false });
      return true;
    }
    case "check-updates": {
      await checkUpdates(app, { quiet: false });
      return true;
    }
    case "install-update": {
      const u = app.state.updates || {};
      const want = el.dataset.channel === "experimental" ? "experimental" : el.dataset.channel === "stable" ? "stable" : "";
      const offers = Array.isArray(u.offers) ? u.offers : [];
      const activeChannel = u.activeChannel || (u.available && u.available.channel) || store.update.channel;
      const offer = want ? offers.find((o) => o && o.channel === want) : offers.find((o) => o && o.channel === activeChannel) || offers[0];
      const avail = offer ? offer.manifest : u.available;
      if (!avail) return true;
      u.available = avail;
      u.activeChannel = offer ? offer.channel : avail.channel || store.update.channel;
      const res = startUpdateInstall(avail);
      if (!res.ok) {
        app.modal.open(
          `<div class="kicker">Updates</div><h2 class="modal-title">Updates on Android only</h2><p class="modal-status">${esc(res.error)}</p><div class="modal-actions"><button type="button" class="btn primary" data-act="upd-close">Close</button></div>`,
          { kind: "update", focus: '[data-act="upd-close"]' }
        );
        return true;
      }
      showUpdateProgress({ state: "downloading", progress: 0 }, app);
      return true;
    }
    case "edit-update-source": {
      openUpdateSourceModal(app, false);
      return true;
    }
    case "reset-update-source": {
      store.update.url = "";
      store.saveUpdate();
      toast("Update source set to the GitHub default");
      app.render();
      return true;
    }
    default:
      return false;
  }
}

// ---------------------------------------------------------------------------
// Updates UI
// ---------------------------------------------------------------------------

let updateApp = null;
let updateCheckSeq = 0;
let updatePromptTimer = 0;

function updateBusy(app) {
  try {
    if (app.state.modal) return true;
    if (typeof app.playerOpen === "function" && app.playerOpen()) return true;
  } catch {}
  return false;
}

function updateOfferKey(offers) {
  return (offers || [])
    .map((o) => `${o.channel}:${o.manifest && o.manifest.versionCode}`)
    .sort()
    .join(",");
}

function queueUpdatePrompt(app, delay = 1200) {
  if (updatePromptTimer) clearTimeout(updatePromptTimer);
  updatePromptTimer = setTimeout(() => {
    updatePromptTimer = 0;
    const u = app.state.updates || {};
    if (!u.pendingOffers || !u.pendingOffers.length) return;
    if (updateBusy(app)) {
      queueUpdatePrompt(app, 1500);
      return;
    }
    const offers = u.pendingOffers;
    u.pendingOffers = null;
    showUpdatePrompt(app, offers, { auto: true });
  }, delay);
}

export function initUpdates(app) {
  updateApp = app;
  const cur = app.state.updates && typeof app.state.updates === "object" ? app.state.updates : {};
  app.state.updates = {
    available: cur.available || null,
    offers: Array.isArray(cur.offers) ? cur.offers : [],
    checking: false,
    active: cur.active || null,
    activeChannel: cur.activeChannel || "",
    notifiedCode: Number(cur.notifiedCode) || 0,
    notifiedKey: cur.notifiedKey || "",
    pendingOffers: null,
  };
  setUpdateProgressHandler((ev) => {
    if (updateApp && updateApp.state.modal && updateApp.state.modal.kind === "update" && updateApp.state.modal.progressStage) {
      showUpdateProgress(ev, updateApp);
    }
  });
}

function openUpdateSourceModal(app, fromCheck) {
  const current = store.update.url || "";
  app.modal.open(
    `<div class="kicker">Updates</div><h2 class="modal-title">Update source</h2>` +
      `<p class="modal-status">Updates are checked automatically at launch. The Stable channel uses GitHub releases by default. Set a link here only if you host your own stable update.json (or the folder that holds update.json and YahStream.apk).</p>` +
      `<label class="field"><span class="field-label">Update link</span><input class="field-input" id="update-url-input" type="url" inputmode="url" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="${esc(DEFAULT_UPDATE_URL || "https://example.com/yahstream/update.json")}" value="${esc(current)}"></label>` +
      `<p class="form-error" id="update-source-error" role="alert" hidden></p>` +
      `<div class="modal-actions">${DEFAULT_UPDATE_URL && current ? `<button type="button" class="btn" data-act="upd-source-reset">Use default</button>` : ""}<button type="button" class="btn" data-act="upd-close">Cancel</button><button type="button" class="btn primary" data-act="upd-source-save">Save</button></div>`,
    { kind: "update-source", focus: "#update-url-input" }
  );
  app.state.updates.afterSource = !!fromCheck;
}

function showUpdatePrompt(app, offers, { auto = false } = {}) {
  const list = (offers || []).filter((o) => o && o.manifest);
  if (!list.length) return;
  const u = app.state.updates || (app.state.updates = {});
  if (updatePromptTimer) {
    clearTimeout(updatePromptTimer);
    updatePromptTimer = 0;
  }
  const info = updaterInfo();
  const installed = info.versionName || APP_VERSION;
  const stable = list.find((o) => o.channel === "stable");
  const exp = list.find((o) => o.channel === "experimental");
  const main = stable || exp;
  const m = main.manifest;
  const expM = exp && exp !== main ? exp.manifest : (main.channel === "experimental" ? m : null);
  const isExperimentalMain = main.channel === "experimental";
  const sizeText = m.size > 0 ? `${formatBytes(m.size)} · ` : "";
  const title = isExperimentalMain ? `YahStream ${esc(m.versionName)}` : `YahStream ${esc(m.versionName)} is ready`;
  const kicker = isExperimentalMain ? "Experimental update available" : "Update available";
  const notes = esc(m.notes || "The app will download the update, check it, and open the system installer.");
  const expNote = isExperimentalMain
    ? `<p class="modal-status">This is an experimental build. It can have bugs. You can switch back to Stable in Settings, but the app does not downgrade to an older version.</p>`
    : "";
  const expLine =
    !isExperimentalMain && expM
      ? `<div class="update-banner"><div><b>Experimental build: YahStream ${esc(expM.versionName)}</b><span>${expM.size > 0 ? `${esc(formatBytes(expM.size))} · ` : ""}${esc(expM.notes || "Test new changes before they reach the stable release.")}</span></div><button type="button" class="btn" data-act="upd-install" data-channel="experimental">Install experimental</button></div>`
      : "";
  const primaryLabel = isExperimentalMain ? "Install experimental" : "Install update";
  const laterLabel = isExperimentalMain ? "Not now" : "Later";
  const primaryChannel = isExperimentalMain ? "experimental" : "stable";
  u.available = m;
  u.activeChannel = main.channel;
  u.offers = list;
  u.pendingOffers = null;
  u.notifiedKey = updateOfferKey(list);
  app.modal.open(
    `<div class="kicker">${esc(kicker)}</div><h2 class="modal-title">${title}</h2>` +
      `<p class="modal-status">${esc(sizeText)}You have YahStream ${esc(installed)}. Install the new version here. Your profiles load their bookmarks, Continue Watching and history from your connected accounts after the update.</p>` +
      `<p class="modal-status">${notes}</p>${expNote}${expLine}` +
      `<div class="modal-actions"><button type="button" class="btn" data-act="upd-close">${esc(laterLabel)}</button><button type="button" class="btn primary" data-act="upd-install" data-channel="${primaryChannel}">${esc(primaryLabel)}</button></div>`,
    { kind: "update", focus: `[data-act="upd-install"][data-channel="${primaryChannel}"]` }
  );
  if (app.state.tab === "settings") app.render();
}

export async function checkUpdates(app, { quiet = false, auto = false } = {}) {
  const u = app.state.updates || (app.state.updates = {});
  if (quiet) auto = true;
  if (u.checking) return;
  const info = updaterInfo();
  const channel = store.update.channel === "experimental" ? "experimental" : "stable";
  const source = normalizeUpdateSource(store.updateUrl(channel));
  if (!source) {
    if (!auto) openUpdateSourceModal(app, true);
    return;
  }
  const seq = ++updateCheckSeq;
  u.checking = true;
  if (!auto) {
    app.modal.open(
      `<div class="kicker">Updates</div><h2 class="modal-title">Checking for updates</h2><p class="modal-status">Looking for a newer version on the ${channel === "experimental" ? "Experimental" : "Stable"} channel…</p><div class="modal-actions"><button type="button" class="btn" data-act="upd-close">Cancel</button></div>`,
      {
        kind: "update",
        focus: '[data-act="upd-close"]',
        busy: true,
        onClose: () => {
          // Cancel or Back closes this check; no late result may open after that.
          if (seq === updateCheckSeq) {
            updateCheckSeq++;
            u.checking = false;
            if (app.state.tab === "settings") app.render();
          }
        },
      }
    );
  }
  if (app.state.tab === "settings") app.render();
  let mainRes;
  let expRes = null;
  try {
    if (channel === "stable") {
      const results = await Promise.all([
        fetchUpdateManifest("stable").catch((e) => ({ ok: false, error: String((e && e.message) || e || "Network error") })),
        fetchUpdateManifest("experimental").catch(() => ({ ok: false })),
      ]);
      mainRes = results[0];
      expRes = results[1];
    } else {
      mainRes = await fetchUpdateManifest("experimental").catch((e) => ({ ok: false, error: String((e && e.message) || e || "Network error") }));
    }
  } catch (e) {
    mainRes = { ok: false, error: String((e && e.message) || e || "Network error") };
  }
  if (seq !== updateCheckSeq) return;
  u.checking = false;
  const offers = [];
  const addOffer = (res, fallbackChannel) => {
    if (!res || !res.ok || res.upToDate || !res.manifest) return;
    const m = res.manifest;
    const ch = m.channel === "experimental" ? "experimental" : m.channel === "stable" ? "stable" : fallbackChannel;
    if (offers.some((o) => o.channel === ch && o.manifest.versionCode === m.versionCode)) return;
    offers.push({ channel: ch, manifest: m });
  };
  addOffer(mainRes, channel);
  if (channel === "stable") addOffer(expRes, "experimental");
  offers.sort((a, b) => (a.channel === "stable" ? 0 : 1) - (b.channel === "stable" ? 0 : 1));
  if (!offers.length) {
    if (!mainRes || !mainRes.ok) {
      if (auto) {
        if (app.state.tab === "settings") app.render();
        return;
      }
      app.modal.open(
        `<div class="kicker">Updates</div><h2 class="modal-title">Could not check for updates</h2><p class="modal-status">${esc((mainRes && mainRes.error) || "Network error")}</p><p class="modal-status">Updates are checked by themselves, so try again when the device is online. You can also change the update link.</p>` +
          `<div class="modal-actions"><button type="button" class="btn" data-act="upd-source">Update source</button><button type="button" class="btn" data-act="upd-close">Close</button><button type="button" class="btn primary" data-act="upd-retry">Try again</button></div>`,
        { kind: "update", focus: '[data-act="upd-retry"]' }
      );
      if (app.state.tab === "settings") app.render();
      return;
    }
    u.available = null;
    u.offers = [];
    if (auto) {
      if (app.state.tab === "settings") app.render();
      return;
    }
    app.modal.open(
      `<div class="kicker">Updates</div><h2 class="modal-title">YahStream is up to date</h2><p class="modal-status">You have the newest version on the ${channel === "experimental" ? "Experimental" : "Stable"} channel: YahStream ${esc(info.versionName || APP_VERSION)}.</p><div class="modal-actions"><button type="button" class="btn primary" data-act="upd-close">Close</button></div>`,
      { kind: "update", focus: '[data-act="upd-close"]' }
    );
    return;
  }
  u.offers = offers;
  u.available = offers[0].manifest;
  store.update.seenCode = offers[0].manifest.versionCode;
  store.saveUpdate();
  if (app.state.tab === "settings") app.render();
  const key = updateOfferKey(offers);
  if (auto) {
    if (u.notifiedKey === key) return;
    u.notifiedKey = key;
    u.notifiedCode = offers[0].manifest.versionCode;
    if (updateBusy(app)) {
      u.pendingOffers = offers;
      queueUpdatePrompt(app, 1200);
      return;
    }
    showUpdatePrompt(app, offers, { auto: true });
    return;
  }
  showUpdatePrompt(app, offers, { auto: false });
}

export function showUpdateProgress(ev = {}, app = updateApp) {
  if (!app) return;
  const u = app.state.updates || {};
  const act = u.available || {};
  const stage = String(ev.state || "downloading");
  const name = act.versionName ? `YahStream ${act.versionName}` : "the update";
  const pct = Math.max(0, Math.min(100, Number(ev.progress) || 0));
  let title = "Updating YahStream";
  let status = ev.message || "Downloading the update…";
  let bar = "";
  let actions = "";
  let focus = "";
  if (stage === "downloading") {
    status = act.size > 0 ? `Downloading ${name}… ${Math.round(pct)}% (${formatBytes((act.size * pct) / 100) || "0 KB"} of ${formatBytes(act.size)})` : `Downloading ${name}…${pct > 0 ? ` ${Math.round(pct)}%` : ""}`;
    bar = `<div class="update-progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(pct)}"><i id="update-bar-fill" style="width:${Math.max(2, pct)}%"></i></div>`;
    actions = `<button type="button" class="btn" data-act="upd-close">Cancel</button>`;
  } else if (stage === "verifying") {
    status = ev.message || "Checking the update file…";
    bar = `<div class="update-progress"><i id="update-bar-fill" style="width:100%"></i></div>`;
    actions = `<button type="button" class="btn" data-act="upd-close">Cancel</button>`;
  } else if (stage === "permission") {
    title = "Allow installs";
    status = ev.message || "Allow YahStream to install apps in the settings that opened. Then come back and press Try again.";
    actions = `<button type="button" class="btn" data-act="upd-close">Cancel</button><button type="button" class="btn primary" data-act="upd-install">Try again</button>`;
    focus = '[data-act="upd-install"]';
  } else if (stage === "installing") {
    title = "Finish the update";
    status = ev.message || "Confirm the update on your screen to finish.";
    bar = `<div class="update-progress"><i style="width:100%"></i></div>`;
    actions = `<button type="button" class="btn" data-act="upd-close">Close</button>`;
  } else if (stage === "success") {
    title = "Update installed";
    status = ev.message || "Update installed. Open YahStream again to use the new version.";
    actions = `<button type="button" class="btn" data-act="upd-close">Close</button><button type="button" class="btn primary" data-act="upd-restart">Restart YahStream</button>`;
    focus = '[data-act="upd-restart"]';
  } else if (stage === "cancelled") {
    title = "Update cancelled";
    status = "The update stopped. Nothing changed.";
    actions = `<button type="button" class="btn primary" data-act="upd-close">Close</button>`;
    focus = '[data-act="upd-close"]';
  } else {
    title = "Update failed";
    status = ev.message || "The update could not be installed. Try again.";
    actions = `<button type="button" class="btn" data-act="upd-close">Close</button><button type="button" class="btn primary" data-act="upd-install">Try again</button>`;
    focus = '[data-act="upd-install"]';
  }
  const m = app.state.modal;
  const same = m && m.kind === "update" && m.progressStage === stage && (stage === "downloading" || stage === "verifying");
  if (same) {
    const st = $("#update-status");
    if (st) st.textContent = status;
    const fill = $("#update-bar-fill");
    if (fill) fill.style.width = `${Math.max(2, pct)}%`;
    const barEl = $(".update-progress");
    if (barEl) barEl.setAttribute("aria-valuenow", String(Math.round(pct)));
    return;
  }
  app.modal.open(
    `<div class="kicker">Updates</div><h2 class="modal-title">${esc(title)}</h2><p class="modal-status" id="update-status">${esc(status)}</p>${bar}<div class="modal-actions">${actions}</div>`,
    { kind: "update", focus, progressStage: stage, busy: stage === "downloading" || stage === "verifying" }
  );
}

// ---------------------------------------------------------------------------
// Live TV (MeowTV)
// ---------------------------------------------------------------------------

function normalizeChannels(data) {
  const arr = Array.isArray(data) ? data : (data && (data.channels || data.items || data.results || data.data || data.list)) || [];
  const list = Array.isArray(arr) ? arr : [];
  return list
    .map((c) => {
      if (typeof c === "string") return { name: c, title: c, group: "", logo: "" };
      if (!c || typeof c !== "object") return null;
      const name = String(c.name || c.id || c.slug || c.channel || c.key || "").trim();
      if (!name) return null;
      return {
        name,
        title: String(c.title || c.displayName || c.tvgName || c.tvg_name || c.name || name),
        group: String(c.group || c.category || c.country || c.region || "").trim(),
        logo: String(c.logo || c.logoUrl || c.logo_url || c.icon || c.image || c.tvgLogo || c.tvg_logo || ""),
      };
    })
    .filter(Boolean);
}

export function renderLive(app) {
  const lv = app.state.live || (app.state.live = { started: false, loading: false, error: "", channels: [], q: "", group: "All" });
  if (!lv.started) {
    lv.started = true;
    lv.loading = true;
    loadLive(app);
  }
  let body = "";
  if (lv.loading) {
    body = `<div class="state-card"><div class="spinner"></div><p>Loading live channels from MeowTV…</p></div>`;
  } else if (lv.error) {
    body = `<div class="state-card"><div class="state-ico">${icon("tv")}</div><h3>Live TV is not answering</h3><p>${esc(lv.error)}</p><p class="state-note">MeowTV’s live channel list comes from its own servers (zlive). When the list is up, channels play here with the same player as movies and TV.</p><div class="row-actions"><button type="button" class="btn primary" data-act="live-retry">${icon("refresh")} Try again</button></div></div>`;
  } else if (!lv.channels.length) {
    body = `<div class="state-card"><div class="state-ico">${icon("tv")}</div><h3>No live channels right now</h3><p>MeowTV returned an empty channel list. Try again in a moment.</p><div class="row-actions"><button type="button" class="btn primary" data-act="live-retry">${icon("refresh")} Try again</button></div></div>`;
  } else {
    const groups = Array.from(new Set(lv.channels.map((c) => c.group).filter(Boolean))).slice(0, 10);
    const q = lv.q.trim().toLowerCase();
    const list = lv.channels.filter((c) => (lv.group === "All" || c.group === lv.group) && (!q || c.title.toLowerCase().includes(q) || c.name.toLowerCase().includes(q)));
    body =
      `<div class="live-tools"><input id="live-q" class="search-input small" type="search" aria-label="Search channels" placeholder="Search channels" value="${esc(lv.q)}" autocomplete="off"><button type="button" class="btn small" data-act="live-retry">${icon("refresh")} Refresh</button></div>` +
      (groups.length
        ? `<div class="chips">` +
          ["All", ...groups].map((g) => `<button type="button" class="chip${lv.group === g ? " active" : ""}" data-act="live-group" data-group="${esc(g)}">${esc(g)}</button>`).join("") +
          `</div>`
        : "") +
      `<div class="live-grid">` +
      list
        .map((c) => {
          const nm = c.title || c.name;
          return (
            `<button type="button" class="live-card" data-act="live-play" data-name="${esc(c.name)}" data-title="${esc(nm)}">` +
            `<span class="live-logo">${c.logo ? `<img src="${esc(c.logo)}" alt="" loading="lazy" onerror="this.style.display='none'">` : `<span class="live-ph">${esc(nm.charAt(0).toUpperCase())}</span>`}</span>` +
            `<span class="live-meta"><span class="live-name">${esc(nm)}</span><span class="live-sub">${c.group ? esc(c.group) + " · " : ""}Live</span></span><span class="live-dot" aria-hidden="true"></span></button>`
          );
        })
        .join("") +
      `</div>` +
      (list.length ? "" : `<p class="panel-note">No channel matches your search.</p>`);
  }
  return (
    `<section class="view page live-view">` +
    `<div class="page-head"><h1 class="page-title">Live TV</h1><p class="page-lead">Live channels from MeowTV, played with the YahStream player.</p></div>` +
    body +
    `<div class="footer-space"></div></section>`
  );
}

async function loadLive(app) {
  const lv = app.state.live;
  lv.loading = true;
  lv.error = "";
  if (app.state.tab === "live") app.render();
  try {
    const data = await httpJson("https://api.meowtv.ru/livetv/channels", { headers: { accept: "application/json" } });
    lv.channels = normalizeChannels(data);
    lv.loading = false;
    lv.error = "";
  } catch (e) {
    lv.loading = false;
    lv.channels = [];
    lv.error = `MeowTV’s live channel list did not load (${(e && e.message) || "network error"}). The service answered with an error when the app asked for channels.`;
  }
  if (app.state.tab === "live") app.render({ focus: '[data-act="live-play"]' });
}

function findStreamUrl(obj, depth = 0) {
  if (!obj || depth > 6) return "";
  if (typeof obj === "string") return /^https?:\/\//i.test(obj) && /\.m3u8|\.mpd|\.ts($|\?)|\.mp4|\/live\/|\/stream\//i.test(obj) ? obj : "";
  if (Array.isArray(obj)) {
    for (const x of obj) {
      const u = findStreamUrl(x, depth + 1);
      if (u) return u;
    }
    return "";
  }
  for (const k of ["url", "streamUrl", "stream_url", "hls", "hlsUrl", "hls_url", "m3u8", "link", "file", "manifest"]) {
    const v = obj[k];
    if (typeof v === "string" && /^https?:\/\//i.test(v)) return v;
  }
  for (const k of ["stream", "streams", "sources", "servers", "data", "result", "results", "qualities", "items", "playlist", "playback"]) {
    const u = findStreamUrl(obj[k], depth + 1);
    if (u) return u;
  }
  return "";
}

// MeowTV live TV, the same flow as the /live/:id page on meowtv.ru:
//   GET /livetv/channels            -> channel list
//   GET /livetv/channels/{name}     -> { streams: [{ index, quality, vip }] }
//   GET /livetv/stream/{name}?stream={index} -> { quality, m3u8 }
const LIVE_API = "https://api.meowtv.ru";

function liveStreamsOf(data) {
  const raw = data && (data.streams || (data.channel && data.channel.streams) || (data.data && data.data.streams));
  const list = Array.isArray(raw) ? raw : [];
  const seen = new Set();
  const out = [];
  for (const s of list) {
    const index = Number(s && ((s.index != null ? s.index : (s.id != null ? s.id : s.stream))));
    if (!Number.isFinite(index) || index < 0 || seen.has(index)) continue;
    seen.add(index);
    const label = s && (s.quality || s.name || s.label);
    out.push({ index, quality: String(label || `Stream ${index + 1}`), vip: !!(s && (s.vip || s.isVip)) });
  }
  out.sort((a, b) => a.index - b.index);
  return out;
}

async function fetchLiveChannel(name) {
  const data = await httpJson(`${LIVE_API}/livetv/channels/${encodeURIComponent(name)}`, { headers: { accept: "application/json" } });
  return { streams: liveStreamsOf(data) };
}

async function fetchLiveStreamUrl(name, index) {
  const data = await httpJson(`${LIVE_API}/livetv/stream/${encodeURIComponent(name)}?stream=${encodeURIComponent(index)}`, { headers: { accept: "application/json" } });
  const url = findStreamUrl(data);
  if (!url) throw new Error("MeowTV did not return a playable stream link.");
  return { url, quality: (data && data.quality) || "" };
}

function liveTuneHtml(title, text) {
  return `<div class="kicker">Live TV</div><h2 class="modal-title">Tuning ${esc(title)}…</h2><p class="modal-status" id="live-tune-status">${esc(text)}</p><div class="modal-actions"><button type="button" class="btn" data-act="upd-close">Cancel</button></div>`;
}

function liveFailModal(app, name, title, text) {
  app.modal.open(
    `<div class="kicker">Live TV</div><h2 class="modal-title">Could not open ${esc(title)}</h2><p class="modal-status">${esc(text)}</p><div class="modal-actions"><button type="button" class="btn" data-act="upd-close">Close</button><button type="button" class="btn primary" data-act="live-play-retry" data-name="${esc(name)}" data-title="${esc(title)}">${icon("refresh")} Try again</button></div>`,
    { kind: "live", focus: '[data-act="live-play-retry"]' }
  );
}

/** Ask the channel for its stream list, show a quality picker, or start the only stream. */
async function liveResolveAndOpen(app, name, title) {
  const lv = app.state.live || (app.state.live = {});
  app.modal.open(liveTuneHtml(title, "Asking MeowTV for the live servers of this channel."), { kind: "live", focus: '[data-act="upd-close"]' });
  let info;
  try {
    info = await fetchLiveChannel(name);
  } catch (e) {
    if (app.state.modal && app.state.modal.kind === "live") liveFailModal(app, name, title, `MeowTV’s channel details did not load (${(e && e.message) || "network error"}).`);
    return;
  }
  if (!app.state.modal || app.state.modal.kind !== "live") return; // the user cancelled
  const streams = info.streams.length ? info.streams : [{ index: 0, quality: "Auto", vip: false }];
  lv.serverOrder = streams.map((s) => s.index);
  if (streams.length > 1) {
    app.modal.open(
      `<div class="kicker">Live TV</div><h2 class="modal-title">${esc(title)}</h2><p class="modal-status">Pick a stream or server. If one does not play, the app tries the next one for you.</p>` +
        `<div class="sheet-list live-servers">` +
        streams
          .map(
            (s) =>
              `<button type="button" class="sheet-item" data-act="live-stream" data-name="${esc(name)}" data-title="${esc(title)}" data-index="${s.index}">` +
              `<span class="sheet-main"><b>${esc(s.quality)}</b><em>Stream ${s.index + 1}${s.vip ? " · VIP" : ""}</em></span><span class="sheet-side">${icon(s.vip ? "star" : "play")}</span></button>`
          )
          .join("") +
        `</div><div class="modal-actions"><button type="button" class="btn" data-act="upd-close">Cancel</button></div>`,
      { kind: "live", focus: '[data-act="live-stream"]' }
    );
    return;
  }
  await livePlayStream(app, { name, title, index: streams[0].index, order: lv.serverOrder });
}

/** Try one stream index, then the other servers of the channel, before giving up. */
async function livePlayStream(app, { name, title, index, order }) {
  const first = Number(index) || 0;
  const list = Array.isArray(order) && order.length ? order.map(Number) : [first];
  const candidates = [first, ...list.filter((x) => Number.isFinite(x) && x !== first)];
  app.modal.open(liveTuneHtml(title, candidates.length > 1 ? `Trying stream ${first + 1} of ${candidates.length}.` : "Asking MeowTV for the stream link."), { kind: "live", focus: '[data-act="upd-close"]' });
  const tried = [];
  for (let i = 0; i < candidates.length; i++) {
    if (!app.state.modal || app.state.modal.kind !== "live") return; // the user cancelled
    const idx = candidates[i];
    const st = document.getElementById("live-tune-status");
    if (st) st.textContent = candidates.length > 1 ? `Trying stream ${idx + 1} (${i + 1} of ${candidates.length})…` : "Asking MeowTV for the stream link…";
    try {
      const res = await fetchLiveStreamUrl(name, idx);
      if (!app.state.modal || app.state.modal.kind !== "live") return; // the user cancelled
      app.modal.close();
      app.openLive({ name, title, url: res.url });
      return;
    } catch (e) {
      tried.push({ index: idx, error: (e && e.message) || "No stream link" });
    }
  }
  if (!app.state.modal || app.state.modal.kind !== "live") return;
  const rows = tried.map((t) => `<div class="find-row err"><span class="find-dot"></span><span class="find-name">Stream ${t.index + 1}</span><span class="find-state">${esc(t.error)}</span></div>`).join("");
  app.modal.open(
    `<div class="kicker">Live TV</div><h2 class="modal-title">Could not open ${esc(title)}</h2><p class="modal-status">MeowTV answered, but no stream link worked for this channel. It may be off air, or the upstream service is down.</p>` +
      (rows ? `<div class="find-list">${rows}</div>` : "") +
      `<div class="modal-actions"><button type="button" class="btn" data-act="upd-close">Close</button><button type="button" class="btn primary" data-act="live-play-retry" data-name="${esc(name)}" data-title="${esc(title)}">${icon("refresh")} Try again</button></div>`,
    { kind: "live", focus: '[data-act="live-play-retry"]' }
  );
}

export async function handleLiveAction(act, el, app) {
  const lv = app.state.live;
  switch (act) {
    case "live-retry": {
      lv.started = true;
      loadLive(app);
      return true;
    }
    case "live-group": {
      lv.group = el.dataset.group || "All";
      app.render({ focus: `[data-act="live-group"][data-group="${lv.group}"]` });
      return true;
    }
    case "live-play": {
      const name = el.dataset.name;
      const title = el.dataset.title || name;
      if (!name) return true;
      await liveResolveAndOpen(app, name, title);
      return true;
    }
    case "live-stream": {
      const name = el.dataset.name;
      const title = el.dataset.title || name;
      const index = Number(el.dataset.index) || 0;
      const order = Array.isArray(lv.serverOrder) && lv.serverOrder.length ? [index, ...lv.serverOrder.filter((x) => x !== index)] : [index];
      await livePlayStream(app, { name, title, index, order });
      return true;
    }
    case "live-play-retry": {
      await liveResolveAndOpen(app, el.dataset.name, el.dataset.title || el.dataset.name);
      return true;
    }
    default:
      return false;
  }
}

// ---------------------------------------------------------------------------
// Modal actions (updates + shared)
// ---------------------------------------------------------------------------

export async function handleModalAction(act, el, app) {
  const u = app.state.updates || {};
  switch (act) {
    case "upd-close": {
      const m = app.state.modal;
      if (m && m.kind === "update" && m.busy) {
        try {
          const b = window.YahStreamUpdater || window.ZStreamUpdater;
          b && b.cancel && b.cancel();
        } catch {}
      }
      app.modal.close();
      if (app.state.tab === "settings") app.render();
      return true;
    }
    case "upd-install": {
      const want = el.dataset.channel === "experimental" ? "experimental" : el.dataset.channel === "stable" ? "stable" : "";
      const offers = Array.isArray(u.offers) ? u.offers : [];
      const activeChannel = u.activeChannel || (u.available && u.available.channel) || store.update.channel;
      const offer = want ? offers.find((o) => o && o.channel === want) : offers.find((o) => o && o.channel === activeChannel) || offers[0];
      const avail = offer ? offer.manifest : u.available;
      if (!avail) {
        app.modal.close();
        return true;
      }
      u.available = avail;
      u.activeChannel = offer ? offer.channel : avail.channel || store.update.channel;
      const res = startUpdateInstall(avail);
      if (!res.ok) {
        app.modal.open(
          `<div class="kicker">Updates</div><h2 class="modal-title">Updates on Android only</h2><p class="modal-status">${esc(res.error)}</p><div class="modal-actions"><button type="button" class="btn primary" data-act="upd-close">Close</button></div>`,
          { kind: "update", focus: '[data-act="upd-close"]' }
        );
        return true;
      }
      showUpdateProgress({ state: "downloading", progress: 0 }, app);
      return true;
    }
    case "upd-restart": {
      try {
        const b = window.YahStreamUpdater || window.ZStreamUpdater;
        if (b && b.restart) {
          b.restart();
          return true;
        }
      } catch {}
      app.modal.close();
      toast("Close and open YahStream again to use the new version.");
      return true;
    }
    case "upd-retry": {
      await checkUpdates(app, { quiet: false });
      return true;
    }
    case "upd-source": {
      openUpdateSourceModal(app, false);
      return true;
    }
    case "upd-source-save": {
      const inp = $("#update-url-input");
      const err = $("#update-source-error");
      const norm = normalizeUpdateSource(inp ? inp.value : "");
      if (!norm) {
        if (err) {
          err.hidden = false;
          err.textContent = "Enter a web address that starts with http:// or https://.";
        }
        if (inp) inp.focus();
        return true;
      }
      store.update.url = norm;
      store.saveUpdate();
      const again = !!u.afterSource;
      u.afterSource = false;
      app.modal.close();
      toast("Update source saved");
      if (again) await checkUpdates(app, { quiet: false });
      else if (app.state.tab === "settings") app.render();
      return true;
    }
    case "upd-source-reset": {
      store.update.url = "";
      store.saveUpdate();
      app.modal.close();
      toast("Update source set to the GitHub default");
      if (app.state.tab === "settings") app.render();
      return true;
    }
    default:
      return false;
  }
}
