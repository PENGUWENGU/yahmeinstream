// Player sheets in the classic YahStream style: deep indigo bottom sheets with a
// back arrow, title, optional Reset pill, list of rows and a wide Close pill.
// Every sheet is built as HTML + a list of click handlers (row index) + a wire
// function for sliders and inline inputs.
import {
  store,
  esc,
  icon,
  toast,
  DEFAULT_SETTINGS,
  optionName,
  applySubtitleStyle,
  UPSCALER_MODES,
  SPATIAL_MODES,
  QUALITY_PREFS,
  SPEED_STEPS,
  SUB_FONTS,
  FILL_MODES,
  SITE_NAMES,
  fmtTime,
  isFireTv,
} from "./core.js";
import { normLang, langName, isSdhSubtitle, pickAnimeSubtitles } from "./subtitles.js";
import { syncLabel } from "./subsync.js";
import { makeCode } from "./watchparty.js";

const QUALITY_ROWS = [
  { id: "2160", label: "4K", min: 1800 },
  { id: "1080", label: "1080p", min: 1000 },
  { id: "720", label: "720p", min: 650 },
  { id: "480", label: "480p", min: 420 },
  { id: "360", label: "360p", min: 0 },
];

function check() {
  return `<span class="row-check" aria-hidden="true">${icon("check")}</span>`;
}

function chevron() {
  return `<span class="row-chevron" aria-hidden="true">${icon("next")}</span>`;
}

class Builder {
  constructor(player) {
    this.p = player;
    this.parts = [];
    this.handlers = [];
    this.ranges = [];
    this.reset = null;
    this.split = null; // optional (before, after) html around list items
  }

  add({ html, active = false, cls = "", disabled = false, onSelect = null, keep = false }) {
    const idx = this.handlers.length;
    this.handlers.push(onSelect);
    this.parts.push(
      `<button type="button" class="sheet-item${active ? " active" : ""}${cls ? " " + cls : ""}" data-idx="${idx}"${disabled ? " disabled" : ""} data-keep="${keep ? "1" : ""}">${html}</button>`
    );
    return idx;
  }

  raw(html) {
    this.parts.push(html);
  }

  group(label) {
    this.parts.push(`<div class="sheet-group">${label}</div>`);
  }

  note(text) {
    this.parts.push(`<p class="sheet-note">${text}</p>`);
  }

  /** Rebuild the open sheet, keeping focus on handler `idx`. */
  rerender(idx) {
    this.p.openSheet(this.p.sheetOpen, { focusIdx: idx, keepScroll: true });
  }

  toggle({ label, desc = "", on, onChange }) {
    const idx = this.add({
      html: `<span class="row-text"><span class="row-label">${esc(label)}</span>${desc ? `<span class="row-desc">${esc(desc)}</span>` : ""}</span><span class="switch${on ? " on" : ""}" aria-hidden="true"><i></i></span>`,
      onSelect: () => {
        onChange(!on);
        this.rerender(idx);
      },
    });
    return idx;
  }

  choice({ label, sub = "", active, onSelect, disabled = false, cls = "", iconHtml = "" }) {
    return this.add({
      active,
      disabled,
      cls: "row-choice " + cls,
      html: `<span class="row-main">${iconHtml}${sub ? `<span class="row-text"><span class="row-label">${esc(label)}</span><span class="row-desc">${esc(sub)}</span></span>` : `<span class="row-label">${esc(label)}</span>`}</span>${active ? check() : ""}`,
      onSelect,
    });
  }

  segmented({ options, value, onChange, cls = "" }) {
    let html = `<div class="seg ${cls}">`;
    const idxs = [];
    for (const o of options) {
      const idx = this.handlers.length;
      idxs.push(idx);
      this.handlers.push(() => {
        if (value === o.id) return;
        onChange(o.id);
        this.rerender(idx);
      });
      html += `<button type="button" class="seg-btn sheet-item${value === o.id ? " active" : ""}" data-idx="${idx}">${esc(o.label || o.name)}</button>`;
    }
    html += "</div>";
    this.raw(html);
    return idxs;
  }

  /**
   * Slider block. `onInput(v)` runs live (no rebuild); the shown value text is
   * refreshed by fmt(). Optional stepper buttons and exact-value button.
   */
  slider({ label, value, min, max, step, fmt, onInput, note = "", stepper = 0, iconName = "", exact = null, disabled = false, noteKey = "" }) {
    const ri = this.ranges.length;
    this.ranges.push({ onInput, fmt });
    const v = Math.max(min, Math.min(max, Number(value)));
    let line = `<div class="slider-line">`;
    if (iconName) line += `<span class="slider-ico" aria-hidden="true">${icon(iconName)}</span>`;
    line += `<input type="range" class="sheet-range" data-range="${ri}" min="${min}" max="${max}" step="${step}" value="${v}" aria-label="${esc(label)}"${disabled ? " disabled" : ""}>`;
    if (stepper) {
      line +=
        `<span class="stepper"><button type="button" class="step-btn" data-step="${-stepper}" data-range="${ri}" aria-label="Less">‹</button>` +
        `<span class="step-val" data-val="${ri}">${esc(fmt(v))}</span>` +
        `<button type="button" class="step-btn" data-step="${stepper}" data-range="${ri}" aria-label="More">›</button></span>`;
    }
    line += `</div>`;
    const valButton = exact
      ? `<button type="button" class="val-btn" data-exact="${ri}" title="Tap to type an exact value">${esc(fmt(v))}</button>`
      : `<span class="val-text" data-val="${ri}">${esc(fmt(v))}</span>`;
    this.raw(
      `<div class="sheet-block${disabled ? " is-disabled" : ""}">` +
        `<div class="row-head"><span class="row-label">${esc(label)}</span>${valButton}</div>` +
        line +
        (note ? `<p class="block-note"${noteKey ? ` data-note="${noteKey}"` : ""}>${note}</p>` : "") +
        `</div>`
    );
    if (exact) {
      const ex = exact;
      this._exact = this._exact || [];
      this._exact.push({ ri, min, max, step, fmt, label, onInput, suffix: ex.suffix || "" });
    }
    return ri;
  }

  done(title, opts = {}) {
    this.reset = opts.reset || null;
    const html = this.parts.join("");
    const ranges = this.ranges;
    const exactList = this._exact || [];
    const wire = (listEl) => {
      listEl.querySelectorAll(".sheet-range").forEach((r) => {
        const idx = Number(r.dataset.range);
        const rng = ranges[idx];
        if (!rng) return;
        const refresh = () => {
          const val = Number(r.value);
          const txt = rng.fmt(val);
          listEl.querySelectorAll(`[data-val="${idx}"]`).forEach((el) => (el.textContent = txt));
        };
        r.addEventListener("input", () => {
          refresh();
          rng.onInput(Number(r.value));
        });
        r.addEventListener("change", () => rng.onInput(Number(r.value), true));
      });
      listEl.querySelectorAll(".step-btn").forEach((b) => {
        b.addEventListener("click", (e) => {
          e.preventDefault();
          const r = listEl.querySelector(`.sheet-range[data-range="${b.dataset.range}"]`);
          if (!r) return;
          const step = Number(b.dataset.step) || 1;
          const next = Math.max(Number(r.min), Math.min(Number(r.max), Number(r.value) + step));
          r.value = String(next);
          r.dispatchEvent(new Event("input", { bubbles: true }));
          r.dispatchEvent(new Event("change", { bubbles: true }));
        });
      });
      listEl.querySelectorAll("[data-exact]").forEach((b) => {
        b.addEventListener("click", (e) => {
          e.preventDefault();
          const ex = exactList[Number(b.dataset.exact)];
          if (!ex || typeof this.p.promptNumber !== "function") return;
          const r = listEl.querySelector(`.sheet-range[data-range="${ex.ri}"]`);
          const cur = r ? Number(r.value) : ex.min;
          this.p.promptNumber(
            { title: ex.label, value: cur, min: ex.min, max: ex.max, suffix: ex.suffix || "%", note: `Type any value from ${ex.min} to ${ex.max}.` },
            (val) => {
              if (!r) return;
              r.value = String(val);
              r.dispatchEvent(new Event("input", { bubbles: true }));
              r.dispatchEvent(new Event("change", { bubbles: true }));
            }
          );
        });
      });
    };
    return { title, html, handlers: this.handlers, reset: this.reset, wire };
  }
}

// ---------------------------------------------------------------------------
// Sheet helpers
// ---------------------------------------------------------------------------

function saveSettings(player) {
  store.saveSettings();
  applySubtitleStyle();
}

function reopen(player, idx) {
  player.openSheet(player.sheetOpen, { focusIdx: idx, keepScroll: true });
}

function subStyleDefaults(player) {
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
  saveSettings(player);
  player._applyNativeSubs && player._applyNativeSubs(true);
  toast("Subtitle style reset");
}

function sourceName(st, sec) {
  let name = "";
  if (st.source === "miruro") name = st.serverName || st.provider || sec.name;
  else if (st.source === "meowtv") {
    const parts = String(st.provider || "").split("·");
    name = parts[parts.length - 1].trim() || st.label || sec.name;
  } else if (st.source === "catflix") name = st.provider || sec.name;
  else name = st.serverName || st.server || st.provider || sec.name;
  return String(name || sec.name).trim() || sec.name;
}

function streamTitle(st, name) {
  const bits = [];
  if (st.source === "miruro") {
    bits.push(st.audioLabel || "", st.quality || "");
  } else if (st.source === "meowtv" || st.source === "catflix") {
    bits.push(st.audioLabel || st.label || "Stream", st.quality || "");
  } else {
    bits.push(st.audioLabel || st.label || "Stream", st.quality || "");
  }
  const main = bits.filter(Boolean).join(" · ") || "Stream";
  let sub = "";
  if (st.kind === "hls") sub = "HLS";
  if (st.format && String(st.format).toUpperCase() !== sub) sub = sub ? `${sub}` : String(st.format).toUpperCase();
  return { main, sub };
}

// ---------------------------------------------------------------------------
// Individual sheets
// ---------------------------------------------------------------------------

function sheetMore(player) {
  const b = new Builder(player);
  const s = store.settings;
  const child = (label, value, target, grp, iconName) => {
    if (grp) b.group(grp);
    const idx = b.add({
      cls: "row-nav",
      html: `${iconName ? `<span class="row-ico">${icon(iconName)}</span>` : ""}<span class="row-text"><span class="row-label">${esc(label)}</span><span class="row-desc">${esc(value)}</span></span>${chevron()}`,
      onSelect: () => {
        player._sheetParent = "more";
        player._sheetParentIdx = idx;
        player.openSheet(target);
      },
    });
    return idx;
  };
  const item = player.ctx && player.ctx.item;
  if (item && item.key) {
    const saved = store.inMyList(item.key);
    b.group("My List");
    const bookmarkIdx = b.add({
      cls: "row-nav",
      html: `<span class="row-ico">${icon("bookmark")}</span><span class="row-text"><span class="row-label">${saved ? "In Bookmarks" : "Add to Bookmarks"}</span><span class="row-desc">${saved ? "Tap to remove it from bookmarks and connected accounts" : "Save it to bookmarks and connected accounts"}</span></span>${saved ? check() : ""}`,
      onSelect: () => {
        player._toggleBookmark();
        reopen(player, bookmarkIdx);
      },
    });
  }
  const speed = Number(s.speed) || 1;
  child("Playback speed", speed === 1 ? "Normal (1×)" : `${speed}×`, "speed", "Playback", "speed");
  child("Preferred quality", optionName(QUALITY_PREFS, s.qualityPref), "quality", "", "hd");
  child("Video settings", "Fill, brightness, volume boost, autoplay", "video", "", "film");
  child("Custom subtitles", "Delay, size, blur and font", "customsubs", "Subtitles", "cc");
  child("Upscaler", s.upscaler === "off" ? "Off" : optionName(UPSCALER_MODES, s.upscaler), "upscaler", "Picture and sound", "wand");
  child("Spatial audio", s.spatial === "off" ? "Off" : optionName(SPATIAL_MODES, s.spatial), "spatial", "", "headphones");
  child("Watch Party", player._party ? `In party ${player._party.code}` : "Watch together", "watchparty", "Together", "party");
  const siteCount = ((player.result && player.result.sections) || []).length;
  child("Sources", `${siteCount} site${siteCount === 1 ? "" : "s"} checked`, "sources", "", "layers");
  return b.done("Player settings");
}

/**
 * One source group in the Sources sheet. Sources with a colored state
 * (Catflix) get a faint green (working) or faint red (not working) row.
 */
function addSourceGroup(player, b, sec, cur, name, status, list, reopen) {
  const colored = !!status;
  const working = colored ? !!status.ok : true;
  const count = list.length;
  const gid = `${sec.id}|${name}`;
  const activeHere = list.some(({ st, i }) => cur && cur.section === sec && cur.index === i);
  const open = working && count > 1 && player._srcOpen.has(gid);
  const stateText = working ? `${count} stream${count === 1 ? "" : "s"}` : "Not working";
  const desc = !working && status && status.error ? status.error : "";
  const meta =
    `<span class="row-state">${esc(stateText)}</span>` +
    (working ? (count > 1 ? chevron() : activeHere ? check() : "") : "");
  const idx = b.add({
    active: working && activeHere && (open || count === 1),
    disabled: !working,
    cls:
      "row-group" +
      (colored ? (working ? " src-row src-ok" : " src-row src-err") : "") +
      (open ? " is-open" : ""),
    html: `<span class="row-text"><span class="row-label">${esc(name)}</span>${desc ? `<span class="row-desc">${esc(desc)}</span>` : ""}</span><span class="row-meta">${meta}</span>`,
    onSelect: working
      ? () => {
          if (count === 1) {
            player.closeSheet();
            player.loadStream(sec, list[0].i, { keepTime: true });
            return;
          }
          if (player._srcOpen.has(gid)) player._srcOpen.delete(gid);
          else player._srcOpen.add(gid);
          reopen(player, idx);
        }
      : null,
  });
  if (working && count > 1 && open) {
    for (const { st, i } of list) {
      const { main, sub } = streamTitle(st, name);
      const sel = cur && cur.section === sec && cur.index === i;
      b.add({
        active: sel,
        cls: "row-sub",
        html: `<span class="row-text"><span class="row-label">${esc(main)}</span>${sub ? `<span class="row-desc">${esc(sub)}</span>` : ""}</span>${sel ? check() : ""}`,
        onSelect: () => {
          player.closeSheet();
          player.loadStream(sec, i, { keepTime: true });
        },
      });
    }
  }
}

function sheetSources(player) {
  const b = new Builder(player);
  const res = player.result;
  if (!res) return null;
  const sections = res.sections || [];
  const cur = player.current;
  if (!player._srcOpen) player._srcOpen = new Set();

  // Open the groups of the current stream by default.
  if (cur && !player._srcInit) {
    player._srcInit = true;
    for (const sec of sections) {
      (sec.streams || []).forEach((st) => {
        if (sec === cur.section && st === cur.stream) player._srcOpen.add(`${sec.id}|${sourceName(st, sec)}`);
      });
    }
  }

  if (!sections.length) {
    b.note("No sources are turned on. Turn a site back on in Settings › Sources.");
    return b.done("Sources");
  }
  const anyStream = sections.some((s) => (s.streams || []).length);
  if (!anyStream) b.note("No working stream was found. Try again in a moment or pick another title.");

  let lastSec = null;
  for (const sec of sections) {
    const streams = sec.streams || [];
    const providers = Array.isArray(sec.providers) ? sec.providers.filter((p) => p && p.name) : [];
    if (!streams.length && !providers.length) continue;
    if (sec !== lastSec) {
      lastSec = sec;
      let shown = streams.length;
      if (providers.length) {
        const okByName = new Map(providers.map((p) => [p.name, !!p.ok]));
        shown = streams.filter((st) => okByName.get(sourceName(st, sec)) !== false).length;
      }
      b.raw(
        `<div class="sheet-group site-group"><span class="site-badge ${esc(sec.id)}">${esc(sec.name || SITE_NAMES[sec.id] || sec.id)}</span><span class="group-count">${shown} stream${shown === 1 ? "" : "s"}</span></div>`
      );
    }
    if (providers.length) {
      // Group streams by provider (for example "Velora · Yoru") and keep every
      // listed provider, working or not, in the sheet.
      const groups = new Map();
      for (const p of providers) groups.set(p.name, { name: p.name, status: p, list: [] });
      streams.forEach((st, i) => {
        const name = sourceName(st, sec);
        if (!groups.has(name)) groups.set(name, { name, status: null, list: [] });
        groups.get(name).list.push({ st, i });
      });
      for (const g of groups.values()) addSourceGroup(player, b, sec, cur, g.name, g.status, g.list, reopen);
      continue;
    }
    const groups = new Map();
    streams.forEach((st, i) => {
      const name = sourceName(st, sec);
      if (!groups.has(name)) groups.set(name, []);
      groups.get(name).push({ st, i });
    });
    for (const [name, list] of groups) {
      addSourceGroup(player, b, sec, cur, name, null, list, reopen);
    }
  }
  return b.done("Sources");
}

function sheetSeasons(player) {
  const b = new Builder(player);
  const seasons = player.seasonsList || [];
  if (!seasons.length) {
    b.note("This title has only one season.");
    return b.done("Seasons");
  }
  const cur = Number((player.ctx && player.ctx.season) || 1);
  const activeSeason = player._epSeason != null ? Number(player._epSeason) : cur;
  for (const s of seasons) {
    const n = Number(s.number);
    const active = n === activeSeason;
    const dn = s.displayName || s.name || "";
    const name = dn && dn !== `Season ${n}` ? dn : "";
    const cnt = Number(s.episodeCount) || 0;
    const sub = [name, cnt ? `${cnt} episode${cnt === 1 ? "" : "s"}` : "", n === cur ? "Now playing" : ""].filter(Boolean).join(" · ");
    const idx = b.add({
      active,
      cls: "row-choice row-season-item",
      html: `<span class="row-text"><span class="row-label">Season ${esc(n)}</span>${sub ? `<span class="row-desc">${esc(sub)}</span>` : ""}</span>${active ? check() : ""}`,
      onSelect: () => {
        player._sheetParent = "seasons";
        player._sheetParentIdx = idx;
        // Load that season's episode list; picking an episode there switches playback.
        player.openSeasonEpisodes(n);
      },
    });
  }
  return b.done("Seasons");
}

function sheetEpisodes(player) {
  const b = new Builder(player);
  const isTv = player.ctx && player.ctx.item && player.ctx.item.type === "tv";
  const curSeason = Number((player.ctx && player.ctx.season) || 1);
  const browsingOther =
    player._epSeason != null && Number(player._epSeason) !== curSeason && Array.isArray(player._epSeasonList) && player._epSeasonList.length > 0;
  const seasonKey = player.ctx.item && player.ctx.item.source === "miruro" ? 1 : browsingOther ? Number(player._epSeason) : curSeason;
  const eps = browsingOther ? player._epSeasonList : player.episodesList || [];
  if (!eps.length) {
    b.note("No episode list is available for this title.");
    return b.done("Episodes");
  }
  const seasons = player.seasonsList || [];
  if (isTv && seasons.length > 1) {
    const info = seasons.find((s) => Number(s.number) === seasonKey) || null;
    const dn = info ? info.displayName || info.name || "" : "";
    const label = `Season ${seasonKey}${dn && dn !== `Season ${seasonKey}` ? ` · ${dn}` : ""}`;
    b.add({
      cls: "row-nav row-season",
      html: `<span class="row-ico">${icon("layers")}</span><span class="row-text"><span class="row-label">${esc(label)}</span><span class="row-desc">Change season</span></span>${chevron()}`,
      onSelect: () => {
        player._sheetParent = "episodes";
        player._sheetParentIdx = 0;
        player.openSheet("seasons");
      },
    });
  }
  const compact = !!store.settings.compactEpisodes;
  if (compact) {
    // Compact view: a grid of episode numbers.
    let html = `<div class="ep-grid">`;
    eps.forEach((e) => {
      const num = Number(e.number);
      const watched = !!(player.ctx.item && store.isWatched(player.ctx.item.key, seasonKey, num));
      const cur = !browsingOther && num === Number(player.ctx.episode);
      const upcoming = e.aired === false;
      const idx = b.handlers.length;
      b.handlers.push(() => {
        player.closeSheet();
        player.switchEpisode(num, browsingOther ? seasonKey : undefined);
      });
      html += `<button type="button" class="ep-cell sheet-item${cur ? " active" : ""}${watched ? " watched" : ""}${upcoming ? " upcoming" : ""}" data-idx="${idx}" aria-label="Episode ${esc(num)}${upcoming ? " (upcoming)" : ""}">${esc(num)}</button>`;
    });
    html += `</div>`;
    b.raw(html);
  } else {
    for (const e of eps) {
      const n = Number(e.number);
      const watched = !!(player.ctx.item && store.isWatched(player.ctx.item.key, seasonKey, n));
      const cur = !browsingOther && n === Number(player.ctx.episode);
      const upcoming = e.aired === false;
      const when = upcoming ? `Upcoming${e.air_date ? ` · ${e.air_date}` : ""}` : e.air_date || "";
      const epTitle = e.title && String(e.title).trim() !== `Episode ${n}` ? e.title : "";
      const meta = [epTitle, when, watched ? "Watched" : ""].filter(Boolean).join(" · ");
      b.add({
        active: cur,
        cls: `row-episode${upcoming ? " is-upcoming" : ""}`,
        html: `<span class="ep-num${watched ? " watched" : ""}">${esc(n)}</span><span class="row-text"><span class="row-label">Episode ${esc(n)}${watched ? ` <span class="ep-watched">✓</span>` : ""}${upcoming ? ` <span class="badge">Upcoming</span>` : ""}</span>${meta ? `<span class="row-desc">${esc(meta)}</span>` : ""}</span>${cur ? check() : ""}`,
        onSelect: () => {
          player.closeSheet();
          player.switchEpisode(n, browsingOther ? seasonKey : undefined);
        },
      });
    }
  }
  return b.done(isTv ? `Episodes · Season ${esc(seasonKey)}` : "Episodes");
}

function sheetSubtitles(player) {
  const b = new Builder(player);
  const anime = player._isAnime();
  const sdhOnly = store.settings.subSdhOnly !== false;
  const english = (player.currentSubs || []).filter((s) => !s.language || normLang(s.language) === "en");
  const subs = pickAnimeSubtitles(english, anime, sdhOnly);
  b.group("Tracks");
  b.add({
    active: !player.subTrack,
    html: `<span class="row-label">Off</span>${!player.subTrack ? check() : ""}`,
    onSelect: () => {
      player.setSubtitle(null);
      reopen(player, 0);
    },
  });
  const seenRows = new Set();
  for (const sub of subs) {
    let label = String(sub.label || "Subtitle").trim();
    const lang = langName(sub.language) || "";
    if (!sub.provider && lang && label.toLowerCase() === lang.toLowerCase()) label = "English";
    // MeowTV often returns several files with the same label; show one row per label.
    const rowKey = `${label.toLowerCase()}|${lang.toLowerCase()}|${sub.sdh ? "sdh" : ""}|${sub.forced ? "forced" : ""}`;
    if (seenRows.has(rowKey)) continue;
    seenRows.add(rowKey);
    const badges = [
      sub.sdh ? `<span class="badge sdh">SDH</span>` : "",
      sub.provider ? `<span class="badge">${esc(sub.provider)}</span>` : "",
      sub.forced ? `<span class="badge">Forced</span>` : "",
    ].join("");
    b.add({
      active: !!player.subTrack && player.subTrack.file === sub.file,
      html: `<span class="row-text"><span class="row-label">${esc(label)}</span>${lang ? `<span class="row-desc">${esc(lang)}</span>` : ""}</span><span class="row-meta">${badges}${player.subTrack && player.subTrack.file === sub.file ? check() : ""}</span>`,
      onSelect: () => {
        player.setSubtitle(sub);
        reopen(player, 1);
      },
    });
  }
  if (!subs.length) {
    b.note("This stream has no separate subtitle files. Try another source for more subtitles.");
  }
  if (anime && sdhOnly && english.length) b.note("Anime: SDH tracks are marked and listed first. Turn off ‘Anime: prefer SDH subtitles’ in Settings › Subtitles to keep the source order.");

  b.group("Style");
  b.add({
    cls: "row-nav",
    html: `<span class="row-ico">${icon("cc")}</span><span class="row-text"><span class="row-label">Custom subtitles</span><span class="row-desc">Size, delay, background, blur, font</span></span>${chevron()}`,
    onSelect: () => {
      player._sheetParent = "subtitles";
      player._sheetParentIdx = 0;
      player.openSheet("customsubs");
    },
  });

  b.group("Sync");
  const syncIdx = b.add({
    cls: "row-nav",
    html: `<span class="row-ico">${icon("clock")}</span><span class="row-text"><span class="row-label">${player._syncingSubs ? "Syncing subtitles…" : "Sync subtitles to audio"}</span><span class="row-desc">${player.subSync ? esc(syncLabel(player.subSync)) : "ElevenLabs word timing, or audio analysis"}</span></span>${chevron()}`,
    onSelect: () => {
      if (player._syncingSubs) return;
      reopen(player, syncIdx);
      player.syncSubtitlesNow({ manual: true }).then(() => {
        if (player.isOpen && player.sheetOpen === "subtitles") reopen(player, syncIdx);
      });
    },
  });
  if (player.subSync) {
    b.add({
      html: `<span class="row-text"><span class="row-label">Reset auto-sync</span><span class="row-desc">Back to the subtitle file’s own timing</span></span><span class="row-meta">${check()}</span>`,
      onSelect: () => {
        player.resetAutoSync();
        reopen(player, syncIdx);
      },
    });
  }
  if (isFireTv() || document.documentElement.classList.contains("tv")) {
    b.note("Automatic audio sync is off on TV so the sound stays in line with the picture. Use Subtitle sync for a manual offset.");
  }
  return b.done("Subtitles");
}

function sheetCustomSubs(player) {
  const b = new Builder(player);
  const s = store.settings;
  const autoControlled = !!player.subTrack && !!player.subSync;
  // Pinned preview: the sample line stays on screen while you scroll the controls.
  b.raw('<div class="sheet-sub-preview" aria-label="Subtitle preview"><span class="sub-preview-text">The desert never forgets a name.</span></div>');
  b.toggle({
    label: "Native video subtitles",
    desc: "Use subtitles built into the video stream",
    on: s.subNative,
    onChange: (v) => {
      s.subNative = v;
      saveSettings(player);
      if (player._applyNativeSubs) {
        const ok = player._applyNativeSubs(true);
        if (v && !ok) toast("This stream has no built-in subtitles. Showing the subtitle files instead.");
      }
    },
  });
  b.slider({
    label: "Subtitle delay",
    value: s.subDelay,
    min: -10,
    max: 10,
    step: 0.1,
    fmt: (v) => `${v > 0 ? "+" : ""}${Number(v).toFixed(1)}s`,
    onInput: (v, done) => {
      s.subDelay = Math.round(v * 10) / 10;
      if (done) saveSettings(player);
      else store.saveSettings();
    },
    note: autoControlled
      ? "Auto-sync is controlling the delay. Turn it off to adjust manually."
      : "Positive values show subtitles later. Negative values show them earlier.",
  });
  b.raw('<div class="sheet-divider"></div>');
  b.toggle({
    label: "Fix capitalization",
    desc: "Turn ALL CAPS lines into normal sentence case",
    on: s.subFixCaps,
    onChange: (v) => {
      s.subFixCaps = v;
      saveSettings(player);
      player._lastSubText = "";
    },
  });
  b.slider({
    label: "Text size",
    value: s.subSize,
    min: 50,
    max: 1000,
    step: 5,
    fmt: (v) => `${Math.round(v)}%`,
    exact: { suffix: "%" },
    onInput: (v, done) => {
      s.subSize = Math.round(v);
      if (done) saveSettings(player);
      else {
        store.saveSettings();
        applySubtitleStyle();
      }
    },
    note: "Click the percentage for an exact size up to 1000%.",
  });
  b.slider({
    label: "Background opacity",
    value: Math.round((Number(s.subBg) || 0) * 100),
    min: 0,
    max: 100,
    step: 1,
    fmt: (v) => `${Math.round(v)}%`,
    onInput: (v, done) => {
      s.subBg = Math.round(v) / 100;
      if (done) saveSettings(player);
      else {
        store.saveSettings();
        applySubtitleStyle();
      }
    },
  });
  b.toggle({
    label: "Background blur",
    desc: "Blur the picture behind the subtitle text",
    on: s.subBgBlur !== false,
    onChange: (v) => {
      s.subBgBlur = v;
      saveSettings(player);
    },
  });

  b.raw('<div class="sheet-divider"></div><div class="sheet-group">More style</div>');
  b.toggle({
    label: "Bold text",
    on: s.subBold,
    onChange: (v) => {
      s.subBold = v;
      saveSettings(player);
    },
  });
  b.raw(`<div class="sheet-block"><div class="row-head"><span class="row-label">Font</span></div>`);
  b.segmented({
    options: SUB_FONTS.map((f) => ({ id: f.id, label: f.name })),
    value: s.subFont,
    onChange: (v) => {
      s.subFont = v;
      saveSettings(player);
    },
    cls: "seg-wrap",
  });
  b.raw("</div>");
  b.slider({
    label: "Line spacing",
    value: s.subLineSp,
    min: 0.8,
    max: 2,
    step: 0.05,
    fmt: (v) => `${Number(v).toFixed(2)}×`,
    onInput: (v, done) => {
      s.subLineSp = Math.round(v * 100) / 100;
      if (done) saveSettings(player);
      else {
        store.saveSettings();
        applySubtitleStyle();
      }
    },
  });
  b.slider({
    label: "Vertical position",
    value: s.subVPos,
    min: 0,
    max: 40,
    step: 1,
    fmt: (v) => `+${Math.round(v)}%`,
    onInput: (v, done) => {
      s.subVPos = Math.round(v);
      if (done) saveSettings(player);
      else {
        store.saveSettings();
        applySubtitleStyle();
      }
    },
    note: "Raises the subtitles from the bottom of the player.",
  });
  b.group("Text color");
  let sw = `<div class="swatches">`;
  for (const c of ["#ffffff", "#ffe14d", "#66e0ff", "#8dff9a", "#ff9ad5", "#ffb066"]) {
    const idx = b.handlers.length;
    b.handlers.push(() => {
      s.subColor = c;
      saveSettings(player);
      reopen(player, idx);
    });
    sw += `<button type="button" class="swatch sheet-item${s.subColor === c ? " active" : ""}" data-idx="${idx}" style="--sw:${c}" aria-label="Colour ${c}"></button>`;
  }
  sw += `</div>`;
  b.raw(sw);
  b.toggle({
    label: "Text outline",
    desc: "Dark edge so text reads on bright scenes",
    on: s.subOutline !== false,
    onChange: (v) => {
      s.subOutline = v;
      saveSettings(player);
    },
  });
  return b.done("Custom subtitles", {
    reset: () => {
      subStyleDefaults(player);
      reopen(player, 0);
    },
  });
}

function sheetVideo(player) {
  const b = new Builder(player);
  const s = store.settings;
  const eff = (k) => player._eff(k);
  const scopeLabel = player._prefScope === "title" ? "Always for this title" : "Just this movie";

  b.raw(
    `<div class="sheet-block seg-block"><div class="row-head"><span class="row-label">Hold Fullscreen: fill mode</span></div>` +
      `<p class="block-note">Crop trims the edges; Stretch fills the screen without trimming but changes proportions.</p>`
  );
  b.segmented({
    options: [
      { id: "crop", label: "Crop" },
      { id: "stretch", label: "Stretch" },
    ],
    value: eff("holdFill"),
    onChange: (v) => player._setPref("holdFill", v),
  });
  b.raw(`</div>`);

  b.raw(`<div class="sheet-block"><div class="row-head"><span class="row-label">Fill mode</span></div>`);
  b.segmented({
    options: FILL_MODES.map((f) => ({ id: f.id, label: f.name })),
    value: eff("fillMode"),
    onChange: (v) => player._setPref("fillMode", v),
  });
  b.raw(`<p class="block-note">${esc((FILL_MODES.find((f) => f.id === eff("fillMode")) || FILL_MODES[0]).desc)}</p></div>`);

  b.raw('<div class="sheet-divider"></div><div class="sheet-group">Picture</div>');
  b.slider({
    label: "Brightness",
    value: eff("brightness"),
    min: 40,
    max: 160,
    step: 5,
    stepper: 5,
    iconName: "eye",
    fmt: (v) => `${Math.round(v)}%`,
    onInput: (v, done) => player._setPref("brightness", Math.round(v), { silent: !done }),
  });
  b.slider({
    label: "Contrast",
    value: eff("contrast"),
    min: 50,
    max: 150,
    step: 5,
    stepper: 5,
    iconName: "eye",
    fmt: (v) => `${Math.round(v)}%`,
    onInput: (v, done) => player._setPref("contrast", Math.round(v), { silent: !done }),
  });
  b.slider({
    label: "Color",
    value: eff("saturation"),
    min: 0,
    max: 200,
    step: 5,
    stepper: 5,
    iconName: "drop",
    fmt: (v) => `${Math.round(v)}%`,
    onInput: (v, done) => player._setPref("saturation", Math.round(v), { silent: !done }),
  });
  b.slider({
    label: "Hue",
    value: eff("hue"),
    min: -180,
    max: 180,
    step: 5,
    stepper: 5,
    iconName: "palette",
    fmt: (v) => `${v > 0 ? "+" : ""}${Math.round(v)}°`,
    onInput: (v, done) => player._setPref("hue", Math.round(v), { silent: !done }),
  });
  if (isFireTv()) {
    b.note(
      "Fire TV draws video on a separate hardware layer that ignores CSS picture filters. Crop, Stretch and Brightness under 100% use layout and a dim layer, so they are cheap. Brightness above 100%, Contrast, Color and Hue now draw the video on the canvas so the filter shows. That uses more CPU and can lower the frame rate on slower Fire TV sticks."
    );
  }
  b.raw('<div class="sheet-divider"></div><div class="sheet-group">Sound</div>');
  b.slider({
    label: "Volume booster",
    value: eff("volumeBoost"),
    min: 100,
    max: 300,
    step: 5,
    stepper: 5,
    iconName: "volume",
    fmt: (v) => `${Math.round(v)}%`,
    note: eff("volumeBoost") > 100 ? `Boost engine: active (+${(20 * Math.log10(eff("volumeBoost") / 100)).toFixed(1)} dB)` : "Boost engine: idle (starts above 100%)",
    noteKey: "boost",
    onInput: (v, done) => {
      player._setPref("volumeBoost", Math.round(v), { silent: !done });
      const note = document.querySelector('#player-sheet [data-note="boost"]');
      if (note) note.textContent = v > 100 ? `Boost engine: active (+${(20 * Math.log10(v / 100)).toFixed(1)} dB)` : "Boost engine: idle (starts above 100%)";
    },
  });
  if (eff("volumeBoost") > 100 || s.spatial !== "off") {
    b.note(
      "Volume booster and Spatial audio mix the sound in Web Audio. YahStream holds the picture back to match the extra sound delay. If the picture still looks out of step on your TV, set Volume booster to 100% and Spatial audio to Off for the direct sound path."
    );
  }
  if (isFireTv()) {
    b.note(
      "Fire TV can delay sound on every app: the box, HDMI cable, soundbar or TV adds it. If the sound is late on all apps, tune it on the Fire TV: Settings > Display & Sounds > Audio > AV Sync Tuning (or Lip Sync Tuning for home theater)."
    );
  }

  b.choice({
    label: "Just this movie",
    active: player._prefScope !== "title",
    onSelect: () => {
      player._setPrefScope("movie");
      reopen(player, 0);
    },
  });
  b.choice({
    label: "Always for this title",
    active: player._prefScope === "title",
    onSelect: () => {
      player._setPrefScope("title");
      reopen(player, 0);
    },
  });
  b.note(`Fill, picture and volume changes apply to: ${scopeLabel}.`);

  b.raw('<div class="sheet-divider"></div>');
  b.toggle({
    label: "Autoplay",
    desc: "Play subsequent episode automatically",
    on: s.autoplayNext !== false,
    onChange: (v) => {
      s.autoplayNext = v;
      store.saveSettings();
    },
  });
  b.toggle({
    label: "Hover thumbnails",
    desc: "Show a preview frame when hovering the seek bar.",
    on: s.hoverThumbs !== false,
    onChange: (v) => {
      s.hoverThumbs = v;
      store.saveSettings();
      if (!v && player._hideThumb) player._hideThumb();
    },
  });
  b.toggle({
    label: "Who’s this? (actor lookup)",
    desc: "While paused, identify actors on screen from a cast photo index.",
    on: !!s.actorLookup,
    onChange: (v) => {
      s.actorLookup = v;
      store.saveSettings();
      if (!v && player._hideActorCard) player._hideActorCard();
    },
  });

  b.group("More");
  const addNav = (label, value, target, iconName, grp) => {
    if (grp) b.group(grp);
    const idx = b.add({
      cls: "row-nav",
      html: `${iconName ? `<span class="row-ico">${icon(iconName)}</span>` : ""}<span class="row-text"><span class="row-label">${esc(label)}</span><span class="row-desc">${esc(value)}</span></span>${chevron()}`,
      onSelect: () => {
        player._sheetParent = "video";
        player._sheetParentIdx = idx;
        player.openSheet(target);
      },
    });
  };
  addNav("Playback speed", Number(s.speed) === 1 ? "Normal (1×)" : `${s.speed}×`, "speed", "speed");
  addNav("Upscaler", s.upscaler === "off" ? "Off" : optionName(UPSCALER_MODES, s.upscaler), "upscaler", "wand");
  addNav("Spatial audio", s.spatial === "off" ? "Off" : optionName(SPATIAL_MODES, s.spatial), "spatial", "headphones");
  b.toggle({
    label: "Extended buffering",
    desc: "Bigger buffer for slow connections. Uses more memory.",
    on: !!s.extendedBuffering,
    onChange: (v) => {
      s.extendedBuffering = v;
      store.saveSettings();
      if (player.hls && player.hls.config) {
        try {
          player.hls.config.backBufferLength = v ? 90 : 30;
          player.hls.config.maxBufferLength = v ? 60 : 30;
          player.hls.config.maxMaxBufferLength = v ? 180 : 60;
          player.hls.config.maxBufferSize = v ? 120 * 1000 * 1000 : 60 * 1000 * 1000;
        } catch {}
      }
      toast(v ? "Extended buffering on" : "Standard buffering on");
    },
  });
  if (player._titleKey && Object.keys(store.getTitlePrefs(player._titleKey)).length) {
    b.add({
      html: `<span class="row-text"><span class="row-label">Reset this title’s settings</span><span class="row-desc">Back to your default fill, picture and volume</span></span>`,
      onSelect: () => {
        store.clearTitlePrefs(player._titleKey);
        player._sessionPrefs = {};
        player._titlePrefs = {};
        player._applyVideoLook();
        toast("Title settings reset");
        reopen(player, 0);
      },
    });
  }
  return b.done("Video settings");
}

function sheetWatchParty(player) {
  const b = new Builder(player);
  const mode = player._partyMode === "public" ? "public" : "private";
  const party = player._party;
  if (party) {
    const status = player._partyStatus || { connected: party.host, host: party.host };
    b.raw(
      `<div class="party-panel"><div class="party-code-label">${party.host ? "Hosting" : "Joined"} Watch Party</div>` +
        `<div class="party-code">${esc(party.code)}</div>` +
        `<div class="party-status">${party.host ? (status.guests ? `${status.guests} guest${status.guests === 1 ? "" : "s"} connected` : "Waiting for guests to join") : status.connected ? "Connected to the host. Playback follows the host." : "Looking for the host…"}</div>` +
        `<div class="party-row"><button type="button" class="pill-btn sheet-item" id="party-copy-btn" data-idx="${b.handlers.length}">Copy code</button><button type="button" class="pill-btn danger sheet-item" id="party-leave-btn" data-idx="${b.handlers.length + 1}">Leave party</button></div></div>`
    );
    b.handlers.push(() => {
      const txt = party.code;
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt);
      } catch {}
      toast(`Party code: ${txt}`);
    });
    b.handlers.push(() => {
      player.leaveParty();
      reopen(player, 0);
    });
    // The two buttons carry their own data-idx: the list click delegate handles them.
  }
  if (!party) {
    b.raw(`<div class="seg-wrap">`);
    b.segmented({
      options: [
        { id: "private", label: "Private" },
        { id: "public", label: "Public" },
      ],
      value: mode,
      onChange: (v) => {
        player._partyMode = v;
      },
      cls: "seg-wide",
    });
    b.raw(`</div>`);
    b.note(mode === "private" ? "Only people with the code can join." : "Anyone can join the public room without a code.");
    const hostIdx = b.add({
      cls: "row-cta",
      html: `<span class="row-label">Host a Watch Party</span>`,
      onSelect: () => {
        const code = mode === "public" ? "PUBLIC" : makeCode();
        player.hostParty(code);
        reopen(player, 0);
      },
    });
    const joinIdx = b.add({
      cls: "row-cta secondary",
      html: `<span class="row-label">Join a Watch Party</span>`,
      onSelect: () => {
        player._partyJoinOpen = !player._partyJoinOpen;
        reopen(player, joinIdx);
      },
    });
    if (player._partyJoinOpen) {
      b.raw(
        `<div class="party-join"><input type="text" id="party-code-input" class="party-input" placeholder="Party code" maxlength="8" autocomplete="off" autocapitalize="characters" spellcheck="false" aria-label="Party code">` +
          `<button type="button" class="pill-btn" id="party-join-btn">Join</button></div>`
      );
    }
    b.raw('<div class="sheet-divider"></div>');
    b.add({
      cls: "row-nav",
      html: `<span class="row-ico">${icon("party")}</span><span class="row-text"><span class="row-label">Use legacy Watch Party</span><span class="row-desc">Legacy Watch Party might not be available for some sources.</span></span>${chevron()}`,
      onSelect: () => {
        toast("Legacy Watch Party is not available: the old relay is offline. Use the Watch Party above.", 4200);
      },
    });
  }
  const built = b.done("Watch Party");
  const prevWire = built.wire;
  built.wire = (listEl, pl) => {
    prevWire(listEl, pl);
    const joinBtn = listEl.querySelector("#party-join-btn");
    const input = listEl.querySelector("#party-code-input");
    if (joinBtn && input) {
      const doJoin = () => {
        const code = String(input.value || "").trim().toUpperCase();
        if (code.length < 4) {
          toast("Type the party code first");
          input.focus();
          return;
        }
        pl.joinParty(code);
        reopen(pl, 0);
      };
      joinBtn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        doJoin();
      });
      input.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          e.stopPropagation();
          doJoin();
        }
      });
    }
  };
  return built;
}

function sheetAudio(player) {
  const b = new Builder(player);
  const info = player.audioInfo || { tracks: [] };
  const tracks = info.tracks || [];
  if (!tracks.length) {
    b.note(player._audioProbeDone ? "This stream has one audio track." : "Looking for audio tracks…");
    if (player._audioProbeDone) b.choice({ label: "Default audio", sub: "Only track in this stream", active: true, onSelect: () => {} });
    return b.done("Audio");
  }
  for (const t of tracks) {
    const active =
      info.mode === "renditions" && player.hls
        ? player.hls.audioTrack === t.idx
        : info.mode === "ts" && Number.isInteger(info.selectedIdx) && info.selectedIdx >= 0
          ? info.selectedIdx === t.idx
          : info.selected === t.code;
    const tIdx = b.add({
      active,
      html: `<span class="row-text"><span class="row-label">${esc(t.label || "Audio")}</span>${t.code && normLang(t.code) === "en" ? `<span class="row-desc">English</span>` : ""}</span>${active ? check() : ""}`,
      onSelect: () => {
        player.selectAudioTrack(t);
        reopen(player, tIdx);
      },
    });
  }
  return b.done("Audio");
}

function availableQualityIds(player) {
  const levels = (player.hls && player.hls.levels) || [];
  const out = new Set();
  const addHeight = (h) => {
    const n = Number(h) || 0;
    if (n > 0) {
      const row = QUALITY_ROWS.find((q) => n >= q.min);
      if (row) out.add(row.id);
    }
  };
  for (const l of levels) addHeight(l.height);
  if (!levels.length && player.levels && player.levels.length) for (const l of player.levels) addHeight(l.height);
  // Single-rendition streams often report no level height: use the decoded frame height.
  addHeight(Number(player.video && player.video.videoHeight) || 0);
  const q = String((player.current && player.current.stream && player.current.stream.quality) || "").toLowerCase();
  const m = /(2160|4k|1080|720|480|360)/.exec(q);
  if (m) out.add(m[1] === "4k" ? "2160" : m[1]);
  if (!out.size && levels.length) addHeight(720);
  return out;
}

function sheetQuality(player) {
  const b = new Builder(player);
  const s = store.settings;
  const avail = availableQualityIds(player);
  // With automatic quality on, the checkmark follows the level that is playing now.
  let autoId = "";
  const levels = (player.hls && player.hls.levels) || [];
  const cur = player.hls && player.hls.currentLevel != null && player.hls.currentLevel >= 0 ? Number((levels[player.hls.currentLevel] || {}).height) || 0 : 0;
  const autoRow = cur ? QUALITY_ROWS.find((q) => cur >= q.min) : QUALITY_ROWS.find((q) => avail.has(q.id));
  if (autoRow) autoId = autoRow.id;
  for (const q of QUALITY_ROWS) {
    const active = s.qualityPref === q.id || (s.qualityPref === "auto" && autoId === q.id);
    const ok = avail.has(q.id);
    const qIdx = b.add({
      active,
      disabled: !ok,
      cls: "row-quality",
      html: `<span class="row-label">${q.label}</span>${active ? check() : ""}`,
      onSelect: () => {
        if (player._setQuality) player._setQuality(q.id);
        reopen(player, qIdx);
      },
    });
  }
  b.raw('<div class="sheet-divider"></div>');
  b.toggle({
    label: "Automatic quality",
    desc: "Adapt to your connection and pick the best level up to your choice.",
    on: s.autoQuality !== false,
    onChange: (v) => {
      s.autoQuality = v;
      store.saveSettings();
      if (player._applyQualityMode) player._applyQualityMode();
    },
  });
  const idx = b.handlers.length;
  b.raw(
    `<p class="sheet-note">You can try <button type="button" class="link-btn sheet-item" data-idx="${idx}">switching source</button> to get different quality options.</p>`
  );
  b.handlers.push(() => {
    player.openSheet("sources");
  });
  return b.done("Quality");
}

function sheetSpeed(player) {
  const b = new Builder(player);
  const cur = Number(store.settings.speed) || 1;
  for (const r of SPEED_STEPS) {
    const sIdx = b.add({
      active: cur === r,
      html: `<span class="row-label">${r === 1 ? "1× (Normal)" : `${r}×`}</span>${cur === r ? check() : ""}`,
      onSelect: () => {
        player.applySpeed(r);
        reopen(player, sIdx);
      },
    });
  }
  return b.done("Playback speed");
}

function sheetUpscaler(player) {
  const b = new Builder(player);
  const cur = store.settings.upscaler || "off";
  for (const m of UPSCALER_MODES) {
    const uIdx = b.add({
      active: cur === m.id,
      html: `<span class="row-text"><span class="row-label">${esc(m.name)}</span><span class="row-desc">${esc(m.desc)}</span></span>${cur === m.id ? check() : ""}`,
      onSelect: () => {
        player.applyUpscaler(m.id);
        reopen(player, uIdx);
      },
    });
  }
  return b.done("Upscaler");
}

function sheetSpatial(player) {
  const b = new Builder(player);
  const cur = store.settings.spatial || "off";
  for (const m of SPATIAL_MODES) {
    const pIdx = b.add({
      active: cur === m.id,
      html: `<span class="row-text"><span class="row-label">${esc(m.name)}</span><span class="row-desc">${esc(m.desc)}</span></span>${cur === m.id ? check() : ""}`,
      onSelect: () => {
        player.applySpatial(m.id);
        reopen(player, pIdx);
      },
    });
  }
  return b.done("Spatial audio");
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

export function buildSheet(player, kind) {
  switch (kind) {
    case "more":
      return sheetMore(player);
    case "sources":
      return sheetSources(player);
    case "episodes":
      return sheetEpisodes(player);
    case "seasons":
      return sheetSeasons(player);
    case "subtitles":
      return sheetSubtitles(player);
    case "customsubs":
      return sheetCustomSubs(player);
    case "video":
    case "options":
      return sheetVideo(player);
    case "watchparty":
      return sheetWatchParty(player);
    case "audio":
      return sheetAudio(player);
    case "quality":
    case "qualitypref":
      return sheetQuality(player);
    case "speed":
      return sheetSpeed(player);
    case "upscaler":
      return sheetUpscaler(player);
    case "spatial":
      return sheetSpatial(player);
    default:
      return null;
  }
}
