// D-pad spatial navigation for Fire TV / Android TV remotes.
// The WebView has no native focus engine for arrows, so this module moves
// focus between visible buttons/inputs using their on-screen geometry.

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function isVisible(el) {
  if (!el || !el.isConnected) return false;
  if (el.closest("[hidden]")) return false;
  // Screens can park elements outside D-pad reach with data-nav-skip (e.g. the player top bar while the dock is open).
  if (el.closest("[data-nav-skip]")) return false;
  const cs = getComputedStyle(el);
  if (cs.display === "none" || cs.visibility === "hidden") return false;
  return el.getClientRects().length > 0;
}

function rectOf(el) {
  const r = el.getBoundingClientRect();
  return { l: r.left, t: r.top, r: r.right, b: r.bottom, cx: r.left + r.width / 2, cy: r.top + r.height / 2 };
}

function focusables(scope) {
  const root = scope || document;
  return Array.from(root.querySelectorAll(FOCUSABLE)).filter(isVisible);
}

function bestCandidate(from, dir, list) {
  const a = rectOf(from);
  let best = null;
  let bestScore = Infinity;
  for (const el of list) {
    if (el === from) continue;
    const b = rectOf(el);
    let primary;
    let sec;
    let aligned = false;
    if (dir === "left" || dir === "right") {
      if (dir === "right" ? b.cx <= a.cx + 4 : b.cx >= a.cx - 4) continue;
      const gap = dir === "right" ? b.l - a.r : a.l - b.r;
      primary = gap >= 0 ? gap : Math.abs(b.cx - a.cx) * 0.45;
      const overlap = Math.min(a.b, b.b) - Math.max(a.t, b.t);
      aligned = overlap > 0;
      sec = Math.abs(b.cy - a.cy);
      if (aligned) sec = Math.max(0, sec - overlap * 0.35);
    } else {
      if (dir === "down" ? b.cy <= a.cy + 4 : b.cy >= a.cy - 4) continue;
      const gap = dir === "down" ? b.t - a.b : a.t - b.b;
      primary = gap >= 0 ? gap : Math.abs(b.cy - a.cy) * 0.45;
      const overlap = Math.min(a.r, b.r) - Math.max(a.l, b.l);
      aligned = overlap > 0;
      sec = Math.abs(b.cx - a.cx);
      if (aligned) sec = Math.max(0, sec - overlap * 0.35);
    }
    const score = primary + sec * (aligned ? 0.4 : 1.4) + (aligned ? 0 : 45);
    if (score < bestScore) {
      bestScore = score;
      best = el;
    }
  }
  return best;
}

class SpatialNav {
  constructor() {
    this.scope = null; // element that traps focus (open sheets/modals); null = whole document
    this.custom = null; // (dir, event) => true when the screen handled the arrow itself
    this.onNoMove = null; // (dir, event) => true when a screen consumed an arrow that found no target
    this.initialized = false;
  }

  init() {
    if (this.initialized) return;
    this.initialized = true;
    window.addEventListener("keydown", (e) => this._onKey(e), true);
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
    if (opts.scroll !== false && el.scrollIntoView) {
      try {
        el.scrollIntoView({ block: "nearest", inline: "nearest", behavior: opts.instant ? "auto" : "smooth" });
      } catch {
        el.scrollIntoView();
      }
    }
    return true;
  }

  /** Focus the first focusable child of `root` (or the one matching `selector`). */
  focusFirst(root, selector) {
    const host = root || this.scope || document;
    let el = selector ? host.querySelector(selector) : null;
    if (!el || !isVisible(el)) el = this.focusables(host)[0] || null;
    return this.focus(el, { scroll: false });
  }

  _onKey(e) {
    const dirs = { ArrowLeft: "left", ArrowRight: "right", ArrowUp: "up", ArrowDown: "down" };
    const dir = dirs[e.key];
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
      // Nothing focused yet: focus the first control.
      if (this.focus(list[0])) e.preventDefault();
      return;
    }
    const next = bestCandidate(from, dir, list);
    if (next) {
      e.preventDefault();
      this.focus(next);
      return;
    }
    if (this.onNoMove && this.onNoMove(dir, e)) e.preventDefault();
  }
}

export const spatial = new SpatialNav();
