// D-pad / remote / gamepad spatial navigation.
// The WebView has no native focus engine for arrows, so this module moves
// focus between visible buttons/inputs using their on-screen geometry.
// It also polls the Gamepad API (standard mapping) so controllers work too.

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const KEY_DIRS = {
  ArrowLeft: "left", ArrowRight: "right", ArrowUp: "up", ArrowDown: "down",
  Left: "left", Right: "right", Up: "up", Down: "down",
};
const DIR_KEYS = { left: "ArrowLeft", right: "ArrowRight", up: "ArrowUp", down: "ArrowDown" };

function dirFromEvent(e) {
  if (KEY_DIRS[e.key]) return KEY_DIRS[e.key];
  const kc = Number(e.keyCode || e.which || 0);
  if (kc === 37 || kc === 21) return "left";
  if (kc === 39 || kc === 22) return "right";
  if (kc === 38 || kc === 19) return "up";
  if (kc === 40 || kc === 20) return "down";
  return "";
}

function isVisible(el) {
  if (!el || !el.isConnected) return false;
  if (el.closest("[hidden], [inert], [aria-hidden=\"true\"]")) return false;
  // Screens can park elements outside D-pad reach with data-nav-skip (e.g. the player top bar while the dock is open).
  if (el.closest("[data-nav-skip]")) return false;
  if (el.disabled) return false;
  const cs = getComputedStyle(el);
  if (cs.display === "none" || cs.visibility === "hidden" || Number(cs.opacity) === 0) return false;
  return el.getClientRects().length > 0;
}

function rectOf(el) {
  const r = el.getBoundingClientRect();
  return { l: r.left, t: r.top, r: r.right, b: r.bottom, cx: r.left + r.width / 2, cy: r.top + r.height / 2, w: r.width, h: r.height };
}

function focusables(scope) {
  const root = scope || document;
  return Array.from(root.querySelectorAll(FOCUSABLE)).filter(isVisible);
}

function sameRow(a, b) {
  const overlap = Math.min(a.b, b.b) - Math.max(a.t, b.t);
  if (overlap > 0) return true;
  const gap = -overlap;
  const minH = Math.min(a.h, b.h);
  // Buttons with different heights or a small offset still count as one row.
  return Math.abs(b.cy - a.cy) <= Math.max(24, minH * 0.9) && gap <= Math.max(18, minH * 0.45);
}

function bestCandidate(from, dir, list) {
  const a = rectOf(from);
  const horizontal = dir === "left" || dir === "right";
  let best = null;
  let bestScore = Infinity;
  for (const el of list) {
    if (el === from) continue;
    const b = rectOf(el);
    const dx = b.cx - a.cx;
    const dy = b.cy - a.cy;
    if (horizontal) {
      if (dir === "right" ? dx <= 4 : dx >= -4) continue;
      // Left/right stays on the same row. Do not jump to a tab bar or toolbar far above or below.
      if (!sameRow(a, b)) continue;
    } else {
      if (dir === "down" ? dy <= 4 : dy >= -4) continue;
    }
    // Gap along the pressed direction. Overlapping controls (a badge over a
    // card, for example) use a soft center distance instead of a negative gap.
    let main;
    let crossGap;
    let centerOff;
    if (horizontal) {
      const gap = dir === "right" ? b.l - a.r : a.l - b.r;
      main = gap >= 0 ? gap : Math.abs(dx) * 0.45;
      crossGap = Math.max(0, Math.max(a.t, b.t) - Math.min(a.b, b.b));
      centerOff = Math.abs(dy);
    } else {
      const gap = dir === "down" ? b.t - a.b : a.t - b.b;
      main = gap >= 0 ? gap : Math.abs(dy) * 0.45;
      crossGap = Math.max(0, Math.max(a.l, b.l) - Math.min(a.r, b.r));
      centerOff = Math.abs(dx);
    }
    // Score by real geometry. A closer control in a nearby column now beats
    // a far control in the same column (the old aligned-column rule skipped it).
    const score = main + crossGap * 1.15 + centerOff * 0.06;
    if (score < bestScore) {
      bestScore = score;
      best = el;
    }
  }
  return best;
}

function canScroll(el, axis) {
  if (!el || el === document.body || el === document.documentElement) return false;
  const cs = getComputedStyle(el);
  if (axis === "x") return /(auto|scroll)/.test(cs.overflowX) && el.scrollWidth > el.clientWidth + 2;
  return /(auto|scroll)/.test(cs.overflowY) && el.scrollHeight > el.clientHeight + 2;
}

/** Scroll every scrollable ancestor and the window so the focused element is fully visible. */
function reveal(el) {
  if (!el || !el.isConnected) return;
  // A control in a scrollable modal gets extra room so its focus ring is not cut off.
  const inModal = !!(el.closest && el.closest(".modal"));
  // The top bar is fixed to the screen. Scrolling the page to "reach" its
  // buttons moves the whole screen up a little on every D-pad press.
  if (el.closest && el.closest("#topbar")) return;
  const inOverlay = !!el.closest("#player, #modal-root, .player-sheet, .native-menu");
  let p = el.parentElement;
  while (p && p !== document.body && p !== document.documentElement) {
    const er = el.getBoundingClientRect();
    if (canScroll(p, "x")) {
      const pr = p.getBoundingClientRect();
      const pad = 18;
      if (er.left < pr.left + pad) p.scrollLeft -= pr.left + pad - er.left;
      else if (er.right > pr.right - pad) p.scrollLeft += er.right - pr.right + pad;
    }
    if (canScroll(p, "y")) {
      const pr = p.getBoundingClientRect();
      const er2 = el.getBoundingClientRect();
      const pad = inModal ? 20 : 14;
      // A sticky subtitle preview (player sheet) covers the top of the list:
      // keep the focused row below it, also when focus moves back up.
      let padTop = pad;
      const sp = p.querySelector && p.querySelector(".sheet-sub-preview, .settings-view .sub-preview-panel");
      if (sp && sp.getClientRects().length) {
        const sr = sp.getBoundingClientRect();
        const scs = getComputedStyle(sp);
        if ((scs.position === "sticky" || scs.position === "fixed") && sr.top <= pr.top + 4 && sr.bottom > pr.top + 4) {
          padTop = Math.max(pad, sr.bottom - pr.top + 12);
        }
      }
      if (er2.top < pr.top + padTop) p.scrollTop -= pr.top + padTop - er2.top;
      else if (er2.bottom > pr.bottom - pad) p.scrollTop += er2.bottom - pr.bottom + pad;
    }
    p = p.parentElement;
  }
  if (inOverlay) return;
  const topbar = document.getElementById("topbar");
  let topSafe = 12;
  if (topbar && topbar.getClientRects().length) {
    const tr = topbar.getBoundingClientRect();
    const cs = getComputedStyle(topbar);
    // Use the full bar height: the home bar slides up while hidden, and must not
    // cover the focused row when it comes back on focus.
    if (cs.position === "fixed" || cs.position === "sticky") topSafe = Math.max(12, Math.max(tr.bottom, tr.height) + 10);
  }
  // The Settings subtitle preview sticks under the top bar while scrolling.
  // Treat it as part of the top edge so rows above it scroll back into view.
  const sp = document.querySelector(".settings-view .sub-preview-panel");
  if (sp && sp.getClientRects().length) {
    const sr = sp.getBoundingClientRect();
    const scs = getComputedStyle(sp);
    if ((scs.position === "sticky" || scs.position === "fixed") && sr.top <= topSafe + 2 && sr.bottom > topSafe) {
      topSafe = sr.bottom + 12;
    }
  }
  const bottomSafe = window.innerHeight - 18;
  const r = el.getBoundingClientRect();
  let delta = 0;
  if (r.top < topSafe) delta = r.top - topSafe - 8;
  else if (r.bottom > bottomSafe) delta = r.bottom - bottomSafe + 8;
  if (delta) {
    try {
      window.scrollBy(0, delta);
    } catch {
      window.scrollBy(0, delta);
    }
  }
}

class SpatialNav {
  constructor() {
    this.scope = null; // element that traps focus (open sheets/modals); null = whole document
    this.custom = null; // (dir, event) => true when the screen handled the arrow itself
    this.onNoMove = null; // (dir, event) => true when a screen consumed an arrow that found no target
    this.initialized = false;
    this._gpPrev = new Map();
    this._gpTimer = 0;
  }

  init() {
    if (this.initialized) return;
    this.initialized = true;
    window.addEventListener("keydown", (e) => this._onKey(e), true);
    this._initGamepad();
  }

  setScope(el) {
    this.scope = el || null;
  }

  setCustom(fn) {
    this.custom = fn;
  }

  setNoMove(fn) {
    this.onNoMove = fn;
  }

  focusables(scope) {
    return focusables(scope || this.scope);
  }

  focus(el, opts = {}) {
    if (!el) return false;
    try {
      el.focus({ preventScroll: true });
    } catch {
      try {
        el.focus();
      } catch {
        return false;
      }
    }
    if (opts.scroll !== false) reveal(el);
    return true;
  }

  /** Focus the first focusable child of `root` (or the one matching `selector`). */
  focusFirst(root, selector) {
    const host = root || this.scope || document;
    let el = selector ? host.querySelector(selector) : null;
    if (!el || !isVisible(el)) el = this.focusables(host)[0] || null;
    return this.focus(el);
  }

  _sendKey(type, key, repeat = false) {
    try {
      window.dispatchEvent(new KeyboardEvent(type, { key, code: key, bubbles: true, cancelable: true, repeat }));
    } catch {}
  }

  _onKey(e) {
    // Old remotes sometimes send DPAD_CENTER without an Enter key name.
    const kc = Number(e.keyCode || e.which || 0);
    if (kc === 23 && e.key !== "Enter" && e.key !== " " && e.key !== "Select") {
      const ae = document.activeElement;
      if (ae && (ae.tagName === "BUTTON" || ae.tagName === "A" || ae.getAttribute("role") === "button")) {
        e.preventDefault();
        try {
          ae.click();
        } catch {}
        return;
      }
    }

    const dir = dirFromEvent(e);
    if (!dir) return;
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const ae = document.activeElement;
    const tag = ae && ae.tagName;

    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") {
      const type = (ae.getAttribute("type") || "text").toLowerCase();
      // Left/right move the caret inside text fields; up/down can leave the field.
      if (tag !== "SELECT" && type !== "range" && type !== "radio" && type !== "checkbox") {
        if (dir === "left" || dir === "right") return;
      }
      if (tag === "SELECT") return;
      // Left/Right change a slider value (native); Up/Down leave the slider.
      if (type === "range" && (dir === "left" || dir === "right")) return;
    }

    if (this.custom && this.custom(dir, e)) {
      e.preventDefault();
      return;
    }

    const list = focusables(this.scope);
    if (!list.length) return;
    let from = ae && list.includes(ae) ? ae : null;
    if (!from) {
      // Nothing focused yet: start on the first useful control in the page content.
      const root = this.scope || document;
      const inMain = (el) => !!(root.querySelector && el.closest && el.closest("#main, .profile-gate, .player, .modal-root"));
      const first = list.find((el) => inMain(el) && !el.closest("#topbar")) || list.find((el) => !el.closest("#topbar")) || list[0];
      if (this.focus(first)) e.preventDefault();
      return;
    }
    const next0 = bestCandidate(from, dir, list);
    let next = next0;
    // Inside a modal or sheet, Up at the top row and Down at the bottom row wrap
    // around, so every choice is reachable with only the D-pad.
    if (!next && this.scope && (dir === "up" || dir === "down")) {
      const rects = list.map((el) => ({ el, r: rectOf(el) }));
      const top = Math.min(...rects.map((x) => x.r.t));
      const bottom = Math.max(...rects.map((x) => x.r.b));
      const row = rects.filter((x) => (dir === "down" ? x.r.t <= top + 8 : x.r.b >= bottom - 8));
      if (row.length) {
        const pick = row.reduce((m, x) => (x.r.l < m.r.l ? x : m), row[0]);
        if (pick.el !== from) next = pick.el;
      }
    }
    // The sticky top bar is always at the top of the screen. While focus moves
    // up through the rows, the nearest row above is often scrolled off-screen
    // and the top bar looks closer by screen position. Keep focus in the page
    // content while any content control lies in that direction; the top bar is
    // the fallback from the topmost content (or when focus is already in it).
    const fromInBar = !!(from.closest && from.closest("#topbar"));
    if (!fromInBar && next && next.closest && next.closest("#topbar") && !this.scope) {
      const contentList = list.filter((el) => !(el.closest && el.closest("#topbar")));
      const contentNext = bestCandidate(from, dir, contentList);
      if (contentNext) next = contentNext;
    }
    // Bottom of the page: Down wraps back to the first control at the top and scrolls to the start.
    let wrapTop = false;
    if (!next && dir === "down" && !this.scope && from.closest && from.closest("#main")) {
      const pool = list.filter((el) => el.closest && el.closest("#main"));
      if (pool.length) {
        const rects = pool.map((el) => ({ el, r: rectOf(el) }));
        const minTop = Math.min(...rects.map((x) => x.r.t));
        const topRow = rects.filter((x) => x.r.t <= minTop + 8);
        const pick = topRow.reduce((m, x) => (x.r.l < m.r.l ? x : m), topRow[0]);
        if (pick && pick.el !== from) {
          next = pick.el;
          wrapTop = true;
        }
      }
    }
    // On the fixed top bar, Left/Right wrap around so focus never sticks at an end.
    if (!next && (dir === "left" || dir === "right") && from.closest && from.closest("#topbar")) {
      const row = list.filter((el) => el.closest("#topbar") && sameRow(from, el));
      if (row.length > 1) {
        const pick = row.reduce((m, el) => {
          if (dir === "right") return rectOf(el).cx < rectOf(m).cx ? el : m;
          return rectOf(el).cx > rectOf(m).cx ? el : m;
        }, from);
        if (pick !== from) next = pick;
      }
    }
    if (next) {
      e.preventDefault();
      this.focus(next);
      if (wrapTop) {
        try {
          window.scrollTo(0, 0);
          const m = document.getElementById("main");
          if (m) m.scrollTop = 0;
        } catch {}
      }
      return;
    }
    if (this.onNoMove && this.onNoMove(dir, e)) {
      e.preventDefault();
      return;
    }
    // An arrow with no target must not scroll a carousel or the page behind focus.
    e.preventDefault();
  }

  // -------------------------------------------------------------------------
  // Gamepad (standard mapping): D-pad/left stick, A select, B back, Start menu,
  // LB/RB seek back/forward in the player.
  // -------------------------------------------------------------------------
  _initGamepad() {
    if (this._gpTimer || typeof navigator === "undefined" || typeof navigator.getGamepads !== "function") return;
    const btns = (pad, i) => {
      const b = pad.buttons && pad.buttons[i];
      if (!b) return false;
      return typeof b === "object" ? !!b.pressed || Number(b.value) > 0.5 : !!b;
    };
    const axisDir = (pad) => {
      const ax = Number((pad.axes && pad.axes[0]) || 0);
      const ay = Number((pad.axes && pad.axes[1]) || 0);
      const dz = 0.55;
      if (Math.abs(ax) < dz && Math.abs(ay) < dz) return "";
      if (Math.abs(ax) >= Math.abs(ay)) return ax < 0 ? "left" : "right";
      return ay < 0 ? "up" : "down";
    };
    const poll = () => {
      let pads = [];
      try {
        pads = Array.from(navigator.getGamepads ? navigator.getGamepads() : []).filter(Boolean);
      } catch {
        return;
      }
      const now = performance.now();
      const alive = new Set();
      for (const pad of pads) {
        alive.add(pad.index);
        const prev = this._gpPrev.get(pad.index) || { buttons: [], dir: "", nextAt: 0 };
        let dir = "";
        if (btns(pad, 12)) dir = "up";
        else if (btns(pad, 13)) dir = "down";
        else if (btns(pad, 14)) dir = "left";
        else if (btns(pad, 15)) dir = "right";
        if (!dir) dir = axisDir(pad);
        if (dir && dir !== prev.dir) {
          if (!this._gpNudgeRange(dir)) this._sendKey("keydown", DIR_KEYS[dir], false);
          prev.dir = dir;
          prev.nextAt = now + 420;
        } else if (dir && prev.dir === dir && now >= prev.nextAt) {
          if (!this._gpNudgeRange(dir)) this._sendKey("keydown", DIR_KEYS[dir], true);
          prev.nextAt = now + 145;
        } else if (!dir && prev.dir) {
          this._sendKey("keyup", DIR_KEYS[prev.dir], false);
          prev.dir = "";
        }
        const pressed = [0, 1, 2, 3, 4, 5, 9];
        for (const i of pressed) {
          const down = btns(pad, i);
          const was = !!prev.buttons[i];
          if (down && !was) this._gamepadPress(i);
          prev.buttons[i] = down;
        }
        this._gpPrev.set(pad.index, prev);
      }
      for (const idx of Array.from(this._gpPrev.keys())) {
        if (!alive.has(idx)) {
          const prev = this._gpPrev.get(idx);
          if (prev && prev.dir) this._sendKey("keyup", DIR_KEYS[prev.dir], false);
          this._gpPrev.delete(idx);
        }
      }
    };
    this._gpTimer = setInterval(poll, 55);
  }

  /** Change a focused range slider from the gamepad; synthetic arrow keys do nothing to sliders. */
  _gpNudgeRange(dir) {
    if (dir !== "left" && dir !== "right") return false;
    const ae = document.activeElement;
    if (!ae || ae.tagName !== "INPUT" || (ae.getAttribute("type") || "").toLowerCase() !== "range" || ae.disabled) return false;
    const min = Number(ae.min);
    const max = Number(ae.max);
    const step = Number(ae.step) || 1;
    const lo = Number.isFinite(min) ? min : 0;
    const hi = Number.isFinite(max) ? max : 100;
    const cur = Number(ae.value) || 0;
    const next = Math.max(lo, Math.min(hi, cur + (dir === "right" ? step : -step)));
    if (next !== cur) {
      ae.value = String(next);
      ae.dispatchEvent(new Event("input", { bubbles: true }));
      ae.dispatchEvent(new Event("change", { bubbles: true }));
    }
    return true;
  }

  _gamepadPress(i) {
    if (i === 0) {
      // A / Cross: click the focused button. For sliders or the video surface, send Enter.
      const ae = document.activeElement;
      const role = ae && ae.getAttribute ? ae.getAttribute("role") : "";
      if (ae && ae !== document.body && role !== "slider" && !(ae.tagName === "INPUT" && ae.type === "range")) {
        if (ae.tagName === "BUTTON" || ae.tagName === "A" || ae.tagName === "SUMMARY" || role === "button" || role === "tab" || role === "menuitem") {
          try {
            ae.click();
          } catch {}
          return;
        }
        if (ae.tagName === "INPUT" || ae.tagName === "TEXTAREA" || ae.tagName === "SELECT") {
          try {
            ae.focus();
            ae.click();
          } catch {}
          return;
        }
      }
      this._sendKey("keydown", "Enter");
      this._sendKey("keyup", "Enter");
      return;
    }
    if (i === 1) {
      // B / Circle: back or close.
      if (typeof window.__onBack === "function") {
        try {
          window.__onBack();
          return;
        } catch {}
      }
      this._sendKey("keydown", "Escape");
      this._sendKey("keyup", "Escape");
      return;
    }
    if (i === 4 || i === 5) {
      // LB / RB: seek back or forward 10 seconds in the player.
      try {
        window.dispatchEvent(new CustomEvent("ys-gamepad-seek", { detail: { delta: i === 4 ? -10 : 10 } }));
      } catch {}
      return;
    }
    if (i === 9) {
      // Start / Menu: toggle player controls or the app menu.
      try {
        window.dispatchEvent(new CustomEvent("ys-gamepad-start"));
      } catch {}
    }
  }
}

export const spatial = new SpatialNav();
