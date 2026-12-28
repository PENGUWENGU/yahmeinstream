// Full-screen player: hls.js (through the local proxy), custom subtitles overlay,
// skip intro/outro, next-episode countdown, source/audio/quality pickers,
// upscaler and spatial-audio menus, resume + progress saving, D-pad controls.
import {
  esc,
  fmtTime,
  toast,
  store,
  icon,
  UPSCALER_MODES,
  SPATIAL_MODES,
  SUB_SIZE_STEPS,
  SUB_BG_STEPS,
  SWITCH_WHEN_STEPS,
  SPEED_STEPS,
  SUB_LANG_STATES,
  SUB_LANG_NAMES,
  QUALITY_PREFS,
  SUB_COLORS,
  SUB_DELAY_STEPS,
  optionName,
  subBgLabel,
  subDelayLabel,
  subColorName,
  stepOption,
  applySubtitleStyle,
} from "./core.js";
import { proxiedUrl, streamAudioInfo } from "./api.js";
import { Upscaler } from "./upscaler.js";
import { AudioFX } from "./audiofx.js";
import { spatial } from "./spatial.js";
import { cueAt, fetchSubtitleCues, langName, normLang, isSdhSubtitle, pickAnimeSubtitles, sdhInfo } from "./subtitles.js";
import { mergeSubtitles, flattenStreams } from "./resolver.js";
import { applySyncToCues, clearSync, getSavedSync, runAudioSync, saveSync, syncLabel } from "./subsync.js";
import { sync } from "./sync.js";

const $id = (id) => document.getElementById(id);
const SCRUB_STEP = 5; // seconds moved per Left/Right press while scrubbing

/** Small copy of an item, enough for the detail page and for finding sources again. */
function slimHistoryItem(item) {
  if (!item) return null;
  const out = {};
  for (const k of [
    "key", "source", "id", "type", "title", "poster", "backdrop", "year", "rating", "isAnime",
    "format", "episodeCount", "miruroId", "slug", "miruro", "fallbackTmdb", "tmdbTvId", "imdbId",
    "overview", "genres", "runtime",
  ]) {
    if (item[k] !== undefined) out[k] = item[k];
  }
  return out;
}

export class Player {
  constructor() {
    this.root = $id("player");
    this.video = $id("video");
    this.canvas = $id("upscale-canvas");
    this.subtitleLayer = $id("subtitle-layer");
    this.subtitleTextEl = $id("subtitle-text");
    this.loadingEl = $id("player-loading");
    this.loadingText = $id("player-loading-text");
    this.errorEl = $id("player-error");
    this.errorTextEl = $id("player-error-text");
    this.errRetryBtn = $id("err-retry");
    this.errSourcesBtn = $id("err-sources");
    this.skipBtn = $id("skip-btn");
    this.nextOverlay = $id("next-overlay");
    this.nextTextEl = $id("next-text");
    this.nextPlayBtn = $id("next-play");
    this.nextCancelBtn = $id("next-cancel");
    this.topEl = $id("player-top");
    this.backBtn = $id("player-back");
    this.titleEl = $id("player-title");
    this.subEl = $id("player-sub");
    this.badgesEl = $id("player-badges");
    this.dockEl = $id("player-dock");
    this.pulseEl = $id("player-pulse");
    this.dockProgressEl = $id("dock-progress");
    this.dockFillEl = $id("dock-fill");
    this.dockBufEl = $id("dock-buf");
    this.dockMarksEl = $id("dock-marks");
    this.dockKnobEl = $id("dock-knob");
    this.dockCurEl = $id("dock-cur");
    this.dockDurEl = $id("dock-dur");
    this.playBtn = $id("dock-play");
    this.nextBtn = $id("dock-next");
    this.episodesBtn = $id("dock-episodes");
    this.sheetEl = $id("player-sheet");
    this.sheetBackdrop = $id("sheet-backdrop");
    this.sheetTitleEl = $id("sheet-title");
    this.sheetListEl = $id("sheet-list");
    this.sheetCloseBtn = $id("sheet-close");
    this.dockScrubTip = $id("dock-scrub-tip");

    this.upscaler = new Upscaler(this.canvas, this.video);
    this.fx = new AudioFX(this.video);

    this.isOpen = false;
    this.ctx = null;
    this.result = null;
    this.episodesList = [];
    this.current = null;
    this.currentSubs = [];
    this.hls = null;
    this.levels = [];
    this.subCues = [];
    this.subCuesRaw = [];
    this.subSync = null;
    this.subTrack = null;
    this.subToken = 0;
    this._lastSubText = "";
    this._syncingSubs = false;
    this._autoSyncFor = null;
    this._autoSyncTimer = 0;
    this._tickBound = false;
    this._sdhFallback = false;
    this.dockVisible = false;
    this._dockPeek = false;
    this._dockTimer = 0;
    this._closing = false;
    this._peekOnPlay = false;
    this._pulseTimer = 0;
    this._playIconState = "";
    this._lastDock = { cur: "", dur: "", pct: -1 };
    this._lastBuf = -1;
    this._lastMarksSig = "";
    this.sheetOpen = null;
    this._sheetHandlers = [];
    this._sheetParent = null;
    this._sheetParentIdx = null;
    this.nextOverlayVisible = false;
    this._nextAuto = false;
    this._nextDismissed = false;
    this._switching = false;
    this._switchingEp = false;
    this._tickRaf = 0;
    this._lastSave = 0;
    this._hlsNetRetries = 0;
    this._hlsMediaRetries = 0;
    this._hlsReloadTries = 0;
    this._hlsManifestLoaded = false;
    this._watchdog = 0;
    this._flat = [];
    this._failCount = 0;
    this._triedUrls = new Set();
    this._fallbackToastShown = false;
    this._errorShown = false;
    this._skipTarget = null;
    this._sheetFocusIdx = null;
    // Audio tracks of the current stream: {mode:""|"ts"|"renditions"|"native", tracks:[{code,label,idx?}], selected}
    this.audioInfo = { mode: "", tracks: [], selected: "" };
    this._audioProbe = 0;
    this._audioProbeDone = false;
    this._audioManual = false;
    this._scrub = null;

    this._bind();
    spatial.setCustom((dir, e) => this._onArrow(dir, e));
    spatial.setNoMove((dir, e) => this._onNoMove(dir, e));
  }

  // -------------------------------------------------------------------------
  // Wiring
  // -------------------------------------------------------------------------

  _bind() {
    const v = this.video;
    v.addEventListener("playing", () => {
      this._clearWatchdog();
      this.setLoading(false);
      this.root.classList.add("is-playing");
      this._updatePlayBtn();
      if (this.fx.mode !== "off") this.fx.resume();
      if (this.current && !this.sheetOpen && !this._errorShown && !this.nextOverlayVisible) {
        // First play of a new episode: show the control bar for a few seconds.
        if (this._peekOnPlay) this.showDock(null, { peek: true });
        else this._armDockAutoHide();
      }
      this._peekOnPlay = false;
    });
    v.addEventListener("waiting", () => {
      if (this.current && !this._errorShown) this.setLoading(true, "Buffering…");
    });
    v.addEventListener("canplay", () => {
      this._clearWatchdog();
      this.setLoading(false);
    });
    v.addEventListener("play", () => {
      if (this.fx.mode !== "off") this.fx.resume();
      this._updatePlayBtn();
    });
    v.addEventListener("pause", () => {
      this.root.classList.remove("is-playing");
      this._updatePlayBtn();
      this._onPause();
    });
    v.addEventListener("click", () => this._onVideoClick());
    v.addEventListener("ended", () => this._onEnded());
    v.addEventListener("error", () => {
      if (this.hls || !this.current || !v.error) return;
      this._clearWatchdog();
      if (this._autoFallback("Playback failed")) return;
      this.showError(`Playback failed (${v.error.message || "error code " + v.error.code}).`);
    });

    this.backBtn.addEventListener("click", () => this.close());
    this.skipBtn.addEventListener("click", () => this._skipNow());
    this.errRetryBtn.addEventListener("click", () => this._retry());
    this.errSourcesBtn.addEventListener("click", () => {
      this._errorShown = false;
      this.errorEl.hidden = true;
      this.errorEl.classList.add("hidden");
      this._sheetParent = null;
      this._sheetParentIdx = null;
      this.openSheet("sources");
    });
    this.nextPlayBtn.addEventListener("click", () => this.nextEpisode());
    this.nextCancelBtn.addEventListener("click", () => {
      this._nextDismissed = true;
      this.dismissNext();
    });
    this.sheetCloseBtn.addEventListener("click", () => this.closeSheet({ restoreDock: true, back: true }));
    this.sheetBackdrop.addEventListener("click", () => this.closeSheet({ restoreDock: true, back: true }));

    this.dockEl.addEventListener("click", (e) => {
      const b = e.target.closest("[data-sheet]");
      if (b) {
        this._sheetParent = null;
        this._sheetParentIdx = null;
        this.openSheet(b.dataset.sheet);
        return;
      }
      const a = e.target.closest("[data-act]");
      if (!a || a.disabled) return;
      this._dockAction(a.dataset.act, a.dataset.delta);
      this._bumpDock();
    });
    this.dockProgressEl.addEventListener("click", (e) => this._seekFromClick(e));
    this.dockProgressEl.addEventListener("focus", () => this._enterScrub());
    this.dockProgressEl.addEventListener("blur", () => this._leaveScrub());
    window.addEventListener("keyup", (e) => {
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") this._scrubHoldStop();
    });
    this.sheetListEl.addEventListener("click", (e) => {
      const b = e.target.closest(".sheet-item");
      if (!b || b.disabled) return;
      const fn = this._sheetHandlers[Number(b.dataset.idx)];
      if (typeof fn === "function") fn();
    });

    window.addEventListener("keydown", (e) => this._onKeyDown(e), true);
    window.addEventListener("resize", () => {
      if (this.isOpen) this.upscaler.resize();
    });
  }

  // -------------------------------------------------------------------------
  // Open / close
  // -------------------------------------------------------------------------

  open(ctx) {
    if (this.isOpen) this.close();
    // Drop focus from whatever was focused behind the player (e.g. the Play button).
    const prev = document.activeElement;
    if (prev && prev !== document.body && typeof prev.blur === "function") {
      try {
        prev.blur();
      } catch {}
    }
    this._closing = false;
    this.isOpen = true;
    this.root.hidden = false;
    this.root.classList.remove("hidden");
    document.body.classList.add("player-open");
    // While the player is open, D-pad focus stays inside the player overlay.
    spatial.setScope(this.root);
    this._resetUi();
    this.hideError();
    this.applyUpscaler(store.settings.upscaler, { silent: true });
    this.applySpatial(store.settings.spatial, { silent: true });
    this.applySpeed(store.settings.speed || 1, { silent: true });
    this.upscaler.resize();
    this._startTick();
    this.setContent(ctx, { applyMode: false });
  }

  close() {
    if (!this.isOpen) return;
    this._closing = true;
    const ctx = this.ctx;
    this.saveProgress();
    this.destroyHls();
    try {
      this.video.pause();
    } catch {}
    this.video.removeAttribute("src");
    try {
      this.video.load();
    } catch {}
    this._resetUi();
    this.subToken++;
    this.subCues = [];
    this.subTrack = null;
    this._lastSubText = "";
    this.subtitleTextEl.textContent = "";
    this.subCuesRaw = [];
    this.subSync = null;
    this._syncingSubs = false;
    this._autoSyncFor = null;
    this._sdhFallback = false;
    if (this._autoSyncTimer) {
      clearTimeout(this._autoSyncTimer);
      this._autoSyncTimer = 0;
    }
    // Send the final position to the connected accounts now.
    try {
      sync.flush();
    } catch {}
    this.isOpen = false;
    this.ctx = null;
    this.current = null;
    this.result = null;
    this.root.hidden = true;
    this.root.classList.add("hidden");
    document.body.classList.remove("player-open");
    if (this._tickRaf) {
      cancelAnimationFrame(this._tickRaf);
      this._tickRaf = 0;
    }
    spatial.setScope(null);
    if (ctx && typeof ctx.onClose === "function") {
      try {
        ctx.onClose();
      } catch {}
    }
  }

  _resetUi() {
    if (this._scrub) this._leaveScrub(false);
    this.audioInfo = { mode: "", tracks: [], selected: "" };
    this._audioProbe++;
    this._audioProbeDone = false;
    this._audioManual = false;
    this.video.muted = false;
    this._updateDockIndicators();
    this.hideDock();
    this._peekOnPlay = false;
    this._lastDock = { cur: "", dur: "", pct: -1 };
    this._lastBuf = -1;
    this._lastMarksSig = "";
    if (this.dockBufEl) this.dockBufEl.style.width = "0%";
    if (this.dockMarksEl) this.dockMarksEl.innerHTML = "";
    if (this.pulseEl) this.pulseEl.classList.remove("show");
    this.sheetOpen = null;
    this._sheetHandlers = [];
    this._sheetParent = null;
    this._sheetParentIdx = null;
    this.sheetEl.hidden = true;
    this.sheetEl.classList.add("hidden");
    this.sheetBackdrop.hidden = true;
    this.sheetBackdrop.classList.add("hidden");
    this.dismissNext(true);
    this.hideError();
    this.setLoading(false);
    this.skipBtn.hidden = true;
    this.skipBtn.classList.add("hidden");
    this.subtitleTextEl.textContent = "";
    this._skipTarget = null;
  }

  /** Load a new content context (episode, or first open). */
  setContent(ctx, opts = {}) {
    this.ctx = ctx;
    this.result = ctx.result;
    this.episodesList = ctx.episodesList || [];
    this.nextEpNumber = this._computeNext();
    this._nextDismissed = false;
    this._switching = false;
    // Flat list of every stream in priority order, for automatic source fallback.
    this._flat = flattenStreams(this.result || {});
    this._failCount = 0;
    this._triedUrls = new Set();
    this._fallbackToastShown = false;
    this.hideError();
    this.dismissNext(true);

    const { item, season, episode } = ctx;
    const isSeries = item.type === "tv";
    this.titleEl.textContent = item.title || "";
    const epPart = isSeries ? (item.source === "miruro" ? `Episode ${episode}` : `Season ${season} · Episode ${episode}`) : "";
    this.subEl.textContent = [epPart, ctx.episodeTitle || ""].filter(Boolean).join(" — ");

    // Resume position: explicit startAt, or saved progress for this same episode.
    let startAt = ctx.startAt;
    if (startAt == null) {
      const saved = store.getProgress(ctx.progressKey);
      if (
        saved &&
        saved.t > 10 &&
        Number(saved.season || 0) === Number(season || 0) &&
        Number(saved.episode || 0) === Number(episode || 0)
      ) {
        startAt = saved.t;
      }
    }
    const sec = this.result && this.result.bestSection;
    const idx = sec ? Math.max(0, sec.streams.indexOf(this.result.best)) : 0;
    if (!sec || !sec.streams.length) {
      this.showError("No playable sources were found.");
      return;
    }
    this._peekOnPlay = true;
    this.applySpeed(store.settings.speed || 1, { silent: true });
    this.loadStream(sec, idx, { startAt: startAt || 0 });
  }

  _computeNext() {
    const cur = Number(this.ctx.episode);
    const eps = (this.episodesList || [])
      .map((e) => Number(e.number))
      .filter((n) => Number.isFinite(n))
      .sort((a, b) => a - b);
    const setNext = (num, season) => {
      this.nextEpSeason = season;
      return num;
    };
    if (eps.length) {
      const idx = eps.indexOf(cur);
      if (idx >= 0 && idx + 1 < eps.length) return setNext(eps[idx + 1], null);
      if (idx < 0) {
        const nxt = eps.find((n) => n > cur);
        if (nxt != null) return setNext(nxt, null);
      }
    }
    // End of the season: move on to the next season when the title has one.
    // onEpisode(num, season) resolves the first episode number of that season.
    const ns = this.ctx && this.ctx.nextSeason;
    if (ns != null) return setNext(1, Number(ns));
    return setNext(null, null);
  }

  // -------------------------------------------------------------------------
  // Stream loading
  // -------------------------------------------------------------------------

  destroyHls() {
    this._clearWatchdog();
    if (this.hls) {
      try {
        this.hls.destroy();
      } catch {}
      this.hls = null;
    }
    this.levels = [];
  }

  _armWatchdog() {
    this._clearWatchdog();
    const cur = this.current;
    this._watchdog = setTimeout(() => {
      this._watchdog = 0;
      if (!this.isOpen || !cur || this.current !== cur || this._errorShown) return;
      if (this.video.readyState >= 2) return;
      if (this._autoFallback("Source timed out")) return;
      this.showError("This source is taking too long to respond. Try another source.");
    }, 20000);
  }

  /**
   * A stream failed: move on to the next untried stream (this section first, then
   * the other sections in priority order). Returns true when a new stream is loading.
   */
  _autoFallback(reason) {
    if (this._switching || this._switchingEp || !this.current) return false;
    if (this._failCount >= 10) return false;
    const cur = this.current;
    const pos = this._flat.findIndex((f) => f.section === cur.section && f.index === cur.index);
    let next = null;
    if (pos >= 0) {
      for (let i = pos + 1; i < this._flat.length; i++) {
        const f = this._flat[i];
        if (!this._triedUrls.has(f.stream.url)) {
          next = f;
          break;
        }
      }
    }
    if (!next && pos >= 0) {
      for (let i = 0; i < pos; i++) {
        const f = this._flat[i];
        if (!this._triedUrls.has(f.stream.url)) {
          next = f;
          break;
        }
      }
    }
    if (!next) return false;
    this._failCount++;
    if (!this._fallbackToastShown) {
      this._fallbackToastShown = true;
      toast(`${reason || "Source failed"} — trying another source…`);
    }
    this.loadStream(next.section, next.index, { keepTime: true, autoFallback: true });
    return true;
  }

  _clearWatchdog() {
    if (this._watchdog) {
      clearTimeout(this._watchdog);
      this._watchdog = 0;
    }
  }

  async loadStream(section, index, opts = {}) {
    const stream = section && section.streams ? section.streams[index] : null;
    if (!stream) return;
    const keepTime = opts.keepTime && isFinite(this.video.currentTime) && this.video.currentTime > 0 ? this.video.currentTime : 0;
    const startAt = opts.startAt != null ? opts.startAt : keepTime;
    // English is the only audio language the app uses.
    const audioLang = "en";
    const isHlsStream = stream.kind === "hls" || /\.m3u8(\?|$)/i.test(stream.url);
    this.current = { section, index, stream };
    if (!opts.keepAudio) {
      this.audioInfo = { mode: "", tracks: [], selected: "" };
      this._audioProbeDone = false;
      this._audioManual = false;
    }
    // Ask the proxy for the audio tracks first. Only a multi-audio MPEG-TS stream needs the
    // proxy to rebuild its audio; every other stream passes through untouched (Range and streaming stay intact).
    let audioProbe = Promise.resolve(null);
    if (isHlsStream) audioProbe = this._probeStreamAudio(stream, audioLang);
    else this._audioProbeDone = true;
    this.destroyHls();
    this.hideError();
    this.dismissNext(true);
    this._nextDismissed = false;
    this._hlsNetRetries = 0;
    this._hlsMediaRetries = 0;
    if (!opts.autoRetry) this._hlsReloadTries = 0;
    if (!opts.autoFallback) {
      // Manual pick or first load: give the automatic fallback a fresh budget.
      this._failCount = 0;
      this._fallbackToastShown = false;
    }
    this._hlsManifestLoaded = false;
    this._skipTarget = null;
    this._triedUrls.add(stream.url);
    this.setLoading(true, opts.autoFallback ? "Trying another source…" : "Loading stream…");
    this.currentSubs = mergeSubtitles(section, this.result.sections || []);
    this._updateBadges();
    this.subToken++;
    this.subCues = [];
    this.subCuesRaw = [];
    this.subSync = null;
    this.subTrack = null;
    this._lastSubText = "";
    this._sdhFallback = false;
    this.subtitleTextEl.textContent = "";

    try {
      const probed = await audioProbe;
      if (!this.current || this.current.stream !== stream) return;
      const filterAudio = probed && probed.kind === "ts" && Array.isArray(probed.tracks) && probed.tracks.length > 1 ? audioLang : "";
      const proxied = await proxiedUrl(stream.url, stream.headers || {}, filterAudio);
      // A newer loadStream may have started while we were registering headers.
      if (!this.current || this.current.stream !== stream) return;
      const isHls = stream.kind === "hls" || /\.m3u8(\?|$)/i.test(stream.url);
      const Hls = window.Hls;
      if (isHls && Hls && Hls.isSupported()) {
        const hls = new Hls({
          enableWorker: true,
          lowLatencyMode: false,
          backBufferLength: 30,
          maxBufferLength: 30,
          maxMaxBufferLength: 60,
          manifestLoadingTimeOut: 25000,
          fragLoadingTimeOut: 45000,
        });
        this.hls = hls;
        hls.on(Hls.Events.MANIFEST_PARSED, () => {
          if (this.hls !== hls) return;
          this._hlsManifestLoaded = true;
          this._hlsReloadTries = 0;
          this._failCount = 0;
          this._fallbackToastShown = false;
          this._clearWatchdog();
          this.levels = (hls.levels || []).map((l) => ({ height: l.height, bitrate: l.bitrate, name: l.name || "" }));
          this._applyQualityCap();
          this._syncHlsAudioTracks();
          this.setLoading(false);
          this._beginPlay(startAt);
        });
        hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, () => {
          if (this.hls !== hls) return;
          this._syncHlsAudioTracks();
        });
        hls.on(Hls.Events.AUDIO_TRACK_SWITCHED, () => {
          if (this.hls !== hls) return;
          this._onHlsAudioSwitched();
        });
        hls.on(Hls.Events.ERROR, (_ev, data) => this._onHlsError(data));
        hls.loadSource(proxied);
        hls.attachMedia(this.video);
      } else {
        if (isHls && !this.video.canPlayType("application/vnd.apple.mpegurl")) {
          throw new Error("HLS playback is not supported here");
        }
        this._hlsManifestLoaded = true;
        this.video.addEventListener(
          "loadedmetadata",
          () => {
            this._failCount = 0;
            this._fallbackToastShown = false;
            this._clearWatchdog();
            this._syncNativeAudioTracks();
          },
          { once: true }
        );
        this.video.src = proxied;
        this.video.load();
        this._beginPlay(startAt, true);
      }
      this._armWatchdog();
      this._autoSubtitle();
    } catch (e) {
      if (this._autoFallback("Stream unavailable")) return;
      this.showError(`Could not load this stream: ${(e && e.message) || e}`);
    }
  }

  _beginPlay(startAt, waitMetadata) {
    this.applySpeed(store.settings.speed || 1, { silent: true });
    if (startAt > 0) {
      const v = this.video;
      const apply = () => {
        try {
          if (isFinite(v.duration) && startAt >= v.duration - 5) return;
          v.currentTime = startAt;
        } catch {}
      };
      if (waitMetadata && v.readyState < 1) v.addEventListener("loadedmetadata", apply, { once: true });
      else apply();
    }
    const p = this.video.play();
    if (p && p.catch) {
      p.catch((e) => {
        if (e && e.name === "NotAllowedError") {
          this.setLoading(false);
          toast("Press OK to start playback");
        }
      });
    }
  }

  _onHlsError(data) {
    if (!this.hls || !data) return;
    if (!data.fatal) return;
    const Hls = window.Hls;
    if (data.type === Hls.ErrorTypes.MEDIA_ERROR && this._hlsMediaRetries < 2) {
      this._hlsMediaRetries++;
      try {
        this.hls.recoverMediaError();
        return;
      } catch {}
    }
    if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
      if (!this._hlsManifestLoaded && this._hlsReloadTries < 1) {
        // The manifest never loaded: rebuild the player once before giving up.
        this._hlsReloadTries++;
        const cur = this.current;
        if (cur) {
          setTimeout(() => {
            if (this.isOpen && this.current === cur && !this._errorShown) {
              this.loadStream(cur.section, cur.index, { startAt: 0, autoRetry: true });
            }
          }, 400);
          return;
        }
      }
      if (this._hlsManifestLoaded && this._hlsNetRetries < 2) {
        this._hlsNetRetries++;
        try {
          this.hls.startLoad();
          return;
        } catch {}
      }
    }
    if (this._autoFallback("Stream unavailable")) return;
    this.showError(`Stream error (${data.details || "playback failed"}). Try another source.`);
  }

  _retry() {
    if (!this.current) return;
    this.loadStream(this.current.section, this.current.index, { startAt: this.video.currentTime || 0 });
  }

  _updateBadges() {
    const st = this.current && this.current.stream;
    if (!st) {
      this.badgesEl.innerHTML = "";
      return;
    }
    // Keep the top bar quiet: one source badge and one short audio/quality badge.
    // Provider names and stream labels stay in the Sources sheet.
    const sec = this.current.section;
    const parts = [`<span class="badge ${esc(sec.id)}">${esc(sec.name)}</span>`];
    // Show the real audio language when the stream has several tracks (e.g. English, Hindi...).
    const realAudio = this._currentAudioLabel();
    const multiAudio = !!(this.audioInfo && this.audioInfo.tracks && this.audioInfo.tracks.length > 1);
    const audio = (realAudio && (multiAudio || !st.audioLabel) ? realAudio : st.audioLabel ? String(st.audioLabel).trim() : "").trim();
    const qm = `${st.quality || ""} ${st.label || ""}`.match(/\b(2160p|1440p|1080p|720p|480p|360p|4k)\b/i);
    const quality = qm ? (qm[1].toLowerCase() === "4k" ? "4K" : qm[1].toLowerCase()) : "";
    const detail = [...new Set([audio, quality].filter(Boolean))];
    if (detail.length) parts.push(`<span class="badge">${esc(detail.join(" · "))}</span>`);
    this.badgesEl.innerHTML = parts.join("");
  }

  /** Dots: Subtitles when a track is on, Audio when muted, Settings when an extra mode is set. */
  _updateDockIndicators() {
    const s = store.settings;
    const subsBtn = $id("dock-subs");
    if (subsBtn) subsBtn.classList.toggle("on", !!this.subTrack);
    const moreBtn = $id("dock-more");
    if (moreBtn) moreBtn.classList.toggle("on", s.upscaler !== "off" || s.spatial !== "off" || !!s.autoSkip);
    const audioBtn = $id("dock-audio");
    if (audioBtn) audioBtn.classList.toggle("on", !!this.video.muted);
  }

  /** HLS level index to use as the top Auto level for the saved Preferred quality. -1 = no cap. */
  _qualityCapIndex() {
    const pref = Number(store.settings.qualityPref) || 0;
    const levels = (this.hls && this.hls.levels) || [];
    if (!pref || !levels.length) return -1;
    let pick = -1;
    let best = 0;
    levels.forEach((l, i) => {
      const h = Number(l.height) || 0;
      if (h && h <= pref && h >= best) {
        best = h;
        pick = i;
      }
    });
    if (pick < 0) {
      let low = Infinity;
      levels.forEach((l, i) => {
        const h = Number(l.height) || 0;
        if (h && h < low) {
          low = h;
          pick = i;
        }
      });
    }
    return pick;
  }

  _applyQualityCap() {
    if (!this.hls) return;
    try {
      this.hls.autoLevelCapping = this._qualityCapIndex();
    } catch {}
  }

  /** Save Preferred quality and apply it to the running stream (Auto mode only). */
  applyQualityPref(id, opts = {}) {
    store.settings.qualityPref = QUALITY_PREFS.some((q) => q.id === id) ? id : "auto";
    store.saveSettings();
    this._applyQualityCap();
    if (!opts.silent) toast(`Preferred quality: ${optionName(QUALITY_PREFS, store.settings.qualityPref)}`);
  }

  // -------------------------------------------------------------------------
  // Audio tracks and language
  // -------------------------------------------------------------------------

  /**
   * Ask the local proxy which audio tracks this stream has (multi-audio MPEG-TS).
   * Returns the proxy result ({kind, tracks, selected, selectedIndex}) or null when it failed.
   */
  _probeStreamAudio(stream, audioLang) {
    const token = ++this._audioProbe;
    const cur = this.current;
    return streamAudioInfo(stream.url, stream.headers || {}, audioLang)
      .then((info) => {
        if (token !== this._audioProbe || !this.isOpen || this.current !== cur) return info;
        this._audioProbeDone = true;
        if (!info || info.kind !== "ts" || !Array.isArray(info.tracks) || !info.tracks.length) {
          if (this.sheetOpen === "audio") this.openSheet("audio", { focusIdx: this._sheetFocusIdx });
          return info;
        }
        const tracks = info.tracks.map((t, i) => {
          const real = String(t.code || "").toLowerCase();
          // A track with no language tag is picked by its position ("#0" is the first audio track).
          const code = real || `#${i}`;
          const label = (real && langName(real)) || (t.raw ? String(t.raw).toUpperCase() : `Track ${i + 1}`);
          return { code, label, raw: t.raw || "" };
        });
        // Follow the proxy's pick (it falls back to the first track when there is no English track).
        const selIdx = Number.isInteger(info.selectedIndex) ? info.selectedIndex : -1;
        const selected = selIdx >= 0 && tracks[selIdx] ? tracks[selIdx].code : info.selected || audioLang;
        this.audioInfo = { mode: "ts", tracks, selected };
        this._updateBadges();
        if (this.sheetOpen === "audio") this.openSheet("audio", { focusIdx: this._sheetFocusIdx });
        return info;
      })
      .catch(() => {
        if (token === this._audioProbe) this._audioProbeDone = true;
        return null;
      });
  }

  /** Audio tracks that hls.js sees in an HLS master playlist (EXT-X-MEDIA). */
  _hlsAudioList() {
    const hls = this.hls;
    if (!hls || !Array.isArray(hls.audioTracks) || !hls.audioTracks.length) return [];
    return hls.audioTracks.map((t, i) => {
      const code = normLang(t.lang || t.name || "");
      const label = t.name || (code && langName(code)) || t.lang || `Track ${i + 1}`;
      return { idx: i, code, label };
    });
  }

  /** Auto-pick the English rendition in an HLS master playlist (unless the user picked one). */
  _syncHlsAudioTracks() {
    const tracks = this._hlsAudioList();
    if (!tracks.length || !this.hls) return;
    const curIdx = this.hls.audioTrack;
    const cur = tracks.find((t) => t.idx === curIdx) || tracks[0];
    this.audioInfo = { mode: "renditions", tracks, selected: cur.code };
    if (!this._audioManual) {
      const pick = tracks.find((t) => t.code === "en");
      if (pick) {
        if (this.hls.audioTrack !== pick.idx) {
          try {
            this.hls.audioTrack = pick.idx;
          } catch {}
        }
        this.audioInfo.selected = pick.code;
      }
    }
    this._updateBadges();
    if (this.sheetOpen === "audio") this.openSheet("audio", { focusIdx: this._sheetFocusIdx });
  }

  _onHlsAudioSwitched() {
    if (!this.hls) return;
    const tracks = this._hlsAudioList();
    const t = tracks.find((x) => x.idx === this.hls.audioTrack);
    if (!t) return;
    if (this.audioInfo.mode !== "renditions") this.audioInfo = { mode: "renditions", tracks, selected: t.code };
    else this.audioInfo.selected = t.code;
    this._updateBadges();
    if (this.sheetOpen === "audio") this.openSheet("audio", { focusIdx: this._sheetFocusIdx });
  }

  /** Native HLS audio tracks (browsers that expose video.audioTracks). */
  _syncNativeAudioTracks() {
    const list = this.video && this.video.audioTracks;
    if (!list || !list.length || this.hls) return;
    const tracks = Array.from(list).map((t, i) => {
      const code = normLang(t.language || t.label || "");
      return { idx: i, code, label: t.label || (code && langName(code)) || t.language || `Track ${i + 1}` };
    });
    if (tracks.length < 2) return;
    this.audioInfo = { mode: "native", tracks, selected: "" };
    let pick = null;
    if (!this._audioManual) pick = tracks.find((t) => t.code === "en") || null;
    if (pick) {
      for (let i = 0; i < list.length; i++) {
        try {
          list[i].enabled = i === pick.idx;
        } catch {}
      }
      this.audioInfo.selected = pick.code;
    } else {
      const on = tracks.find((t) => list[t.idx] && list[t.idx].enabled) || tracks[0];
      this.audioInfo.selected = on.code;
    }
    this._updateBadges();
  }

  _currentAudioLabel() {
    const info = this.audioInfo;
    if (!info || !info.tracks || !info.tracks.length) return "";
    if (info.mode === "renditions" && this.hls) {
      const t = info.tracks.find((x) => x.idx === this.hls.audioTrack) || info.tracks.find((x) => x.code === info.selected);
      return t ? t.label : "";
    }
    const t = info.tracks.find((x) => x.code === info.selected);
    return t ? t.label : "";
  }

  /** Pick an audio track from the Audio sheet. */
  selectAudioTrack(track) {
    if (!track) return;
    const info = this.audioInfo;
    if (!info) return;
    if (info.mode === "renditions" && this.hls) {
      this._audioManual = true;
      if (this.hls.audioTrack !== track.idx) {
        try {
          this.hls.audioTrack = track.idx;
        } catch {}
      }
      info.selected = track.code;
      this._updateBadges();
      toast(`Audio: ${track.label}`);
      return;
    }
    if (info.mode === "native" && this.video.audioTracks) {
      this._audioManual = true;
      const list = this.video.audioTracks;
      for (let i = 0; i < list.length; i++) {
        try {
          list[i].enabled = i === track.idx;
        } catch {}
      }
      info.selected = track.code;
      this._updateBadges();
      toast(`Audio: ${track.label}`);
      return;
    }
    if (info.mode === "ts") {
      if (track.code === info.selected) return;
      const cur = this.current;
      if (!cur) return;
      const t = isFinite(this.video.currentTime) ? this.video.currentTime : 0;
      this._audioManual = true;
      info.selected = track.code;
      this._updateBadges();
      toast(`Audio: ${track.label}`);
      // Reload through the proxy, which keeps only the English audio track in the MPEG-TS.
      this.loadStream(cur.section, cur.index, { startAt: t, keepAudio: true });
    }
  }

  // -------------------------------------------------------------------------
  // Subtitles
  // -------------------------------------------------------------------------

  _isAnime() {
    return !!(this.ctx && this.ctx.item && (this.ctx.item.source === "miruro" || this.ctx.item.isAnime));
  }

  async _autoSubtitle() {
    // Only run once per stream load.
    if (this._autoSubFor === this.current) return;
    this._autoSubFor = this.current;
    const cur = this.current;
    const pref = store.settings.subLang || "en";
    const anime = this._isAnime();
    const sdhOnly = store.settings.subSdhOnly !== false;
    const english = (this.currentSubs || []).filter((s) => !s.language || normLang(s.language) === "en");
    if (pref === "off" || !english.length) return;
    // Anime: SDH subtitles only (when any track is marked SDH).
    const subs = anime && sdhOnly ? pickAnimeSubtitles(english, true, true) : english;
    const ordered = [];
    const push = (arr) => {
      for (const s of arr) if (s && !ordered.includes(s)) ordered.push(s);
    };
    push(subs.filter((s) => s.language === "en"));
    push(subs);
    const run = (this._autoSubRun = (this._autoSubRun || 0) + 1);
    const moveFront = (s) => {
      // Put the track that loaded first in the Subtitles sheet; dead tracks move down.
      const list = this.currentSubs || [];
      const at = list.indexOf(s);
      if (at > 0) this.currentSubs = [s, ...list.slice(0, at), ...list.slice(at + 1)];
    };

    // Anime with SDH only and no SDH name in the stream: read the files and
    // keep the English track whose text looks most like SDH.
    const labeledSdh = anime && sdhOnly && ordered.some((s) => isSdhSubtitle(s));
    if (anime && sdhOnly && !labeledSdh) {
      let best = null;
      for (const s of ordered.slice(0, 4)) {
        if (this.current !== cur || this.subTrack || this._autoSubRun !== run) return;
        let cues = null;
        try {
          cues = await fetchSubtitleCues(s, s.headers || {});
        } catch {
          try {
            cues = await fetchSubtitleCues(s, (cur.stream && cur.stream.headers) || {});
          } catch {
            cues = null;
          }
        }
        if (this.current !== cur || this._autoSubRun !== run) return;
        if (!cues || !cues.length) continue;
        const info = sdhInfo(cues);
        if (!best || info.ratio > best.info.ratio) best = { s, cues, info };
        if (info.sdh) break;
      }
      if (best && this.current === cur && !this.subTrack && this._autoSubRun === run) {
        this._sdhFallback = !best.info.sdh;
        const ok = await this.setSubtitle(best.s, { silent: true, cues: best.cues });
        if (ok) moveFront(best.s);
      }
      return;
    }
    for (const s of ordered.slice(0, 5)) {
      if (this.current !== cur || this.subTrack || this._autoSubRun !== run) return;
      const ok = await this.setSubtitle(s, { silent: true });
      if (this._autoSubRun !== run) return;
      if (ok) {
        moveFront(s);
        return;
      }
    }
  }

  /** Load a subtitle track. Returns true when cues were loaded (or turned off). */
  async setSubtitle(sub, opts = {}) {
    // A user pick (or Off) cancels any auto-subtitle probe still in flight.
    if (!sub || !opts.silent) this._autoSubRun = (this._autoSubRun || 0) + 1;
    const token = ++this.subToken;
    this.subTrack = sub || null;
    this.subCues = [];
    this.subCuesRaw = [];
    this.subSync = null;
    this._lastSubText = "";
    this.subtitleTextEl.textContent = "";
    if (this._autoSyncTimer) {
      clearTimeout(this._autoSyncTimer);
      this._autoSyncTimer = 0;
    }
    if (!sub) {
      if (!opts.silent) toast("Subtitles off");
      return true;
    }
    try {
      let cues = opts.cues || null;
      if (!cues) {
        try {
          cues = await fetchSubtitleCues(sub, sub.headers || {});
        } catch (e) {
          const fallbackHeaders = this.current && this.current.stream.headers ? this.current.stream.headers : {};
          cues = await fetchSubtitleCues(sub, fallbackHeaders);
        }
      }
      if (token !== this.subToken) return false;
      this.subCuesRaw = cues || [];
      if (!this.subCuesRaw.length) {
        if (!opts.silent) toast("This subtitle file is empty");
        if (token === this.subToken) this.subTrack = null;
        return false;
      }
      // Use the saved auto-sync timing of this file when there is one.
      const saved = getSavedSync(sub.file);
      this.subSync = saved && Math.abs(saved.offset) < 30 ? saved : null;
      this.subCues = applySyncToCues(this.subCuesRaw, this.subSync);
      if (!opts.silent) {
        const lang = sub.language ? langName(sub.language) : "";
        const extra = lang && String(sub.label || "").toLowerCase() !== lang.toLowerCase() ? ` (${lang})` : "";
        toast(`Subtitles: ${sub.label}${extra}${sub.provider ? ` · ${sub.provider}` : ""}${sub.sdh ? " · SDH" : ""}`);
      }
      if (!opts.noAutoSync) this._maybeAutoSync(sub);
      return true;
    } catch (e) {
      if (token === this.subToken) {
        this.subTrack = null;
        if (!opts.silent) toast("Subtitle failed to load");
      }
      return false;
    }
  }

  /** Start the automatic subtitle sync once the video is playing and past the intro. */
  _maybeAutoSync(sub, attempt = 0) {
    if (!sub || !sub.file) return;
    if (store.settings.subAutoSync === false) return;
    if (this._autoSyncFor === sub.file) return;
    this._autoSyncFor = sub.file;
    if (this._autoSyncTimer) clearTimeout(this._autoSyncTimer);
    const run = () => {
      this._autoSyncTimer = 0;
      if (!this.isOpen || !this.subTrack || this.subTrack.file !== sub.file || this._syncingSubs) return;
      if (this.video.paused || this.video.readyState < 2) {
        if (attempt < 10) this._autoSyncTimer = setTimeout(() => this._maybeAutoSync(sub, attempt + 1), 2500);
        return;
      }
      if ((Number(this.video.currentTime) || 0) < 4) {
        if (attempt < 12) this._autoSyncTimer = setTimeout(() => this._maybeAutoSync(sub, attempt + 1), 3000);
        return;
      }
      if (this.subSync) return; // already synced and saved
      this._autoSyncFor = null; // allow another run after a pick
      this.syncSubtitlesNow({ manual: false }).then(() => {
        this._autoSyncFor = this.subTrack ? this.subTrack.file : null;
      });
    };
    this._autoSyncTimer = setTimeout(run, 1800);
  }

  /** Sync the current subtitles to the audio (ElevenLabs proxy, then audio analysis). */
  async syncSubtitlesNow(opts = {}) {
    const manual = !!opts.manual;
    const sub = this.subTrack;
    if (!sub || !this.subCuesRaw.length) {
      if (manual) toast("Turn on an English subtitle first");
      return { ok: false, error: "no_subtitle" };
    }
    if (this._syncingSubs) return { ok: false, error: "busy" };
    this._syncingSubs = true;
    const token = this.subToken;
    if (manual) toast("Listening to the audio… (about 10 s)");
    let res;
    try {
      res = await runAudioSync({
        video: this.video,
        cues: this.subCuesRaw,
        key: store.settings.elevenLabsKey || "",
        language: "en",
        seconds: 10,
      });
    } catch (e) {
      res = { ok: false, error: "Audio sync failed" };
    }
    this._syncingSubs = false;
    if (token !== this.subToken || !this.subTrack || this.subTrack.file !== sub.file) return { ok: false, error: "changed" };
    if (res && res.ok) {
      const entry = { offset: res.offset, scale: res.scale || 1, method: res.method || "audio" };
      saveSync(sub.file, entry);
      this.subSync = { ...entry, at: Date.now() };
      this.subCues = applySyncToCues(this.subCuesRaw, this.subSync);
      this._lastSubText = "";
      const via = res.method === "elevenlabs" ? "ElevenLabs" : "audio analysis";
      toast(`Subtitles synced: ${syncLabel(this.subSync)} (${via})`, 4200);
    } else if (manual) {
      toast((res && res.error) || "Could not sync the subtitles", 4500);
    }
    return res;
  }

  resetAutoSync() {
    const sub = this.subTrack;
    if (!sub) return;
    clearSync(sub.file);
    this.subSync = null;
    this.subCues = this.subCuesRaw.slice();
    this._lastSubText = "";
    toast("Auto-sync removed");
  }

  // -------------------------------------------------------------------------
  // Overlays
  // -------------------------------------------------------------------------

  setLoading(on, text) {
    this.loadingEl.hidden = !on;
    this.loadingEl.classList.toggle("hidden", !on);
    if (text) this.loadingText.textContent = text;
  }

  showError(msg) {
    this._errorShown = true;
    this.setLoading(false);
    this.hideDock();
    this.dismissNext(true);
    this.errorTextEl.textContent = msg || "Playback error";
    this.errorEl.hidden = false;
    this.errorEl.classList.remove("hidden");
    spatial.focus(this.errRetryBtn, { instant: true });
  }

  hideError() {
    this._errorShown = false;
    this.errorEl.hidden = true;
    this.errorEl.classList.add("hidden");
  }

  showDock(focusSel, opts = {}) {
    if (!this.isOpen || this.sheetOpen) return;
    if (this._errorShown) {
      if (focusSel) spatial.focus(this.errRetryBtn, { instant: true });
      return;
    }
    const peek = !!opts.peek;
    if (peek && this.dockVisible && !this._dockPeek) {
      this._armDockAutoHide();
      return;
    }
    this.dockVisible = true;
    this._dockPeek = peek;
    this.dockEl.hidden = false;
    this.dockEl.classList.remove("hidden");
    this.topEl.hidden = false;
    this.topEl.classList.remove("hidden");
    this.root.classList.add("dock-open");
    this.root.classList.toggle("dock-peek", peek);
    // The top bar stays out of D-pad reach while controls are open (remote Back closes the player).
    this.topEl.setAttribute("data-nav-skip", "1");
    if (peek) this.dockEl.setAttribute("data-nav-skip", "1");
    else this.dockEl.removeAttribute("data-nav-skip");
    this._lastDock = { cur: "", dur: "", pct: -1 };
    this._updateDockMeta(true);
    spatial.setScope(this.root);
    if (!peek) {
      const el = (focusSel && this.root.querySelector(focusSel)) || this._firstDockButton();
      if (el) spatial.focus(el, { instant: true });
    }
    this._armDockAutoHide();
  }

  hideDock() {
    this._clearDockTimer();
    if (this._scrub) this._leaveScrub(true);
    this.dockVisible = false;
    this._dockPeek = false;
    this.dockEl.hidden = true;
    this.dockEl.classList.add("hidden");
    this.dockEl.removeAttribute("data-nav-skip");
    this.topEl.hidden = true;
    this.topEl.classList.add("hidden");
    this.topEl.removeAttribute("data-nav-skip");
    this.root.classList.remove("dock-open");
    this.root.classList.remove("dock-peek");
    const ae = document.activeElement;
    if (ae && (this.dockEl.contains(ae) || this.topEl.contains(ae))) {
      try {
        ae.blur();
      } catch {}
    }
  }

  _firstDockButton() {
    const list = this.dockEl.querySelectorAll(".dock-btn");
    for (const b of list) if (!b.hidden) return b;
    return this.playBtn;
  }

  _clearDockTimer() {
    if (this._dockTimer) {
      clearTimeout(this._dockTimer);
      this._dockTimer = 0;
    }
  }

  /** Hide the control bar after a few seconds of playback with no input. */
  _armDockAutoHide() {
    this._clearDockTimer();
    if (!this.isOpen || !this.dockVisible || this.sheetOpen || this._errorShown || this.nextOverlayVisible) return;
    if (this.video.paused || this.video.ended) return;
    const ms = this._dockPeek ? 4500 : 5000;
    this._dockTimer = setTimeout(() => {
      this._dockTimer = 0;
      if (!this.isOpen || !this.dockVisible || this.sheetOpen || this._errorShown || this.nextOverlayVisible) return;
      if (this.video.paused || this.video.ended) return;
      this.hideDock();
    }, ms);
  }

  _bumpDock() {
    if (this.dockVisible && !this._dockPeek) this._armDockAutoHide();
  }

  _updateDockMeta(force) {
    const v = this.video;
    const t = v.currentTime || 0;
    const d = isFinite(v.duration) ? v.duration : 0;
    const cur = fmtTime(t);
    const dur = d > 0 ? fmtTime(d) : "--:--";
    const pct = d > 0 ? Math.max(0, Math.min(100, (t / d) * 100)) : 0;
    const pctRounded = Math.round(pct * 10) / 10;
    const last = this._lastDock;
    if (force || cur !== last.cur) {
      this.dockCurEl.textContent = cur;
      last.cur = cur;
    }
    if (force || dur !== last.dur) {
      this.dockDurEl.textContent = dur;
      last.dur = dur;
    }
    if (force || pctRounded !== last.pct) {
      this.dockFillEl.style.width = pct.toFixed(1) + "%";
      this.dockKnobEl.style.left = pct.toFixed(1) + "%";
      this.dockProgressEl.setAttribute("aria-valuenow", String(Math.round(pct)));
      last.pct = pctRounded;
    }
    this._updateDockExtras();
    this._updateDockIndicators();
    this._updatePlayBtn();
    if (this.nextBtn) this.nextBtn.hidden = this.nextEpNumber == null;
    if (this.episodesBtn) this.episodesBtn.hidden = !this._hasEpisodes();
  }

  /** Buffered bar and intro/outro marks on the progress bar. */
  _updateDockExtras() {
    const v = this.video;
    const d = isFinite(v.duration) ? v.duration : 0;
    if (this.dockBufEl && d > 0) {
      let end = 0;
      try {
        const b = v.buffered;
        for (let i = 0; i < b.length; i++) {
          const s = b.start(i);
          const e = b.end(i);
          if (v.currentTime >= s - 0.5 && v.currentTime <= e + 0.5 && e > end) end = e;
        }
        if (!end) for (let i = 0; i < b.length; i++) end = Math.max(end, b.end(i));
      } catch {}
      const pct = Math.max(0, Math.min(100, (end / d) * 100));
      const key = Math.round(pct * 2) / 2;
      if (key !== this._lastBuf) {
        this._lastBuf = key;
        this.dockBufEl.style.width = pct.toFixed(1) + "%";
      }
    }
    if (this.dockMarksEl) {
      const sk = (this.ctx && this.ctx.result && this.ctx.result.skip) || {};
      const sig = `${sk.intro ? sk.intro.start + ":" + sk.intro.end : ""}|${sk.outro ? sk.outro.start + ":" + sk.outro.end : ""}|${d > 0 ? d.toFixed(0) : 0}`;
      if (sig !== this._lastMarksSig) {
        this._lastMarksSig = sig;
        let html = "";
        if (d > 0) {
          for (const k of ["intro", "outro"]) {
            const r = sk[k];
            if (!r || !(r.end > r.start)) continue;
            const left = Math.max(0, Math.min(100, (r.start / d) * 100));
            const width = Math.max(0.6, Math.min(100 - left, ((r.end - r.start) / d) * 100));
            html += `<em class="dock-mark ${k}" style="left:${left.toFixed(2)}%;width:${width.toFixed(2)}%"></em>`;
          }
        }
        this.dockMarksEl.innerHTML = html;
      }
    }
  }

  _updatePlayBtn() {
    if (!this.playBtn) return;
    const paused = this.video.paused || this.video.ended || !this.current;
    const want = paused ? "play" : "pause";
    if (this._playIconState === want) return;
    this._playIconState = want;
    this.playBtn.innerHTML = `${icon(want)}<span>${paused ? "Play" : "Pause"}</span>`;
    this.playBtn.setAttribute("aria-label", paused ? "Play" : "Pause");
  }

  /** Pausing brings the control bar up, focused on Play so OK resumes at once. */
  _onPause() {
    if (!this.isOpen || this._closing || this._switching || this._switchingEp || this._errorShown || !this.current) return;
    if (this.video.readyState < 2) return;
    if (this.sheetOpen) return;
    if (!this.dockVisible || this._dockPeek) this.showDock("[data-act='toggle-play']");
    else this._clearDockTimer();
  }

  _onVideoClick() {
    if (!this.isOpen || this.sheetOpen || this._errorShown) return;
    if (this.dockVisible && !this._dockPeek) this.hideDock();
    else this.showDock("[data-act='toggle-play']");
  }

  _dockAction(act, delta) {
    if (act === "toggle-play") this.togglePlay();
    else if (act === "seek") this.seekBy(Number(delta) || 0);
    else if (act === "next-ep") this.nextEpisode();
    else if (act === "seek-bar") this._startScrub();
  }

  _seekFromClick(e) {
    const v = this.video;
    if (!this.current || !isFinite(v.duration) || v.duration <= 0) return;
    const bar = this.dockFillEl.parentElement;
    const r = bar.getBoundingClientRect();
    if (!r.width) return;
    const ratio = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
    const t = ratio * v.duration;
    try {
      v.currentTime = t;
    } catch {}
    if (this._scrub) this._scrub.target = t;
    this._updateDockMeta(true);
  }

  // -------------------------------------------------------------------------
  // Slow scrub (the Seek button or the progress bar itself)
  // -------------------------------------------------------------------------

  _isScrubbing() {
    return !!(this._scrub && this._scrub.active);
  }

  /** Seek button: move remote focus to the progress bar and pause for scrubbing. */
  _startScrub() {
    const v = this.video;
    if (!this.current || !isFinite(v.duration) || v.duration <= 0) {
      toast("The video is still loading");
      return;
    }
    this._clearDockTimer();
    spatial.focus(this.dockProgressEl, { scroll: false });
    if (!this._scrub) this._enterScrub();
  }

  /** Progress bar gets focus: pause and let Left/Right move slowly through the video. */
  _enterScrub() {
    if (!this.isOpen || this.sheetOpen || this._errorShown || !this.current) return;
    if (this._scrub && this._scrub.active) return;
    const v = this.video;
    if (!isFinite(v.duration) || v.duration <= 0) return;
    if (!this.dockVisible || this._dockPeek) return;
    this._scrub = {
      active: true,
      wasPlaying: !v.paused && !v.ended,
      target: v.currentTime || 0,
      hold: 0,
      repeat: 0,
    };
    this._clearDockTimer();
    if (!v.paused && !v.ended) {
      try {
        v.pause();
      } catch {}
    }
    this.root.classList.add("scrubbing");
    if (this.dockScrubTip) {
      this.dockScrubTip.hidden = false;
      this.dockScrubTip.classList.remove("hidden");
    }
    this._updateDockMeta(true);
  }

  /** Leave the progress bar: stop the hold timer and resume if it was playing. */
  _leaveScrub(resume = true) {
    const s = this._scrub;
    if (!s) return;
    s.active = false;
    if (s.hold) clearTimeout(s.hold);
    if (s.repeat) clearInterval(s.repeat);
    this._scrub = null;
    this.root.classList.remove("scrubbing");
    if (this.dockScrubTip) {
      this.dockScrubTip.hidden = true;
      this.dockScrubTip.classList.add("hidden");
    }
    const v = this.video;
    if (resume && s.wasPlaying && v.paused && !v.ended && this.isOpen && !this._errorShown) {
      const p = v.play();
      if (p && p.catch) p.catch(() => {});
    }
    if (this.dockVisible && !this.sheetOpen) this._armDockAutoHide();
  }

  _scrubBy(delta) {
    const s = this._scrub;
    const v = this.video;
    if (!s || !s.active) return;
    const d = isFinite(v.duration) ? v.duration : 0;
    if (d <= 0) return;
    const base = v.paused ? (Number.isFinite(s.target) ? s.target : v.currentTime || 0) : v.currentTime || s.target || 0;
    const next = Math.max(0, Math.min(d - 0.5, base + delta));
    s.target = next;
    try {
      v.currentTime = next;
    } catch {}
    this._updateDockMeta(true);
  }

  /** One step at once; holding the key keeps moving every 150 ms after a short delay. */
  _scrubHoldStart(delta) {
    this._scrubBy(delta);
    const s = this._scrub;
    if (!s) return;
    if (s.hold) clearTimeout(s.hold);
    if (s.repeat) clearInterval(s.repeat);
    s.hold = setTimeout(() => {
      s.hold = 0;
      s.repeat = setInterval(() => {
        if (this._scrub && this._scrub.active) this._scrubBy(delta);
      }, 150);
    }, 420);
  }

  _scrubHoldStop() {
    const s = this._scrub;
    if (!s) return;
    if (s.hold) {
      clearTimeout(s.hold);
      s.hold = 0;
    }
    if (s.repeat) {
      clearInterval(s.repeat);
      s.repeat = 0;
    }
  }

  /** OK on the progress bar: play or pause right at the chosen time. */
  _scrubTogglePlay() {
    const v = this.video;
    const play = v.paused || v.ended;
    if (play) {
      const p = v.play();
      if (p && p.catch) p.catch(() => {});
    } else {
      v.pause();
    }
    if (this._scrub) {
      this._scrub.wasPlaying = play;
      this._scrub.target = v.currentTime || this._scrub.target;
    }
    this._updatePlayBtn();
    this._flash(`<span class="pulse-ring">${icon(play ? "play" : "pause")}</span>`);
  }

  _flash(html) {
    const el = this.pulseEl;
    if (!el) return;
    el.innerHTML = html;
    el.classList.remove("show");
    void el.offsetWidth;
    el.classList.add("show");
    clearTimeout(this._pulseTimer);
    this._pulseTimer = setTimeout(() => el.classList.remove("show"), 720);
  }

  /** Set playback speed. Stores the choice unless opts.silent is set. */
  applySpeed(rate, opts = {}) {
    const r = Math.max(0.25, Math.min(2, Number(rate) || 1));
    if (!opts.silent) {
      store.settings.speed = r;
      store.saveSettings();
      toast(`Speed: ${r === 1 ? "1× (Normal)" : r + "×"}`);
    }
    try {
      this.video.defaultPlaybackRate = r;
      if (this.video.playbackRate !== r) this.video.playbackRate = r;
    } catch {}
  }

  // -------------------------------------------------------------------------
  // Sheets (sources, episodes, subtitles, audio, quality, upscaler, spatial)
  // -------------------------------------------------------------------------

  openSheet(kind, opts = {}) {
    if (!this.isOpen) return;
    const built = this._buildSheet(kind);
    if (!built) {
      toast("Nothing to show here");
      return;
    }
    this.hideDock();
    this.sheetOpen = kind;
    this.sheetTitleEl.textContent = built.title;
    this.sheetListEl.innerHTML = built.html;
    this._sheetHandlers = built.handlers;
    this.sheetEl.hidden = false;
    this.sheetEl.classList.remove("hidden");
    this.sheetBackdrop.hidden = false;
    this.sheetBackdrop.classList.remove("hidden");
    spatial.setScope(this.sheetEl);
    let active = null;
    if (opts.focusIdx != null) active = this.sheetListEl.querySelector(`.sheet-item[data-idx="${Number(opts.focusIdx)}"]`);
    if (!active || active.disabled) {
      active = this.sheetListEl.querySelector(".sheet-item.active") || this.sheetListEl.querySelector(".sheet-item:not([disabled])") || this.sheetCloseBtn;
    }
    const anyActive = this.sheetListEl.querySelector(".sheet-item:focus");
    this._sheetFocusIdx = active && active.dataset && active.dataset.idx != null ? Number(active.dataset.idx) : null;
    spatial.focus(active || anyActive, { instant: true });
  }

  closeSheet(opts = {}) {
    if (!this.sheetOpen) return;
    const kind = this.sheetOpen;
    this.sheetOpen = null;
    this._sheetHandlers = [];
    this.sheetEl.hidden = true;
    this.sheetEl.classList.add("hidden");
    this.sheetBackdrop.hidden = true;
    this.sheetBackdrop.classList.add("hidden");
    spatial.setScope(this.isOpen ? this.root : null);
    // A sub-page opened from Player settings returns to that menu on Back/Close.
    if (opts.back && this._sheetParent) {
      const parent = this._sheetParent;
      const idx = this._sheetParentIdx;
      this._sheetParent = null;
      this._sheetParentIdx = null;
      this.openSheet(parent, idx != null ? { focusIdx: idx } : {});
      return;
    }
    this._sheetParent = null;
    this._sheetParentIdx = null;
    if (opts.restoreDock) {
      if (this._errorShown) spatial.focus(this.errRetryBtn, { instant: true });
      else {
        const dockKind = ["speed", "qualitypref", "options", "upscaler", "spatial"].includes(kind) ? "more" : kind;
        this.showDock(`[data-sheet='${dockKind}']`);
      }
    }
  }

  _buildSheet(kind) {
    const parts = [];
    const handlers = [];
    const add = (it) => {
      const idx = handlers.length;
      handlers.push(it.onSelect);
      parts.push(
        `<button class="sheet-item${it.active ? " active" : ""}${it.cls ? " " + it.cls : ""}" data-idx="${idx}"${it.disabled ? " disabled" : ""}>${it.html}</button>`
      );
    };
    const group = (label) => parts.push(`<div class="sheet-group">${esc(label)}</div>`);
    const note = (text) => parts.push(`<div class="sheet-note">${esc(text)}</div>`);
    const done = (title) => ({ title, html: parts.join(""), handlers });

    if (kind === "more") {
      const s = store.settings;
      const speed = Number(s.speed) || 1;
      const upscaler = s.upscaler === "off" ? "Off" : optionName(UPSCALER_MODES, s.upscaler);
      const spatialName = s.spatial === "off" ? "Off" : optionName(SPATIAL_MODES, s.spatial);
      const optionsSummary = `${s.autoSkip ? "Auto-skip on" : "Auto-skip off"} · ${s.autoplayNext ? "Autoplay on" : "Autoplay off"}`;
      const child = (label, value, target, grp) => {
        if (grp) group(grp);
        const idx = handlers.length;
        add({
          active: false,
          html: `<span class="sheet-main">${esc(label)}</span><span class="sheet-sub">${esc(value)}</span>`,
          onSelect: () => {
            this._sheetParent = "more";
            this._sheetParentIdx = idx;
            this.openSheet(target);
          },
        });
      };
      child("Playback speed", speed === 1 ? "1× (Normal)" : speed + "×", "speed", "Playback");
      child("Preferred quality", optionName(QUALITY_PREFS, s.qualityPref), "qualitypref");
      child("Player options", optionsSummary, "options");
      child("Upscaler", upscaler, "upscaler", "Picture and sound");
      child("Spatial audio", spatialName, "spatial");
      return done("Player settings");
    }

    if (kind === "sources") {
      const res = this.result;
      if (!res) return null;
      const sections = res.sections || [];
      if (!sections.length) {
        note("No sources are turned on. Turn a site back on in Settings > Sources.");
      } else {
        note("Grouped by site, then by source. Every stream is listed.");
      }
      // Name of the source (host / server) a stream comes from, inside its site.
      const sourceName = (st, sec) => {
        let name = "";
        if (st.source === "miruro") name = st.serverName || st.provider || sec.name;
        else if (st.source === "meowtv") {
          const parts = String(st.provider || "").split("·");
          name = parts[parts.length - 1].trim() || st.label || sec.name;
        } else if (st.source === "catflix") name = st.provider || sec.name;
        else name = st.serverName || st.server || st.provider || sec.name;
        return String(name || sec.name).trim() || sec.name;
      };
      for (const sec of sections) {
        const streams = sec.streams || [];
        const count = streams.length;
        // Every checked site stays visible, with its own sticky header.
        parts.push(
          `<div class="sheet-group sheet-site-head"><span class="badge ${esc(sec.id)}">${esc(sec.name)}</span><span class="sheet-site-count">${count ? `${count} stream${count === 1 ? "" : "s"}` : "No stream"}</span></div>`
        );
        if (!count) {
          parts.push(`<div class="sheet-note site-empty">No working stream from this site right now. Try another site or try again later.</div>`);
          continue;
        }
        // Split the site's streams by their source so each source website is its own group.
        const groups = new Map();
        streams.forEach((st, i) => {
          const name = sourceName(st, sec);
          if (!groups.has(name)) groups.set(name, []);
          groups.get(name).push({ st, i });
        });
        for (const [name, list] of groups) {
          parts.push(
            `<div class="sheet-source-head"><span class="sheet-source-name">${esc(name)}</span><span class="sheet-source-count">${list.length} stream${list.length === 1 ? "" : "s"}</span></div>`
          );
          for (const { st, i } of list) {
            const active = !!this.current && this.current.section === sec && this.current.index === i;
            let main = "";
            let sub = "";
            if (st.source === "miruro") {
              main = [st.audioLabel, st.quality].filter(Boolean).join(" · ") || st.label || "Stream";
              sub = st.provider && st.provider.toLowerCase() !== name.toLowerCase() ? st.provider : st.format ? String(st.format).toUpperCase() : "";
            } else if (st.source === "meowtv") {
              main = [st.audioLabel || st.label || "Stream", st.quality].filter(Boolean).join(" · ");
              sub = st.kind === "hls" ? "HLS" : "";
            } else if (st.source === "catflix") {
              main = [st.label || "Stream", st.audioLabel].filter(Boolean).join(" · ");
              sub = st.kind === "hls" ? "HLS" : "";
            } else {
              main = [st.audioLabel || st.label || "Stream", st.quality].filter(Boolean).join(" · ");
              sub = st.provider && st.provider !== name ? st.provider : st.kind === "hls" ? "HLS" : "";
            }
            if (sub && sub.toLowerCase() === String(main).toLowerCase()) sub = "";
            add({
              active,
              cls: "sheet-stream",
              html: `<span class="sheet-main">${esc(main)}</span>${sub ? `<span class="sheet-sub">${esc(sub)}</span>` : ""}`,
              onSelect: () => {
                this.closeSheet();
                this.loadStream(sec, i, { keepTime: true });
              },
            });
          }
        }
      }
      return done("Sources");
    }

    if (kind === "episodes") {
      const eps = this.episodesList || [];
      if (!eps.length) {
        note("No episode list is available for this title.");
        return done("Episodes");
      }
      const seasonKey = this.ctx.item && this.ctx.item.source === "miruro" ? 1 : this.ctx.season || 1;
      for (const e of eps) {
        const n = Number(e.number);
        const watched = !!(this.ctx.item && store.isWatched(this.ctx.item.key, seasonKey, n));
        const meta = [watched ? "Watched" : "", e.title || ""].filter(Boolean).join(" · ");
        add({
          active: n === Number(this.ctx.episode),
          html: `<span class="sheet-main">Episode ${esc(n)}${watched ? ` <span class="sheet-tick" aria-label="Watched">✓</span>` : ""}</span><span class="sheet-sub">${esc(meta)}</span>`,
          onSelect: () => {
            this.closeSheet();
            this.switchEpisode(n);
          },
        });
      }
      return done("Episodes");
    }

    if (kind === "subtitles") {
      const s = store.settings;
      const scale = (Number(s.subSize) || 100) / 100;
      const bg = Math.max(0, Math.min(1, Number(s.subBg) || 0));
      parts.push(
        `<div class="sheet-preview" aria-hidden="true"><span class="sheet-preview-text" style="font-size:${Math.max(14, Math.round(19 * scale))}px;background:rgba(0,0,0,${bg})">Sample subtitle text</span></div>`
      );
      group("Tracks");
      add({ active: !this.subTrack, html: `<span class="sheet-main">Off</span>`, onSelect: () => { this.closeSheet({ restoreDock: true }); this.setSubtitle(null); } });
      const anime = this._isAnime();
      const sdhOnly = store.settings.subSdhOnly !== false;
      const englishSubs = (this.currentSubs || []).filter((s) => !s.language || normLang(s.language) === "en");
      const subs = pickAnimeSubtitles(englishSubs, anime, sdhOnly);
      const anySdhLabel = englishSubs.some((s) => isSdhSubtitle(s));
      for (const sub of subs) {
        const langLabel = langName(sub.language) || "";
        let label = String(sub.label || "Subtitle").trim();
        if (!sub.provider && langLabel && label.toLowerCase() === langLabel.toLowerCase()) label = "Standard";
        add({
          active: !!this.subTrack && this.subTrack.file === sub.file,
          html: `${sub.sdh ? '<span class="badge sdh">SDH</span>' : `<span class="badge">${esc(sub.provider || langLabel || "Sub")}</span>`}<span class="sheet-main">${esc(label)}</span>${sub.provider && sub.sdh ? `<span class="sheet-sub">${esc(sub.provider)}</span>` : ""}`,
          onSelect: () => {
            this.closeSheet({ restoreDock: true });
            this.setSubtitle(sub);
          },
        });
      }
      if (!subs.length) note(anime && sdhOnly ? "No SDH subtitles were found for this stream." : "No English subtitles were found for this stream.");
      if (anime && sdhOnly) {
        parts.push(
          `<p class="sheet-note">${anySdhLabel ? "Anime subtitles: SDH only. SDH tracks describe sounds and line up with what is said." : "Anime subtitles: SDH only. No track is named SDH, so the English track whose text looks most like SDH was picked."}</p>`
        );
      }
      group("Auto sync");
      {
        const syncIdx = handlers.length;
        const syncOn = store.settings.subAutoSync !== false;
        add({
          active: false,
          html: `<span class="sheet-main">${this._syncingSubs ? "Syncing subtitles…" : "Sync subtitles to audio"}</span><span class="sheet-sub">${this.subSync ? esc(syncLabel(this.subSync)) : syncOn ? "ElevenLabs word timing, or audio analysis · automatic" : "ElevenLabs word timing, or audio analysis"}</span>`,
          onSelect: () => {
            if (this._syncingSubs) return;
            this.openSheet("subtitles", { focusIdx: syncIdx });
            this.syncSubtitlesNow({ manual: true }).then(() => {
              if (this.isOpen && this.sheetOpen === "subtitles") this.openSheet("subtitles", { focusIdx: syncIdx });
            });
          },
        });
      }
      if (this.subSync) {
        add({
          active: false,
          html: `<span class="sheet-main">Reset auto-sync</span><span class="sheet-sub">Back to the subtitle file's own timing</span>`,
          onSelect: () => {
            this.resetAutoSync();
            this.openSheet("subtitles");
          },
        });
      }
      group("Style");
      {
        const idx = handlers.length;
        add({
          active: false,
          html: `<span class="sheet-main">Subtitle style</span><span class="sheet-sub">${esc(subColorName(s.subColor))} · ${s.subOutline === false ? "No outline" : "Outline"} · ${esc(subDelayLabel(s.subDelay))}</span>`,
          onSelect: () => {
            this._sheetParent = "subtitles";
            this._sheetParentIdx = idx;
            this.openSheet("substyle");
          },
        });
      }
      group("Text size");
      SUB_SIZE_STEPS.forEach((v) => {
        const idx = handlers.length;
        add({
          active: Number(s.subSize) === Number(v),
          html: `<span class="sheet-main">${v <= 80 ? "Small" : v <= 100 ? "Normal" : v <= 125 ? "Large" : "Extra large"}</span><span class="sheet-sub">${v}%</span>`,
          onSelect: () => {
            s.subSize = v;
            store.saveSettings();
            applySubtitleStyle();
            toast(`Subtitle size: ${v}%`);
            this.openSheet("subtitles", { focusIdx: idx });
          },
        });
      });
      group("Background box");
      SUB_BG_STEPS.forEach((v) => {
        const idx = handlers.length;
        add({
          active: Number(s.subBg) === Number(v),
          html: `<span class="sheet-main">${esc(subBgLabel(v))}</span>`,
          onSelect: () => {
            s.subBg = v;
            store.saveSettings();
            applySubtitleStyle();
            toast(`Subtitle background: ${subBgLabel(v)}`);
            this.openSheet("subtitles", { focusIdx: idx });
          },
        });
      });
      return done("Subtitles");
    }

    if (kind === "substyle") {
      const s = store.settings;
      const keep = (idx, msg) => {
        store.saveSettings();
        applySubtitleStyle();
        toast(msg);
        this.openSheet("substyle", { focusIdx: idx });
      };
      group("Text colour");
      SUB_COLORS.forEach((c) => {
        const idx = handlers.length;
        add({
          active: s.subColor === c.id,
          html: `<i class="dot" style="background:${c.id}"></i><span class="sheet-main">${esc(c.name)}</span>`,
          onSelect: () => {
            s.subColor = c.id;
            keep(idx, `Subtitle colour: ${c.name}`);
          },
        });
      });
      group("Outline");
      [
        { on: true, name: "Outline on" },
        { on: false, name: "Outline off" },
      ].forEach((o) => {
        const idx = handlers.length;
        add({
          active: (o.on ? s.subOutline !== false : s.subOutline === false),
          html: `<span class="sheet-main">${esc(o.name)}</span>`,
          onSelect: () => {
            s.subOutline = o.on;
            keep(idx, `Subtitle outline: ${s.subOutline ? "On" : "Off"}`);
          },
        });
      });
      group("Sync offset");
      SUB_DELAY_STEPS.forEach((v) => {
        const idx = handlers.length;
        add({
          active: Number(s.subDelay) === Number(v),
          html: `<span class="sheet-main">${v === 0 ? "0s (Synced)" : `${v > 0 ? "+" : ""}${v}s`}</span><span class="sheet-sub">${v === 0 ? "In time with the audio" : v > 0 ? "Subtitles show later" : "Subtitles show earlier"}</span>`,
          onSelect: () => {
            s.subDelay = v;
            keep(idx, `Subtitle sync: ${subDelayLabel(v)}`);
          },
        });
      });
      return done("Subtitle style");
    }

    if (kind === "qualitypref") {
      for (const q of QUALITY_PREFS) {
        add({
          active: store.settings.qualityPref === q.id,
          html: `<span class="sheet-main">${esc(q.name)}</span><span class="sheet-sub">${esc(q.desc || "")}</span>`,
          onSelect: () => {
            this.applyQualityPref(q.id);
            this.closeSheet({ restoreDock: true });
          },
        });
      }
      return done("Preferred quality");
    }

    if (kind === "speed") {
      const cur = Number(store.settings.speed) || 1;
      for (const r of SPEED_STEPS) {
        add({
          active: Math.abs(cur - r) < 0.001,
          html: `<span class="sheet-main">${r === 1 ? "1× (Normal)" : r + "×"}</span><span class="sheet-sub">${r < 1 ? "Slower" : r > 1 ? "Faster" : "Default"}</span>`,
          onSelect: () => {
            this.applySpeed(r);
            this.closeSheet({ restoreDock: true });
          },
        });
      }
      return done("Playback speed");
    }

    if (kind === "options") {
      const s = store.settings;
      group("Playback");
      const i0 = handlers.length;
      add({
        active: !!s.autoSkip,
        html: `<span class="sheet-main">Auto-skip intro / outro</span><span class="sheet-sub">${s.autoSkip ? "On" : "Off"}</span>`,
        onSelect: () => {
          s.autoSkip = !s.autoSkip;
          store.saveSettings();
          toast(`Auto-skip: ${s.autoSkip ? "On" : "Off"}`);
          this.openSheet("options", { focusIdx: i0 });
        },
      });
      const i1 = handlers.length;
      add({
        active: !!s.autoplayNext,
        html: `<span class="sheet-main">Autoplay next episode</span><span class="sheet-sub">${s.autoplayNext ? "On" : "Off"}</span>`,
        onSelect: () => {
          s.autoplayNext = !s.autoplayNext;
          store.saveSettings();
          toast(`Autoplay next: ${s.autoplayNext ? "On" : "Off"}`);
          this.openSheet("options", { focusIdx: i1 });
        },
      });
      const i2 = handlers.length;
      add({
        active: false,
        html: `<span class="sheet-main">Next episode starts when</span><span class="sheet-sub">${Number(s.switchWhen) || 30}s left</span>`,
        onSelect: () => {
          s.switchWhen = stepOption(SWITCH_WHEN_STEPS, s.switchWhen);
          store.saveSettings();
          toast(`Next episode starts with ${s.switchWhen}s left`);
          this.openSheet("options", { focusIdx: i2 });
        },
      });
      group("Languages");
      const i3 = handlers.length;
      add({
        active: false,
        html: `<span class="sheet-main">Subtitle language to load</span><span class="sheet-sub">${esc(SUB_LANG_NAMES[s.subLang] || "English")}</span>`,
        onSelect: () => {
          s.subLang = SUB_LANG_STATES[s.subLang] || "en";
          store.saveSettings();
          toast(`Subtitles to load: ${SUB_LANG_NAMES[s.subLang]}`);
          this.openSheet("options", { focusIdx: i3 });
        },
      });
      const isAnime = !!(this.ctx && this.ctx.item && (this.ctx.item.source === "miruro" || this.ctx.item.isAnime));
      if (isAnime) {
        const i5 = handlers.length;
        add({
          active: false,
          html: `<span class="sheet-main">Anime audio</span><span class="sheet-sub">${s.miruroAudio === "dub" ? "Dub" : "Sub"}</span>`,
          onSelect: () => {
            s.miruroAudio = s.miruroAudio === "sub" ? "dub" : "sub";
            store.saveSettings();
            toast(`Anime audio: ${s.miruroAudio === "dub" ? "Dub" : "Sub"}`);
            this.openSheet("options", { focusIdx: i5 });
          },
        });
      }
      note("These are the same options as Settings, inside the player. Subtitle text size and background are in the Subtitles menu.");
      return done("Player options");
    }

    if (kind === "audio") {
      group("Sound");
      const iMute = handlers.length;
      add({
        active: false,
        html: `<span class="sheet-main">Mute audio</span><span class="sheet-sub">${this.video.muted ? "On" : "Off"}</span>`,
        onSelect: () => {
          this.video.muted = !this.video.muted;
          this._updateDockIndicators();
          this.openSheet("audio", { focusIdx: iMute });
        },
      });
      // The real audio tracks inside the stream that is playing now. Only the English track is offered.
      group("Audio in this video");
      const info = this.audioInfo || { mode: "", tracks: [], selected: "" };
      const allTracks = info.tracks || [];
      const englishTracks = allTracks.filter((tr) => tr.code === "en");
      if (allTracks.length > 1 && englishTracks.length) {
        for (const tr of englishTracks) {
          const active =
            info.mode === "renditions" && this.hls
              ? this.hls.audioTrack === tr.idx
              : info.selected === tr.code;
          const idx = handlers.length;
          add({
            active,
            html: `<span class="sheet-main">${esc(tr.label)}</span><span class="sheet-sub">${esc(tr.code ? String(tr.code).toUpperCase() : "")}</span>`,
            onSelect: () => {
              this.selectAudioTrack(tr);
              this.openSheet("audio", { focusIdx: idx });
            },
          });
        }
      } else if (!this._audioProbeDone) {
        note("Checking the audio tracks in this video…");
      } else if (allTracks.length > 1) {
        note("This video has no English audio track.");
      } else if (info.mode === "ts" && allTracks.length === 1) {
        note(englishTracks.length ? "This video has one audio track: English." : `This video has one audio track and it is not English: ${allTracks[0].label}.`);
      } else {
        note("This video has one audio track.");
      }
      group("Other streams");
      const seen = new Set();
      for (const sec of this.result.sections || []) {
        if (!sec.streams.length) continue;
        const firstByLabel = new Map();
        sec.streams.forEach((st, i) => {
          const label = st.audioLabel || "Default";
          if (!firstByLabel.has(label)) firstByLabel.set(label, i);
        });
        for (const [label, i] of firstByLabel) {
          const key = sec.id + "|" + label;
          if (seen.has(key)) continue;
          seen.add(key);
          let active = !!this.current && this.current.section === sec && (this.current.stream.audioLabel || "Default") === label;
          // With several real audio tracks, tick the current stream only when its audio matches the stream label
          // (for example: Hindi picked in MeowTV's English stream ticks Hindi only).
          if (active && info.mode === "ts" && info.tracks && info.tracks.length > 1) {
            const now = this._currentAudioLabel();
            if (now && now.toLowerCase() !== String(label).toLowerCase()) active = false;
          }
          let extra = sec.streams[i].provider || "";
          if (extra.startsWith(sec.name + " · ")) extra = extra.slice(sec.name.length + 3);
          if (extra.toLowerCase() === String(label).toLowerCase()) extra = "";
          add({
            active,
            html: `<span class="badge ${esc(sec.id)}">${esc(sec.name)}</span><span class="sheet-main">${esc(label)}</span>${extra ? `<span class="sheet-sub">${esc(extra)}</span>` : ""}`,
            onSelect: () => {
              this.closeSheet();
              this.loadStream(sec, i, { keepTime: true });
            },
          });
        }
      }
      return done("Audio & language");
    }

    if (kind === "quality") {
      if (!this.hls || !this.levels.length) {
        note("Quality is set automatically for this stream.");
        return done("Quality");
      }
      const pref = store.settings.qualityPref || "auto";
      const prefName = optionName(QUALITY_PREFS, pref);
      add({
        active: this.hls.currentLevel === -1,
        html: `<span class="sheet-main">Auto${pref !== "auto" ? ` · up to ${esc(prefName)}` : ""}</span>`,
        onSelect: () => {
          this.hls.currentLevel = -1;
          this._applyQualityCap();
          this.closeSheet();
          toast(`Quality: Auto${pref !== "auto" ? ` (up to ${prefName})` : ""}`);
        },
      });
      this.levels.forEach((lv, i) => {
        const name = lv.height ? `${lv.height}p` : lv.name || `Level ${i + 1}`;
        add({
          active: this.hls.currentLevel === i,
          html: `<span class="sheet-main">${esc(name)}</span><span class="sheet-sub">${lv.bitrate ? (lv.bitrate / 1e6).toFixed(1) + " Mbps" : ""}</span>`,
          onSelect: () => {
            this.hls.currentLevel = i;
            this.closeSheet();
            toast(`Quality: ${name}`);
          },
        });
      });
      return done("Quality");
    }

    if (kind === "upscaler") {
      for (const m of UPSCALER_MODES) {
        add({
          active: store.settings.upscaler === m.id,
          html: `<span class="sheet-main">${esc(m.name)}</span><span class="sheet-sub">${esc(m.desc || "")}</span>`,
          onSelect: () => {
            this.closeSheet({ restoreDock: true });
            this.applyUpscaler(m.id);
          },
        });
      }
      return done("Upscaler");
    }

    if (kind === "spatial") {
      for (const m of SPATIAL_MODES) {
        add({
          active: store.settings.spatial === m.id,
          html: `<span class="sheet-main">${esc(m.name)}</span><span class="sheet-sub">${esc(m.desc || "")}</span>`,
          onSelect: () => {
            this.closeSheet({ restoreDock: true });
            this.applySpatial(m.id);
          },
        });
      }
      return done("Spatial audio");
    }

    return null;
  }

  // -------------------------------------------------------------------------
  // Upscaler / spatial audio
  // -------------------------------------------------------------------------

  applyUpscaler(id, opts = {}) {
    const ok = this.upscaler.setMode(id);
    if (!ok) {
      store.settings.upscaler = "off";
      store.saveSettings();
      this._updateDockIndicators();
      if (!opts.silent) toast("Upscaler is not supported on this device");
      return;
    }
    store.settings.upscaler = id;
    store.saveSettings();
    this._updateDockIndicators();
    if (!opts.silent) {
      const name = id === "auto" ? `Auto (${optionName(UPSCALER_MODES, this.upscaler.effectiveMode)})` : optionName(UPSCALER_MODES, id);
      toast(`Upscaler: ${name}`);
    }
  }

  applySpatial(id, opts = {}) {
    const ok = this.fx.setMode(id);
    if (!ok) {
      store.settings.spatial = "off";
      store.saveSettings();
      this._updateDockIndicators();
      if (!opts.silent) toast("Spatial audio is not available on this device");
      return;
    }
    store.settings.spatial = id;
    store.saveSettings();
    this._updateDockIndicators();
    if (!opts.silent) toast(`Spatial audio: ${optionName(SPATIAL_MODES, id)}`);
  }

  // -------------------------------------------------------------------------
  // Playback control
  // -------------------------------------------------------------------------

  togglePlay() {
    const v = this.video;
    const willPlay = v.paused || v.ended;
    if (willPlay) {
      const p = v.play();
      if (p && p.catch) p.catch(() => {});
    } else {
      v.pause();
    }
    this._flash(`<span class="pulse-ring">${icon(willPlay ? "play" : "pause")}</span>`);
    this._updatePlayBtn();
  }

  seekBy(delta) {
    const v = this.video;
    if (!this.current || !isFinite(v.duration)) return;
    const d = isFinite(v.duration) ? v.duration : Infinity;
    v.currentTime = Math.max(0, Math.min(d - 0.5, (v.currentTime || 0) + delta));
    if (this.dockVisible) {
      this._updateDockMeta(true);
    } else {
      this._flash(`<span class="pulse-ring text">${delta < 0 ? "−" : "+"}${Math.abs(delta)}s</span>`);
    }
  }

  _skipNow() {
    if (this._skipTarget != null) {
      try {
        this.video.currentTime = this._skipTarget;
      } catch {}
    }
  }

  switchEpisode(number) {
    if (!this.ctx || typeof this.ctx.onEpisode !== "function" || this._switchingEp || this._switching) return;
    const n = Number(number);
    if (n === Number(this.ctx.episode)) return;
    this.saveProgress();
    this._switchingEp = true;
    this.hideDock();
    this.setLoading(true, `Loading episode ${n}…`);
    Promise.resolve()
      .then(() => this.ctx.onEpisode(n))
      .then((newCtx) => {
        this._switchingEp = false;
        if (!this.isOpen) return;
        if (!newCtx) throw new Error("No sources were found for this episode");
        this.setContent(newCtx);
      })
      .catch((e) => {
        this._switchingEp = false;
        this.setLoading(false);
        toast((e && e.message) || "Could not load this episode");
      });
  }

  async nextEpisode() {
    if (this._switching || this._switchingEp || this.nextEpNumber == null || !this.ctx || typeof this.ctx.onEpisode !== "function") return;
    const num = this.nextEpNumber;
    const nextSeason = this.nextEpSeason;
    this.saveProgress();
    this._switching = true;
    this.dismissNext(true);
    this.hideDock();
    this.setLoading(true, nextSeason != null ? `Loading season ${nextSeason}…` : `Loading episode ${num}…`);
    try {
      const newCtx = await this.ctx.onEpisode(num, nextSeason);
      this._switching = false;
      if (!this.isOpen) return;
      if (!newCtx) throw new Error("No sources were found for the next episode");
      this.setContent(newCtx);
    } catch (e) {
      this._switching = false;
      this.setLoading(false);
      this.showNextOverlay(0, `Next episode failed: ${(e && e.message) || "no sources"}`);
    }
  }

  showNextOverlay(seconds, msg) {
    const first = !this.nextOverlayVisible;
    if (this.dockVisible) this.hideDock();
    this.nextOverlayVisible = true;
    this._nextAuto = seconds > 0;
    this.nextOverlay.hidden = false;
    this.nextOverlay.classList.remove("hidden");
    this.nextTextEl.textContent = msg || (seconds > 0 ? `Next episode in ${seconds}s` : "Next episode");
    if (first) spatial.focus(this.nextPlayBtn, { instant: true });
  }

  dismissNext(silent) {
    if (!this.nextOverlayVisible) return;
    this.nextOverlayVisible = false;
    this._nextAuto = false;
    this.nextOverlay.hidden = true;
    this.nextOverlay.classList.add("hidden");
    const ae = document.activeElement;
    if (ae && this.nextOverlay.contains(ae)) {
      try {
        ae.blur();
      } catch {}
    }
    if (!silent) this._nextDismissed = true;
    if (this.dockVisible) this._armDockAutoHide();
  }

  _onEnded() {
    // Save the finished state before any switch or overlay, so history and Next up are always written.
    this.saveProgress(true);
    try {
      sync.flush();
    } catch {}
    if (this.nextEpNumber != null && !this._nextDismissed) {
      if (store.settings.autoplayNext) this.nextEpisode();
      else this.showNextOverlay(0, "Next episode");
    }
  }

  saveProgress(done = false) {
    const ctx = this.ctx;
    const v = this.video;
    if (!ctx || !ctx.progressKey) return;
    const d = v.duration;
    const t = v.currentTime;
    if (!isFinite(d) || d <= 1) return;
    const isTv = !!(ctx.item && ctx.item.type === "tv");
    const season = isTv ? ctx.season || 1 : 0;
    const episode = isTv ? ctx.episode || 0 : 0;
    const finished = !!done || t / d >= 0.97;
    // Watch history keeps every movie and every episode, finished or in progress.
    if (finished || t > 10) {
      store.recordHistory({
        hkey: `${ctx.progressKey}|s${season}e${episode}`,
        key: ctx.progressKey,
        item: slimHistoryItem(ctx.item),
        season,
        episode,
        episodeTitle: ctx.episodeTitle || "",
        t: finished ? d : t,
        d,
        finished,
      });
    }
    if (finished) {
      if (isTv && this.nextEpNumber != null) {
        // Keep a Next up entry, so Continue Watching points at the next episode.
        const nextSeason = this.nextEpSeason != null ? Number(this.nextEpSeason) : Number(ctx.season || 1);
        store.setProgress(ctx.progressKey, {
          t: 0,
          d: 0,
          nextUp: true,
          season: nextSeason,
          episode: Number(this.nextEpNumber),
          item: ctx.item,
        });
      } else {
        // Finished movie or last episode: leave Continue Watching.
        store.setProgress(ctx.progressKey, { done: true });
      }
      return;
    }
    store.setProgress(ctx.progressKey, {
      t,
      d,
      season: ctx.season || 0,
      episode: ctx.episode || 0,
      episodeTitle: ctx.episodeTitle || "",
      item: ctx.item,
    });
  }

  /** Android / Fire TV Back button: close the topmost layer, or exit the player. */
  handleBack() {
    if (!this.isOpen) return false;
    if (this.sheetOpen) {
      this.closeSheet({ restoreDock: true, back: true });
      return true;
    }
    if (this.dockVisible) {
      this.hideDock();
      return true;
    }
    if (this.nextOverlayVisible) {
      this.dismissNext();
      return true;
    }
    this.close();
    return true;
  }

  // -------------------------------------------------------------------------
  // Key handling (Fire TV remote sends arrow / Enter / Back / media keys)
  // -------------------------------------------------------------------------

  _onKeyDown(e) {
    if (!this.isOpen) return;
    const k = e.key;
    if (this.dockVisible && !this._dockPeek) this._bumpDock();
    if (k === "MediaPlayPause" || k === "MediaPlay") {
      e.preventDefault();
      this.togglePlay();
      return;
    }
    if (k === "MediaPause") {
      e.preventDefault();
      this.video.pause();
      return;
    }
    if (k === "MediaFastForward") {
      e.preventDefault();
      this.seekBy(30);
      return;
    }
    if (k === "MediaRewind") {
      e.preventDefault();
      this.seekBy(-30);
      return;
    }
    if (k === "MediaTrackNext") {
      e.preventDefault();
      this.nextEpisode();
      return;
    }
    if (k === "Enter" || k === " " || k === "Select") {
      const ae = document.activeElement;
      if (ae === this.dockProgressEl && this._isScrubbing()) {
        e.preventDefault();
        this._scrubTogglePlay();
        return;
      }
      const controlFocused =
        ae && ae.closest && ae.closest("#player-dock, #player-top, #player-sheet, #skip-btn, #next-overlay, #player-error, #sheet-backdrop");
      if (controlFocused) return; // native button activation
      if (this.sheetOpen) {
        e.preventDefault();
        spatial.focusFirst(this.sheetEl);
        return;
      }
      if (this._errorShown) {
        e.preventDefault();
        spatial.focus(this.errRetryBtn);
        return;
      }
      e.preventDefault();
      this.togglePlay();
    }
  }

  _onArrow(dir, e) {
    if (!this.isOpen) return false;
    if (this.sheetOpen) return false;
    // While the progress bar has focus: Left/Right scroll slowly through the video.
    if (this._isScrubbing()) {
      if (dir === "left" || dir === "right") {
        if (!e.repeat) this._scrubHoldStart(dir === "left" ? -SCRUB_STEP : SCRUB_STEP);
        return true;
      }
      return false;
    }
    const ae = document.activeElement;
    const inControl =
      (this.dockVisible && !this._dockPeek) ||
      this.nextOverlayVisible ||
      this._errorShown ||
      (ae && ae.closest && ae.closest("#player-dock, #player-top, #next-overlay, #player-error"));
    if (inControl) return false;
    if (dir === "left") {
      this.seekBy(-10);
      return true;
    }
    if (dir === "right") {
      this.seekBy(10);
      return true;
    }
    if (dir === "up" || dir === "down") {
      this.showDock(null);
      return true;
    }
    return false;
  }

  _onNoMove(dir, e) {
    if (!this.isOpen || this.sheetOpen || !this.dockVisible || this._dockPeek) return false;
    const ae = document.activeElement;
    if (!ae || !ae.closest) return false;
    if (ae.closest("#player-dock") && dir === "down") {
      this.hideDock();
      return true;
    }
    if (ae.closest("#next-overlay") && dir === "down") {
      this.showDock(null);
      return true;
    }
    return false;
  }

  _hasEpisodes() {
    return (this.episodesList || []).length > 1;
  }

  // -------------------------------------------------------------------------
  // Periodic UI update (subtitles, skip button, next-episode countdown, saving)
  // -------------------------------------------------------------------------

  _startTick() {
    // The frame loop runs only while the video plays. When paused, the screen
    // is repainted once per play/pause/seek instead of 60 times a second.
    if (!this._tickBound) {
      this._tickBound = true;
      const wake = () => this._ensureTickLoop();
      this.video.addEventListener("play", wake);
      this.video.addEventListener("playing", wake);
      this.video.addEventListener("pause", wake);
      this.video.addEventListener("ended", wake);
      this.video.addEventListener("seeked", () => {
        if (this.isOpen) this._tick();
      });
    }
    this._ensureTickLoop();
  }

  _ensureTickLoop() {
    if (!this.isOpen) {
      if (this._tickRaf) {
        cancelAnimationFrame(this._tickRaf);
        this._tickRaf = 0;
      }
      return;
    }
    const v = this.video;
    if (v.paused || v.ended) {
      if (this._tickRaf) {
        cancelAnimationFrame(this._tickRaf);
        this._tickRaf = 0;
      }
      this._tick();
      return;
    }
    if (this._tickRaf) return;
    const loop = () => {
      if (!this.isOpen || this.video.paused || this.video.ended) {
        this._tickRaf = 0;
        this._tick();
        return;
      }
      this._tick();
      this._tickRaf = requestAnimationFrame(loop);
    };
    this._tickRaf = requestAnimationFrame(loop);
  }

  _tick() {
    const v = this.video;
    const t = v.currentTime || 0;

    // Subtitles overlay (sync offset shifts when cues show)
    const delay = Number(store.settings.subDelay) || 0;
    const cue = this.subCues.length ? cueAt(this.subCues, t - delay) : null;
    const txt = cue ? cue.text : "";
    if (txt !== this._lastSubText) {
      this._lastSubText = txt;
      this.subtitleTextEl.textContent = txt;
    }

    this._tickSkip(t);
    this._tickNext(v, t);

    if (this.dockVisible) this._updateDockMeta();

    // Save progress while playing
    if (!v.paused && v.currentTime > 0 && !this._errorShown) {
      const now = performance.now();
      if (now - (this._lastSave || 0) > 4000) {
        this._lastSave = now;
        this.saveProgress();
      }
    }
  }

  _tickSkip(t) {
    const sk = (this.ctx && this.ctx.result && this.ctx.result.skip) || {};
    let label = "";
    let target = null;
    for (const k of ["intro", "outro"]) {
      const r = sk[k];
      if (r && t >= r.start - 1 && t < r.end - 2) {
        label = k === "intro" ? "Skip Intro" : "Skip Outro";
        target = r.end;
        break;
      }
    }
    if (!label || this.sheetOpen || this._errorShown) {
      if (!this.skipBtn.hidden) {
        this.skipBtn.hidden = true;
        this.skipBtn.classList.add("hidden");
        if (document.activeElement === this.skipBtn) {
          try {
            this.skipBtn.blur();
          } catch {}
        }
      }
      if (!label) this._skipTarget = null;
      return;
    }
    if (store.settings.autoSkip && !this.video.paused && !this.video.ended) {
      this._skipTarget = null;
      try {
        this.video.currentTime = target;
      } catch {}
      toast(label.replace("Skip", "Skipped"));
      return;
    }
    this._skipTarget = target;
    if (this.skipBtn.hidden) {
      this.skipBtn.hidden = false;
      this.skipBtn.classList.remove("hidden");
    }
    const text = `${label} ›`;
    if (this.skipBtn.textContent !== text) this.skipBtn.textContent = text;
    // With controls hidden, put remote focus on the Skip button so OK skips right away.
    if (!this.dockVisible && !this.nextOverlayVisible && !this.sheetOpen) {
      const ae = document.activeElement;
      if (!ae || ae === document.body || ae === this.root) spatial.focus(this.skipBtn, { scroll: false });
    }
  }

  _tickNext(v, t) {
    const d = v.duration;
    if (!isFinite(d) || d <= 1 || this.nextEpNumber == null || this._switching) return;
    const remaining = d - t;
    const sw = Number(store.settings.switchWhen) || 30;
    if (!store.settings.autoplayNext) {
      if (this.nextOverlayVisible && this._nextAuto) this.dismissNext(true);
      return;
    }
    if (this._nextDismissed) return;
    if (v.paused) return;
    if (remaining <= sw && remaining > 0.15) {
      const secs = Math.max(1, Math.ceil(remaining));
      if (!this.nextOverlayVisible) this.showNextOverlay(secs);
      else if (this._nextAuto) {
        const text = `Next episode in ${secs}s`;
        if (this.nextTextEl.textContent !== text) this.nextTextEl.textContent = text;
      }
      if (remaining <= 0.5) this.nextEpisode();
    } else if (this.nextOverlayVisible && this._nextAuto && remaining > sw + 0.5) {
      this.dismissNext(true);
    }
  }
}

