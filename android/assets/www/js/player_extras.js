// Extras for the classic player: video look (fill, brightness, volume boost),
// per-title overrides, quality modes, hover thumbnails, cast overlay, native
// subtitles, number prompt and Watch Party. Installed on Player.prototype so
// the proven playback core in player.js stays untouched.
import { store, toast, esc, icon, fixCaps, $id, isFireTv } from "./core.js";
import { proxiedUrl } from "./api.js";
import { tmdb, img } from "./tmdb.js";
import { normLang } from "./subtitles.js";
import { spatial } from "./spatial.js";
import { WatchParty } from "./watchparty.js";

const PER_TITLE = ["fillMode", "holdFill", "brightness", "contrast", "saturation", "hue", "volumeBoost"];
const _actors = new Map();

export function installPlayerExtras(Player) {
  const p = Player.prototype;

  const origBind = p._bind;
  p._bind = function () {
    origBind.call(this);
    this._bindExtras();
  };

  const origOpen = p.open;
  p.open = function (ctx) {
    origOpen.call(this, ctx);
    this._onOpenExtras();
  };

  const origClose = p.close;
  p.close = function () {
    try {
      this._onCloseExtras();
    } catch {}
    origClose.call(this);
  };

  const origSetContent = p.setContent;
  p.setContent = function (ctx, opts) {
    this._sessionPrefs = {};
    this._prefScope = "movie";
    this._titleKey = (ctx && (ctx.progressKey || (ctx.item && ctx.item.key))) || "";
    this._titlePrefs = store.getTitlePrefs(this._titleKey);
    this._thumbBroken = false;
    this._destroyThumb();
    this._hideActorCard();
    origSetContent.call(this, ctx, opts);
    this._applyVideoLook();
    this._updateTopBar();
    this._nativeSubKey = "";
    this._srcInit = false;
    this._srcOpen = new Set();
    if (this._party) {
      if (this._party.host) setTimeout(() => this._partyPublish(), 0);
      else this._party.request("sync");
    }
  };

  const origDestroy = p.destroyHls;
  p.destroyHls = function () {
    this._qAppliedHls = null;
    try {
      this._destroyThumb(false);
    } catch {}
    origDestroy.call(this);
  };

  const origTick = p._tick;
  p._tick = function () {
    origTick.call(this);
    this._extrasTick();
  };

  // -------------------------------------------------------------------------
  // Wiring
  // -------------------------------------------------------------------------
  p._bindExtras = function () {
    this.ptInfo = $id("pt-info");
    this.ptBookmark = $id("pt-bookmark");
    this.ptParty = $id("pt-party");
    this.dockFillBtn = $id("dock-fillmode");
    this.actorCardEl = $id("actor-card");
    this.hoverThumbEl = $id("hover-thumb");
    this.hoverCanvasEl = $id("hover-canvas");
    this.hoverTimeEl = $id("hover-time");

    if (this.ptInfo) this.ptInfo.addEventListener("click", () => this.openSheet("video"));
    if (this.ptBookmark) this.ptBookmark.addEventListener("click", () => this._toggleBookmark());
    if (this.ptParty) this.ptParty.addEventListener("click", () => this.openSheet("watchparty"));
    if (this.dockFillBtn) {
      this.dockFillBtn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        const cur = this._eff("fillMode");
        const next = cur === "fit" ? (this._eff("holdFill") === "stretch" ? "stretch" : "crop") : "fit";
        if (this._prefScope === "title") this._titlePrefs.fillMode = next;
        else this._sessionPrefs.fillMode = next;
        this._applyVideoLook();
        this._updateFillBtn();
        toast(`Fill mode: ${next === "crop" ? "Crop" : next === "stretch" ? "Stretch" : "Fit"}`);
      });
    }

    this._bindVideoExtras(this.video);
    window.addEventListener("resize", () => {
      if (this.isOpen) this._applyVideoLook();
    });

    if (this.dockProgressEl) {
      this.dockProgressEl.addEventListener("pointermove", (e) => {
        if (e.pointerType === "touch") return;
        this._thumbHover(e);
      });
      this.dockProgressEl.addEventListener("pointerleave", (e) => {
        if (e.pointerType === "touch") return;
        this._hideThumb();
      });
      this.dockProgressEl.addEventListener("focus", () => {
        if (this._isScrubbing && this._isScrubbing()) this._thumbAtCurrent(true);
      });
      this.dockProgressEl.addEventListener("blur", () => this._hideThumb());
    }
  };

  /** Listeners on the <video> element; bound again when the element is replaced. */
  p._bindVideoExtras = function (v) {
    if (!v) return;
    // Re-apply size and picture when the stream reports its frame size or the window changes.
    v.addEventListener("loadedmetadata", () => this._applyVideoLook());
    v.addEventListener("pause", () => this._scheduleActorCard());
    v.addEventListener("play", () => this._hideActorCard());
    v.addEventListener("seeking", () => this._hideActorCard());
    for (const ev of ["play", "pause", "seeked"]) {
      v.addEventListener(ev, () => {
        if (this._partyApplying) return;
        if (this._party && this._party.host) this._partyPublishSoon();
        else if (this._party && !this._party.host && ev !== "seeked") this._party.request(ev === "play" ? "play" : "pause");
      });
    }
  };

  p._onOpenExtras = function () {
    this._thumbBroken = false;
    this._hideActorCard();
    this._applyVideoLook();
    this._updateTopBar();
    this._updateFillBtn();
  };

  p._onCloseExtras = function () {
    if (typeof this._numPromptClose === "function") {
      try {
        this._numPromptClose(false);
      } catch {}
    }
    this._numPromptClose = null;
    const np = this.root && this.root.querySelector("#num-prompt");
    if (np) np.remove();
    this.leaveParty(true);
    this._hideActorCard();
    this._hideThumb();
    this._destroyThumb();
    if (this.subtitleLayer) this.subtitleLayer.style.display = "";
  };

  p._updateFillBtn = function () {
    if (!this.dockFillBtn) return;
    const m = this._eff("fillMode");
    const label = this.dockFillBtn.querySelector("span");
    if (label) label.textContent = m === "fit" ? "Fill" : m === "crop" ? "Crop" : "Stretch";
  };

  p._updateTopBar = function () {
    if (!this.ctx) return;
    const item = this.ctx.item || {};
    if (this.titleEl) this.titleEl.textContent = item.title || "";
    if (this.ptBookmark) {
      const on = !!item.key && store.inMyList(item.key);
      this.ptBookmark.classList.toggle("on", on);
      this.ptBookmark.setAttribute("aria-label", on ? "Remove from Bookmarks" : "Add to Bookmarks");
    }
  };

  p._toggleBookmark = function () {
    const item = this.ctx && this.ctx.item;
    if (!item || !item.key) return;
    const added = store.toggleMyList(item);
    toast(added ? "Added to Bookmarks" : "Removed from Bookmarks");
    this._updateTopBar();
    try {
      window.dispatchEvent(new CustomEvent("yah:data-changed"));
    } catch {}
  };

  // -------------------------------------------------------------------------
  // Per-title video look
  // -------------------------------------------------------------------------
  p._eff = function (key) {
    if (this._sessionPrefs && this._sessionPrefs[key] !== undefined) return this._sessionPrefs[key];
    if (PER_TITLE.includes(key) && this._titlePrefs && this._titlePrefs[key] !== undefined) return this._titlePrefs[key];
    return store.settings[key];
  };

  p._setPref = function (key, value, opts = {}) {
    if (PER_TITLE.includes(key)) {
      if (this._prefScope === "title" && this._titleKey) {
        const merged = { ...store.getTitlePrefs(this._titleKey), [key]: value };
        store.saveTitlePrefs(this._titleKey, merged);
        this._titlePrefs = store.getTitlePrefs(this._titleKey);
      } else {
        this._sessionPrefs[key] = value;
      }
      this._applyVideoLook();
      return;
    }
    store.settings[key] = value;
    store.saveSettings();
    if (key === "hoverThumbs" && !value) this._hideThumb();
    if (key === "actorLookup" && !value) this._hideActorCard();
  };

  p._setPrefScope = function (scope) {
    const next = scope === "title" ? "title" : "movie";
    if (next === this._prefScope) return;
    if (next === "title" && this._titleKey) {
      const bag = {};
      for (const k of PER_TITLE) bag[k] = this._eff(k);
      store.saveTitlePrefs(this._titleKey, { ...store.getTitlePrefs(this._titleKey), ...bag });
      this._titlePrefs = store.getTitlePrefs(this._titleKey);
      this._sessionPrefs = {};
      toast("These settings now stick to this title");
    } else {
      // Keep the current look, but only for this playback.
      for (const k of PER_TITLE) this._sessionPrefs[k] = this._eff(k);
      // Drop values that only come from the title store so future changes stay local.
      const stored = store.getTitlePrefs(this._titleKey);
      for (const k of PER_TITLE) {
        if (stored[k] !== undefined && this._titlePrefs[k] === stored[k]) {
          // Keep showing the stored look, but edits go to the session bucket.
        }
      }
    }
    this._prefScope = next;
  };

  p._applyVideoLook = function () {
    const v = this.video;
    if (!v) return;
    const fill = this._eff("fillMode") || "fit";
    const br = Math.max(40, Math.min(160, Number(this._eff("brightness")) || 100));
    const contrast = Math.max(50, Math.min(150, Number(this._eff("contrast")) || 100));
    const sat = Math.max(0, Math.min(200, Number(this._eff("saturation")) || 100));
    const hue = Math.max(-180, Math.min(180, Number(this._eff("hue")) || 0));
    const fire = isFireTv();

    // Fit and Stretch use object-fit. Crop also sets an explicit size and offset:
    // that works on Fire TV, where the hardware video layer can ignore object-fit.
    v.style.left = "";
    v.style.top = "";
    v.style.right = "";
    v.style.bottom = "";
    v.style.width = "";
    v.style.height = "";
    v.style.objectFit = fill === "crop" ? "cover" : fill === "stretch" ? "fill" : "contain";
    if (fill === "crop") {
      const vw = Number(v.videoWidth) || 0;
      const vh = Number(v.videoHeight) || 0;
      const sw = (this.root && this.root.clientWidth) || 0;
      const sh = (this.root && this.root.clientHeight) || 0;
      if (vw > 0 && vh > 0 && sw > 0 && sh > 0) {
        const va = vw / vh;
        const sa = sw / sh;
        if (va > sa + 0.001) {
          const w = (va / sa) * 100;
          v.style.width = `${w}%`;
          v.style.height = "100%";
          v.style.left = `${(100 - w) / 2}%`;
          v.style.right = "auto";
          v.style.top = "0";
          v.style.bottom = "auto";
        } else if (va < sa - 0.001) {
          const h = (sa / va) * 100;
          v.style.width = "100%";
          v.style.height = `${h}%`;
          v.style.top = `${(100 - h) / 2}%`;
          v.style.bottom = "auto";
          v.style.left = "0";
          v.style.right = "auto";
        }
      }
    }

    const parts = [];
    if (br !== 100) parts.push(`brightness(${(br / 100).toFixed(2)})`);
    if (contrast !== 100) parts.push(`contrast(${(contrast / 100).toFixed(2)})`);
    if (sat !== 100) parts.push(`saturate(${(sat / 100).toFixed(2)})`);
    if (hue !== 0) parts.push(`hue-rotate(${Math.round(hue)}deg)`);
    const filter = parts.join(" ");
    v.style.filter = filter;
    const boost = Number(this._eff("volumeBoost")) || 100;
    try {
      if (this.fx && this.fx.setBoost) this.fx.setBoost(boost);
    } catch {}
    // Web Audio holds sound back by the AudioContext buffer time. Hold the
    // picture back by the same time through the canvas so lips stay in step.
    const audioDelay = this.fx && this.fx.ctx && this.fx.outputDelay ? this.fx.outputDelay() : 0;
    this._audioDelaySec = audioDelay;
    if (this.upscaler && typeof this.upscaler.setDelay === "function") this.upscaler.setDelay(audioDelay);
    const wantSync = audioDelay > 0.012;
    // Fire TV ignores CSS filters on the hardware video layer, but a canvas
    // that the page draws takes them. With the upscaler off, draw plain frames
    // on the canvas while a picture filter is set or the sound path needs
    // delayed frames, so the filter shows and the picture stays in step.
    const upMode = store.settings.upscaler || "off";
    if (this.upscaler && upMode === "off" && typeof this.upscaler.setMode === "function") {
      const wantCopy = (fire && parts.length > 0) || wantSync;
      const isCopy = this.upscaler.mode === "copy";
      if (wantCopy && !isCopy) this.upscaler.setMode("copy");
      else if (!wantCopy && isCopy) this.upscaler.setMode("off");
    }
    // The upscaler canvas sits over the video, so it takes the same look.
    if (this.upscaler) {
      if (typeof this.upscaler.setFillMode === "function") this.upscaler.setFillMode(fill);
      const cv = this.upscaler.canvas;
      if (cv) cv.style.filter = filter;
    }

    // Fire TV fallback (only while the canvas does not draw the picture):
    // CSS filters do not reach the hardware video layer, but a normal overlay
    // on top of it does. Darken for brightness under 100% and wash with grey
    // for contrast under 100%.
    const dim = this.dimEl || (this.dimEl = $id("video-dim"));
    if (dim) {
      let alpha = 0;
      let color = "#000";
      const canvasDraws = !!(this.upscaler && (this.upscaler.active || this.upscaler.mode === "copy"));
      if (fire && !canvasDraws) {
        if (br < 100) {
          alpha = Math.min(0.85, ((100 - br) / 100) * 0.95);
          color = "#000";
        } else if (contrast < 100) {
          alpha = Math.min(0.5, ((100 - contrast) / 100) * 0.6);
          color = "rgb(128, 128, 128)";
        }
      }
      dim.style.background = color;
      dim.style.opacity = String(alpha);
      // Keep the layer out of the player when it is not used, so Fire TV draws
      // the video on its normal hardware layer.
      dim.style.display = alpha > 0 ? "block" : "none";
    }

    this._updateFillBtn();
  };

  // -------------------------------------------------------------------------
  // Quality modes
  // -------------------------------------------------------------------------
  p._setQuality = function (id) {
    store.settings.qualityPref = id;
    store.saveSettings();
    this._applyQualityMode();
    toast(`Quality: ${id === "auto" ? "Auto" : id === "2160" ? "4K" : id + "p"}`);
  };

  p._applyQualityMode = function () {
    const hls = this.hls;
    if (!hls || !Array.isArray(hls.levels) || !hls.levels.length) return;
    const pref = store.settings.qualityPref || "auto";
    const cap = this._qualityCapIndex();
    try {
      if (store.settings.autoQuality !== false) {
        hls.currentLevel = -1;
        hls.autoLevelCapping = pref === "auto" ? -1 : cap;
      } else {
        hls.autoLevelCapping = -1;
        if (pref === "auto") {
          let best = 0;
          hls.levels.forEach((l, i) => {
            if ((Number(l.height) || 0) > (Number(hls.levels[best].height) || 0)) best = i;
          });
          hls.currentLevel = best;
        } else {
          hls.currentLevel = cap;
        }
      }
    } catch {}
  };

  // -------------------------------------------------------------------------
  // Native / embedded subtitles
  // -------------------------------------------------------------------------
  p._applyNativeSubs = function (announce) {
    const hls = this.hls;
    const tracks = (hls && hls.subtitleTracks) || [];
    const on = !!store.settings.subNative;
    if (on && tracks.length && hls) {
      try {
        if (hls.subtitleTrack < 0 || !hls.subtitleDisplay) {
          let idx = tracks.findIndex((t) => normLang(t.lang || t.name || "") === "en");
          if (idx < 0) idx = 0;
          hls.subtitleDisplay = true;
          hls.subtitleTrack = idx;
        }
      } catch {}
      if (this.subtitleLayer) this.subtitleLayer.style.display = "none";
      this._nativeSubKey = `on:${tracks.length}:${hls.subtitleTrack}`;
      return true;
    }
    if (hls && !on && hls.subtitleDisplay) {
      try {
        hls.subtitleDisplay = false;
        hls.subtitleTrack = -1;
      } catch {}
    }
    if (this.subtitleLayer) this.subtitleLayer.style.display = "";
    this._nativeSubKey = `off:${tracks.length}`;
    return tracks.length > 0;
  };

  // -------------------------------------------------------------------------
  // Number prompt (exact subtitle size)
  // -------------------------------------------------------------------------
  p.promptNumber = function ({ title, value, min, max, suffix = "", note = "" }, cb) {
    const old = this.root.querySelector("#num-prompt");
    if (old) old.remove();
    const wrap = document.createElement("div");
    wrap.id = "num-prompt";
    wrap.className = "num-prompt";
    wrap.innerHTML =
      `<div class="num-card" role="dialog" aria-modal="true" aria-label="${esc(title)}">` +
      `<div class="num-title">${esc(title)}</div>` +
      (note ? `<div class="num-note">${esc(note)}</div>` : "") +
      `<input id="num-input" class="num-input" type="number" inputmode="numeric" min="${min}" max="${max}" step="1" value="${esc(value)}" aria-label="${esc(title)}">` +
      `<div class="num-actions"><button type="button" class="pill-btn" id="num-cancel">Cancel</button><button type="button" class="pill-btn white" id="num-ok">OK</button></div>` +
      `</div>`;
    this.root.appendChild(wrap);
    if (this.subtitleLayer) this.subtitleLayer.style.display = "";
    const input = wrap.querySelector("#num-input");
    const close = (apply) => {
      if (this._numPromptClose === close) this._numPromptClose = null;
      let out = null;
      if (apply) {
        let v = Math.round(Number(input.value));
        if (!Number.isFinite(v)) v = Number(value) || min;
        out = Math.max(min, Math.min(max, v));
      }
      if (wrap.parentNode) wrap.remove();
      spatial.setScope(this.sheetOpen ? this.sheetEl : this.root);
      if (apply && out != null) cb(out);
    };
    this._numPromptClose = close;
    wrap.querySelector("#num-ok").addEventListener("click", () => close(true));
    wrap.querySelector("#num-cancel").addEventListener("click", () => close(false));
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        e.stopPropagation();
        close(true);
      } else if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        close(false);
      }
    });
    spatial.setScope(wrap);
    spatial.focus(input, { instant: true });
    try {
      input.select();
    } catch {}
  };

  // -------------------------------------------------------------------------
  // Hover thumbnails
  // -------------------------------------------------------------------------
  p._thumbHover = function (e) {
    if (!this.isOpen || this.sheetOpen || !this.current) return;
    if (store.settings.hoverThumbs === false) return;
    const bar = this.dockFillEl && this.dockFillEl.parentElement;
    if (!bar) return;
    const r = bar.getBoundingClientRect();
    if (!r.width) return;
    const ratio = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
    this._thumbAt(ratio);
  };

  p._thumbAtCurrent = function (force) {
    const v = this.video;
    const d = v.duration;
    if (!isFinite(d) || d <= 0) return;
    if (store.settings.hoverThumbs === false) return;
    const now = performance.now();
    if (!force && now - (this._thumbTickAt || 0) < 180) return;
    this._thumbTickAt = now;
    this._thumbAt(Math.max(0, Math.min(1, (v.currentTime || 0) / d)));
  };

  p._showThumbBubble = function (ratio, t) {
    const el = this.hoverThumbEl;
    if (!el) return;
    el.hidden = false;
    el.classList.remove("hidden");
    // Keep the whole preview card on screen near the start and end of the bar.
    const host = el.offsetParent || this.root || document.body;
    const hostW = (host && host.clientWidth) || window.innerWidth || 1920;
    const half = (el.offsetWidth || 0) / 2 + 12;
    const edge = Math.min(50, (half / hostW) * 100);
    el.style.left = `${Math.max(edge, Math.min(100 - edge, ratio * 100))}%`;
    if (this.hoverTimeEl) this.hoverTimeEl.textContent = fmtClock(t);
  };

  p._hideThumb = function () {
    if (!this.hoverThumbEl) return;
    if (this._isScrubbing && this._isScrubbing()) return;
    this.hoverThumbEl.hidden = true;
    this.hoverThumbEl.classList.add("hidden");
  };

  p._destroyThumb = function (keepBroken) {
    if (this._thumbCancel) {
      try {
        this._thumbCancel();
      } catch {}
      this._thumbCancel = null;
    }
    if (this._thumbHls) {
      try {
        this._thumbHls.destroy();
      } catch {}
      this._thumbHls = null;
    }
    if (this._thumbVideo) {
      try {
        this._thumbVideo.removeAttribute("src");
        this._thumbVideo.load();
        this._thumbVideo.remove();
      } catch {}
      this._thumbVideo = null;
    }
    this._thumbFor = "";
    this._thumbSeeking = false;
    this._thumbPending = 0;
    if (!keepBroken) this._thumbReady = false;
  };

  p._thumbAt = async function (ratio) {
    const v = this.video;
    const d = v.duration;
    const cur = this.current;
    if (!cur || !isFinite(d) || d <= 0) return;
    const t = ratio * d;
    this._showThumbBubble(ratio, t);
    if (this._thumbBroken) return;
    const ok = await this._ensureThumb(cur);
    if (!ok || !this.hoverThumbEl || this.hoverThumbEl.hidden) return;
    const tv = this._thumbVideo;
    if (!tv) return;
    if (Math.abs((tv.currentTime || 0) - t) < 0.4) {
      this._drawThumb();
      return;
    }
    this._thumbPending = t;
    if (!this._thumbSeeking) this._thumbSeekNext();
  };

  p._thumbSeekNext = function () {
    const tv = this._thumbVideo;
    if (!tv || !this._thumbPending) return;
    const t = this._thumbPending;
    this._thumbPending = 0;
    this._thumbSeeking = true;
    try {
      tv.currentTime = t;
    } catch {
      this._thumbSeeking = false;
      this._thumbBroken = true;
    }
  };

  p._ensureThumb = async function (cur) {
    const url = cur.stream && cur.stream.url;
    if (!url) return false;
    if (this._thumbVideo && this._thumbFor === url) {
      // Wait until the first frame is ready (or fail once and stop trying).
      if (this._thumbReady) return true;
      if (!this._thumbLoading) return false;
      try {
        await this._thumbLoading;
        return !!this._thumbReady;
      } catch {
        return false;
      }
    }
    this._destroyThumb(false);
    this._thumbFor = url;
    this._thumbReady = false;
    const tv = document.createElement("video");
    tv.className = "thumb-video";
    tv.muted = true;
    tv.playsInline = true;
    tv.setAttribute("playsinline", "");
    tv.preload = "auto";
    tv.setAttribute("aria-hidden", "true");
    tv.tabIndex = -1;
    this.root.appendChild(tv);
    this._thumbVideo = tv;
    this._thumbLoading = new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this._thumbTimer = 0;
        this._thumbCancel = null;
        this._thumbBroken = true;
        reject(new Error("thumb timeout"));
      }, 12000);
      this._thumbTimer = timer;
      this._thumbCancel = () => {
        clearTimeout(timer);
        this._thumbTimer = 0;
        this._thumbCancel = null;
        this._thumbBroken = true;
        reject(new Error("thumb destroyed"));
      };
      const ready = () => {
        clearTimeout(timer);
        this._thumbTimer = 0;
        this._thumbCancel = null;
        this._thumbReady = true;
        resolve();
      };
      tv.addEventListener("seeked", () => {
        this._thumbSeeking = false;
        this._drawThumb();
        if (this._thumbPending) this._thumbSeekNext();
      });
      const fail = () => {
        clearTimeout(timer);
        this._thumbTimer = 0;
        this._thumbCancel = null;
        this._thumbBroken = true;
        reject(new Error("thumb failed"));
      };
      tv.addEventListener("error", fail);
      (async () => {
        try {
          const proxied = await proxiedUrl(url, (cur.stream && cur.stream.headers) || {}, "");
          if (this._thumbVideo !== tv) return;
          const isHls = cur.stream.kind === "hls" || /\.m3u8(\?|$)/i.test(url);
          const Hls = window.Hls;
          if (isHls && Hls && Hls.isSupported()) {
            const h = new Hls({
              enableWorker: true,
              maxBufferLength: 12,
              maxMaxBufferLength: 24,
              manifestLoadingTimeOut: 15000,
              fragLoadingTimeOut: 25000,
            });
            this._thumbHls = h;
            h.on(Hls.Events.MANIFEST_PARSED, () => {
              // Pick a small level so previews load fast.
              try {
                const lv = (h.levels || []).filter((l) => l.height);
                if (lv.length) {
                  let low = 0;
                  h.levels.forEach((l, i) => {
                    if ((l.height || 0) > 0 && (l.height || 0) < (h.levels[low].height || 99999)) low = i;
                  });
                  h.currentLevel = low;
                }
              } catch {}
              ready();
            });
            h.on(Hls.Events.ERROR, (_e, data) => {
              if (data && data.fatal) fail();
            });
            h.loadSource(proxied);
            h.attachMedia(tv);
          } else {
            tv.src = proxied;
            tv.addEventListener("loadedmetadata", ready, { once: true });
            tv.load();
          }
        } catch {
          fail();
        }
      })();
    });
    this._thumbLoading.catch(() => {});
    try {
      await this._thumbLoading;
      return !!this._thumbReady;
    } catch {
      return false;
    }
  };

  p._drawThumb = function () {
    const tv = this._thumbVideo;
    const cv = this.hoverCanvasEl;
    if (!tv || !cv || tv.readyState < 2) return;
    try {
      const ctx = cv.getContext("2d");
      const cw = cv.width;
      const ch = cv.height;
      const vw = tv.videoWidth || 16;
      const vh = tv.videoHeight || 9;
      const scale = Math.max(cw / vw, ch / vh);
      const sw = cw / scale;
      const sh = ch / scale;
      const sx = (vw - sw) / 2;
      const sy = (vh - sh) / 2;
      ctx.drawImage(tv, sx, sy, sw, sh, 0, 0, cw, ch);
      cv.classList.add("has-frame");
    } catch {}
  };

  // -------------------------------------------------------------------------
  // Cast overlay while paused ("Who's this?")
  // -------------------------------------------------------------------------
  p._scheduleActorCard = function () {
    if (!store.settings.actorLookup) return;
    clearTimeout(this._actorTimer);
    this._actorTries = 0;
    this._actorTimer = setTimeout(() => this._showActorCard(), 900);
  };

  p._hideActorCard = function () {
    clearTimeout(this._actorTimer);
    clearTimeout(this._actorHideTimer);
    if (this.actorCardEl) {
      this.actorCardEl.hidden = true;
      this.actorCardEl.classList.add("hidden");
    }
  };

  p._showActorCard = async function () {
    if (!store.settings.actorLookup || !this.isOpen || !this.ctx) return;
    const v = this.video;
    if (!v.paused || v.ended || v.readyState < 2) return;
    if (this.sheetOpen) return;
    const ctx0 = this.ctx;
    const item = this.ctx.item || {};
    if (!item.id || item.source === "miruro") return;
    const type = item.type === "tv" ? "tv" : "movie";
    const ck = `${type}:${item.id}`;
    let cast = _actors.get(ck);
    if (!cast) {
      try {
        const d = await tmdb.detail(type, item.id);
        cast = ((d && d.credits && d.credits.cast) || [])
          .filter((c) => c && c.name)
          .slice(0, 3)
          .map((c) => ({ name: c.name, role: c.character || "", photo: c.profile_path || "" }));
        _actors.set(ck, cast);
      } catch {
        return;
      }
      if (this.ctx !== ctx0) return;
    }
    if (!cast || !cast.length) return;
    if (this.ctx !== ctx0) return;
    if (!v.paused || this.sheetOpen || !store.settings.actorLookup) return;
    const el = this.actorCardEl;
    if (!el) return;
    el.innerHTML =
      `<div class="actor-head">${icon("user")}<span>Cast index</span></div>` +
      cast
        .map(
          (c) =>
            `<div class="actor-row">${c.photo ? `<img class="actor-photo" src="${esc(img(c.photo, "w92"))}" alt="">` : `<span class="actor-photo ph">${esc((c.name || "?").charAt(0))}</span>`}<span class="actor-text"><span class="actor-name">${esc(c.name)}</span>${c.role ? `<span class="actor-role">${esc(c.role)}</span>` : ""}</span></div>`
        )
        .join("");
    el.hidden = false;
    el.classList.remove("hidden");
    clearTimeout(this._actorHideTimer);
    this._actorHideTimer = setTimeout(() => this._hideActorCard(), 8000);
  };

  // -------------------------------------------------------------------------
  // Watch Party
  // -------------------------------------------------------------------------
  p._partyStatusText = function (st) {
    const party = this._party;
    if (!party) return "";
    if (party.host) return st && st.guests ? "A guest is connected. Playback follows this window." : "Waiting for guests. Open YahStream in a second window and join with the code.";
    return st && st.connected ? "Connected to the host. Playback follows the host." : "Looking for the host…";
  };

  p._updatePartyPanel = function () {
    if (this.sheetOpen !== "watchparty" || !this._party) return;
    const el = this.sheetListEl.querySelector(".party-status");
    if (el) el.textContent = this._partyStatusText(this._partyStatus);
  };

  p.hostParty = function (code) {
    this.leaveParty(true);
    const party = new WatchParty(code, { host: true });
    this._party = party;
    this._partyStatus = { connected: true, host: true };
    party.onRequest = (msg) => {
      const v = this.video;
      this._partyApplying = true;
      try {
        if (msg.kind === "pause") v.pause();
        else if (msg.kind === "play" && v.paused) {
          const pr = v.play();
          pr && pr.catch && pr.catch(() => {});
        } else if (msg.kind === "seek" && Number.isFinite(Number(msg.t))) {
          try {
            v.currentTime = Math.max(0, Number(msg.t));
          } catch {}
        }
      } finally {
        setTimeout(() => {
          this._partyApplying = false;
        }, 300);
      }
      this._partyPublish();
    };
    party.onStatus = (st) => {
      this._partyStatus = st;
      this._updatePartyPanel();
    };
    this._partyPublish();
    toast(`Watch Party hosted. Code: ${code}`, 5000);
  };

  p.joinParty = function (code) {
    this.leaveParty(true);
    const party = new WatchParty(code, { host: false });
    this._party = party;
    this._partyStatus = { connected: false, host: false };
    party.onState = (state, first) => {
      this._partyRemote = state;
      this._partyApply(state, first);
      this._partyStatus = { connected: true, host: false };
      if (this.sheetOpen === "watchparty") this.openSheet("watchparty", { keepScroll: true });
      if (first) toast("Joined Watch Party. Playback follows the host.", 3600);
    };
    party.onStatus = (st) => {
      this._partyStatus = { ...(this._partyStatus || {}), ...st };
      if (st.ended) {
        toast("The host ended the Watch Party");
        this.leaveParty(true);
        if (this.sheetOpen === "watchparty") this.openSheet("watchparty", { keepScroll: true });
        return;
      }
      this._updatePartyPanel();
    };
    this._partyJoinOpen = false;
    toast(`Joining Watch Party ${code}…`, 3000);
    setTimeout(() => {
      if (this._party === party && !party.connected) {
        toast(`No host found for code ${code}. Open YahStream in a second window on this device and host the party there, or check the code.`, 6000);
      }
    }, 3200);
  };

  p.leaveParty = function (silent) {
    const party = this._party;
    if (!party) return;
    clearTimeout(this._partyPublishTimer);
    this._party = null;
    this._partyRemote = null;
    this._partyStatus = null;
    this._partyApplying = false;
    try {
      party.close();
    } catch {}
    if (!silent) toast("Left Watch Party");
  };

  p._partyPublishSoon = function () {
    if (this._partyPublishTimer) return;
    this._partyPublishTimer = setTimeout(() => {
      this._partyPublishTimer = 0;
      this._partyPublish();
    }, 180);
  };

  p._partyPublish = function () {
    const party = this._party;
    const ctx = this.ctx;
    if (!party || !party.host || !ctx) return;
    const v = this.video;
    party.publish({
      t: Number(v.currentTime) || 0,
      paused: !!(v.paused || v.ended),
      ts: Date.now(),
      key: ctx.progressKey || (ctx.item && ctx.item.key) || "",
      title: (ctx.item && ctx.item.title) || "",
      season: ctx.season || 0,
      episode: ctx.episode || 0,
    });
  };

  p._partyApply = function (state, first) {
    if (!state || !this.ctx) return;
    const v = this.video;
    this._partyApplying = true;
    const release = () => {
      clearTimeout(this._partyReleaseTimer);
      this._partyReleaseTimer = setTimeout(() => {
        this._partyApplying = false;
      }, 450);
    };
    try {
      // Episode change from the host.
      if (
        state.key && state.key === (this.ctx.progressKey || (this.ctx.item && this.ctx.item.key)) &&
        state.episode != null && Number(state.episode) !== Number(this.ctx.episode) &&
        typeof this.ctx.onEpisode === "function"
      ) {
        const ep = Number(state.episode);
        const se = state.season != null ? Number(state.season) : null;
        toast(`Host moved to episode ${ep}`);
        release();
        Promise.resolve()
          .then(() => this.ctx.onEpisode(ep, se != null && se !== Number(this.ctx.season) ? se : undefined))
          .then((nc) => {
            if (nc && this.isOpen) this.setContent(nc);
          })
          .catch(() => {});
        return;
      }
      const lateness = state.paused ? 0 : Math.min(30, Math.max(0, (Date.now() - (Number(state.ts) || Date.now())) / 1000));
      const want = (Number(state.t) || 0) + lateness;
      const diff = Math.abs((Number(v.currentTime) || 0) - want);
      if (diff > (first ? 0.4 : 2)) {
        try {
          v.currentTime = want;
        } catch {}
      }
      if (state.paused && !v.paused) v.pause();
      else if (!state.paused && v.paused && v.readyState >= 2) {
        const pr = v.play();
        pr && pr.catch && pr.catch(() => {});
      }
    } finally {
      release();
    }
  };

  // -------------------------------------------------------------------------
  // Periodic extras
  // -------------------------------------------------------------------------
  p._extrasTick = function () {
    // 1. Subtitle caps fix + native subtitle overlay.
    if (this.subtitleLayer) {
      const raw = this.subtitleTextEl.textContent || "";
      if (store.settings.subFixCaps && raw) {
        const fixed = fixCaps(raw);
        if (fixed !== raw) this.subtitleTextEl.textContent = fixed;
      }
      const hls = this.hls;
      const tracks = (hls && hls.subtitleTracks) || [];
      const key = store.settings.subNative ? `on:${tracks.length}:${hls ? hls.subtitleTrack : -1}` : `off:${tracks.length}`;
      if (key !== this._nativeSubKey) this._applyNativeSubs(false);
    }
    // 2. Quality mode after a new HLS instance parsed its manifest.
    if (this.hls && this.hls !== this._qAppliedHls && Array.isArray(this.hls.levels) && this.hls.levels.length) {
      this._qAppliedHls = this.hls;
      this._applyQualityMode();
    }
    // 3. Hover thumbnails while scrubbing with the remote.
    if (this._isScrubbing && this._isScrubbing()) this._thumbAtCurrent(false);
    // 4. Watch Party drift correction + guest sync.
    const party = this._party;
    if (party && !party.host && this._partyRemote && !this._partyApplying && this.ctx) {
      const v = this.video;
      const st = this._partyRemote;
      const d = v.duration;
      const drift = d > 0 ? Math.abs(v.currentTime - d) < 1.2 : false;
      if (!st.paused && !v.paused && !drift) {
        const lateness = Math.min(30, Math.max(0, (Date.now() - (Number(st.ts) || Date.now())) / 1000));
        const want = (Number(st.t) || 0) + lateness;
        if (Math.abs((Number(v.currentTime) || 0) - want) > 2.5) {
          this._partyApplying = true;
          try {
            v.currentTime = want;
          } catch {}
          setTimeout(() => {
            this._partyApplying = false;
          }, 350);
        }
      }
    }
  };
}

function fmtClock(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}` : `${m}:${String(r).padStart(2, "0")}`;
}
