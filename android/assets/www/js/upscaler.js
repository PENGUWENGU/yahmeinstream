// GPU upscaler for the <video> element: WebGL post-processing ported from the
// MeowTV player (same 11 shader modes + "auto"). The video is uploaded as a
// texture every frame and drawn through the fragment shader on a <canvas>
// that sits above the video element. WebGL2 is tried first, then WebGL1.
import { FRAG_SRC_300 } from "./upscaler_shader.js";

const MODE_INDEX = {
  // "copy" draws plain frames: the shader falls to its last branch for -1.
  copy: -1,
  smooth: 0,
  crisp: 1,
  sharp: 2,
  anime: 3,
  detail: 4,
  cinematic: 5,
  vivid: 6,
  anime4k: 7,
  "ai-light": 8,
  "ai-high": 9,
  "ai-max": 10,
};

const VERT_300 = `#version 300 es
in vec2 a_pos;
out vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  v_uv.y = 1.0 - v_uv.y;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}`;

const VERT_100 = `attribute vec2 a_pos;
varying vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  v_uv.y = 1.0 - v_uv.y;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}`;

/** Convert the #version 300 es fragment shader to GLSL ES 1.00 (WebGL1). */
function toGLSL1(src) {
  return src
    .replace(/^\s*#version 300 es\s*/, "")
    .replace(/\bin vec2 v_uv;/g, "varying vec2 v_uv;")
    .replace(/\bout vec4 fragColor;\s*/g, "")
    .replace(/\btexture\s*\(/g, "texture2D(")
    .replace(/\bfragColor\b/g, "gl_FragColor");
}

/** Pick the "auto" upscaler mode from the GPU class (same tiers as MeowTV). */
export function autoUpscalerMode() {
  let renderer = "";
  try {
    const c = document.createElement("canvas");
    const gl = c.getContext("webgl2") || c.getContext("webgl");
    if (gl) {
      const ext = gl.getExtension("WEBGL_debug_renderer_info");
      renderer = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER) || "").toLowerCase();
    }
  } catch {}
  const mobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || "");
  const soft = /swiftshader|llvmpipe|software|microsoft basic/.test(renderer);
  let tier = "mid";
  if (mobile) tier = /apple|adreno 7|adreno 8|mali-g7|mali-g8/.test(renderer) ? "mid" : "low";
  else if (/rtx|radeon rx [5-9]|radeon rx [1-9]\d|apple m[1-9]|arc a/.test(renderer)) tier = "high";
  else if (/gtx|radeon|apple gpu/.test(renderer)) tier = "mid";
  else if (/intel|uhd|iris/.test(renderer)) tier = "low";
  if (soft) tier = "low";
  const cores = (navigator.hardwareConcurrency || 4) | 0;
  const mem = (navigator.deviceMemory || 4) | 0;
  if (!mobile && (cores <= 2 || mem <= 2)) tier = "low";
  if (tier === "high") return "detail";
  if (tier === "mid") return "crisp";
  // Low tier still uses a real shader (CAS sharpening). Never map Auto to "off".
  return "sharp";
}

export class Upscaler {
  constructor(canvas, video) {
    this.canvas = canvas;
    this.video = video;
    this.gl = null;
    this.glVersion = 0;
    this.prog = null;
    this.tex = null;
    this.buf = null;
    this.aPos = -1;
    this.uTex = null;
    this.uTexel = null;
    this.uMode = null;
    this.uStrength = null;
    this.mode = "off";
    this.effectiveMode = "off";
    this.fillMode = "fit";
    this.delaySec = 0;
    this.running = false;
    this._raf = 0;
    this._vfc = 0;
    this._failed = false;
    this._pool = [];
    this._ring = [];
    this._ringSlot = 0;
    this._frameDt = 1 / 30;
    this._lastFrameAt = 0;
    this._flushRing = false;
    this._drawnMediaTime = 0;
    const redraw = () => {
      if (this.active) this._draw();
    };
    video.addEventListener("seeked", () => {
      this._flushRing = true;
      redraw();
    });
    video.addEventListener("loadeddata", redraw);
    video.addEventListener("loadstart", () => {
      this._flushRing = true;
    });
    video.addEventListener("seeking", () => {
      this._flushRing = true;
    });
    video.addEventListener("pause", () => {
      this._flushRing = true;
      redraw();
    });
  }

  get active() {
    return this.mode !== "off" && !!this.gl;
  }

  /** True when the canvas shows frames behind the video clock. */
  get delaying() {
    return this.active && this.delaySec > 0.012;
  }

  /** Delay drawn frames to match the extra Web Audio sound delay (seconds). */
  setDelay(sec) {
    const v = Math.max(0, Math.min(0.4, Number(sec) || 0));
    const wasOn = this.delaySec > 0.012;
    const nowOn = v > 0.012;
    if (Math.abs(v - this.delaySec) < 0.008 && wasOn === nowOn) return;
    this.delaySec = v;
    if (!nowOn || !wasOn) {
      this._ring = [];
      this._ringSlot = 0;
      this._lastFrameAt = 0;
      this._flushRing = true;
    }
    if (this.active) this._draw();
  }

  /** Apply a mode id from UPSCALER_MODES ("off" turns the canvas off). */
  setMode(mode) {
    this.effectiveMode = mode;
    if (mode === "off") {
      this.mode = "off";
      this._stopLoop();
      this._ring = [];
      this._ringSlot = 0;
      this._flushRing = true;
      this.canvas.style.display = "none";
      this.video.style.opacity = "";
      return true;
    }
    if (this._failed) {
      this.mode = "off";
      return false;
    }
    if (!this.gl && !this._init()) {
      this._failed = true;
      this.mode = "off";
      return false;
    }
    if (mode === "auto") this.effectiveMode = autoUpscalerMode();
    this.mode = mode;
    this.canvas.style.display = "block";
    this.video.style.opacity = "0";
    this.resize();
    this._draw();
    this._startLoop();
    return true;
  }

  /** Match the player fill mode (fit, crop, stretch) in the upscaled output. */
  setFillMode(fill) {
    this.fillMode = fill === "crop" || fill === "stretch" ? fill : "fit";
    if (this.active) this._draw();
  }

  /** Match the canvas backing store to its CSS box (called on resize/rotate). */
  resize() {
    if (!this.gl) return;
    const rect = this.canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);
    let w = Math.round(rect.width * dpr);
    let h = Math.round(rect.height * dpr);
    const maxDim = 1920;
    if (Math.max(w, h) > maxDim) {
      const k = maxDim / Math.max(w, h);
      w = Math.round(w * k);
      h = Math.round(h * k);
    }
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    if (this.active) this._draw();
  }

  _init() {
    let gl = null;
    let version = 0;
    try {
      gl = this.canvas.getContext("webgl2", { antialias: false, alpha: false, depth: false, stencil: false, powerPreference: "high-performance" });
      if (gl) version = 2;
    } catch {}
    if (!gl) {
      try {
        gl = this.canvas.getContext("webgl", { antialias: false, alpha: false, depth: false, stencil: false });
        if (gl) version = 1;
      } catch {}
    }
    if (!gl) return false;
    const vsSrc = version === 2 ? VERT_300 : VERT_100;
    const fsSrc = version === 2 ? FRAG_SRC_300 : toGLSL1(FRAG_SRC_300);
    const prog = this._compile(gl, vsSrc, fsSrc);
    if (!prog) return false;
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    this.gl = gl;
    this.glVersion = version;
    const tex = this._newTexture();
    this.prog = prog;
    this.buf = buf;
    this.tex = tex;
    this._pool = [tex];
    this._ring = [];
    this.aPos = gl.getAttribLocation(prog, "a_pos");
    this.uTex = gl.getUniformLocation(prog, "u_tex");
    this.uTexel = gl.getUniformLocation(prog, "u_texel");
    this.uMode = gl.getUniformLocation(prog, "u_mode");
    this.uStrength = gl.getUniformLocation(prog, "u_strength");
    return true;
  }

  _newTexture() {
    const gl = this.gl;
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    return tex;
  }

  _compile(gl, vsSrc, fsSrc) {
    const mk = (type, src) => {
      const sh = gl.createShader(type);
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        const log = gl.getShaderInfoLog(sh);
        gl.deleteShader(sh);
        throw new Error("shader compile failed: " + log);
      }
      return sh;
    };
    try {
      const vs = mk(gl.VERTEX_SHADER, vsSrc);
      const fs = mk(gl.FRAGMENT_SHADER, fsSrc);
      const prog = gl.createProgram();
      gl.attachShader(prog, vs);
      gl.attachShader(prog, fs);
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error("program link failed: " + gl.getProgramInfoLog(prog));
      return prog;
    } catch {
      return null;
    }
  }

  _startLoop() {
    if (this.running) return;
    this.running = true;
    const v = this.video;
    if (typeof v.requestVideoFrameCallback === "function") {
      const onFrame = (now, meta) => {
        this._vfc = 0;
        if (!this.running) return;
        this._draw(meta);
        this._vfc = v.requestVideoFrameCallback(onFrame);
      };
      this._vfc = v.requestVideoFrameCallback(onFrame);
    } else {
      const loop = () => {
        if (!this.running) return;
        this._draw();
        this._raf = requestAnimationFrame(loop);
      };
      this._raf = requestAnimationFrame(loop);
    }
  }

  _stopLoop() {
    this.running = false;
    if (this._raf) {
      cancelAnimationFrame(this._raf);
      this._raf = 0;
    }
    if (this._vfc && typeof this.video.cancelVideoFrameCallback === "function") {
      try {
        this.video.cancelVideoFrameCallback(this._vfc);
      } catch {}
      this._vfc = 0;
    }
  }

  _draw(meta) {
    const gl = this.gl;
    const v = this.video;
    if (!gl || !v || v.readyState < 2 || !v.videoWidth || !v.videoHeight) return;
    const idx = MODE_INDEX[this.effectiveMode];
    const modeIdx = idx === undefined ? 0 : idx;
    const now = performance.now();
    const playing = !v.paused && !v.ended;
    let tex = this.tex;
    let drawnTime = meta && meta.mediaTime != null ? meta.mediaTime : v.currentTime;
    if (this._flushRing) {
      this._ring = [];
      this._ringSlot = 0;
      this._lastFrameAt = 0;
      this._flushRing = false;
    }
    if (playing && this.delaySec > 0.012) {
      // Hold just enough frames to match the sound delay. Each queued frame
      // has its own texture so the canvas can show it after the sound lag.
      if (this._lastFrameAt && meta) {
        const dt = (now - this._lastFrameAt) / 1000;
        if (dt > 0.004 && dt < 0.25) this._frameDt = this._frameDt * 0.75 + dt * 0.25;
      }
      if (meta) this._lastFrameAt = now;
      const delayMs = this.delaySec * 1000;
      const slots = Math.max(2, Math.min(12, Math.ceil(this.delaySec / Math.max(0.008, this._frameDt)) + 1));
      // Free the oldest queued frame and shrink the texture pool when the
      // frame rate or delay drops, so slow devices do not hold extras.
      while (this._ring.length > slots - 1) this._ring.shift();
      const usedNow = new Set(this._ring.map((e) => e.tex));
      if (this._pool.length > slots + 2) {
        const next = [];
        for (const t of this._pool) {
          if (t === this.tex || usedNow.has(t)) next.push(t);
          else {
            try {
              gl.deleteTexture(t);
            } catch {}
          }
        }
        this._pool = next;
      }
      let slotTex = this._pool.find((t) => t !== this.tex && !usedNow.has(t));
      if (!slotTex) {
        slotTex = this._newTexture();
        this._pool.push(slotTex);
      }
      gl.bindTexture(gl.TEXTURE_2D, slotTex);
      try {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, v);
      } catch {
        return;
      }
      this._ring.push({ tex: slotTex, t: now, mediaTime: drawnTime });
      // Frame closest to the wanted delay; a frame only one step off is
      // better than jumping to the next older one.
      let pick = this._ring[0];
      let bestDiff = Infinity;
      for (const e of this._ring) {
        const diff = Math.abs(now - e.t - delayMs);
        if (diff < bestDiff) {
          bestDiff = diff;
          pick = e;
        }
      }
      if (pick) {
        tex = pick.tex;
        drawnTime = pick.mediaTime;
      }
    } else {
      this._ring = [];
      this._ringSlot = 0;
      this._lastFrameAt = 0;
      gl.bindTexture(gl.TEXTURE_2D, this.tex);
      try {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, v);
      } catch {
        return;
      }
    }
    this._drawnMediaTime = drawnTime;
    gl.useProgram(this.prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    gl.enableVertexAttribArray(this.aPos);
    gl.vertexAttribPointer(this.aPos, 2, gl.FLOAT, false, 0, 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.uniform1i(this.uTex, 0);
    gl.uniform2f(this.uTexel, 1 / v.videoWidth, 1 / v.videoHeight);
    gl.uniform1i(this.uMode, modeIdx);
    gl.uniform1f(this.uStrength, 0.6);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    // Fit, crop (cover) or stretch the frame inside the canvas like the video element.
    const cw = gl.drawingBufferWidth;
    const ch = gl.drawingBufferHeight;
    const va = v.videoWidth / v.videoHeight;
    const ca = cw / Math.max(ch, 1);
    let w;
    let h;
    if (this.fillMode === "stretch") {
      w = cw;
      h = ch;
    } else if (this.fillMode === "crop") {
      if (ca > va) {
        w = cw;
        h = Math.round(cw / va);
      } else {
        h = ch;
        w = Math.round(ch * va);
      }
    } else if (ca > va) {
      h = ch;
      w = Math.round(ch * va);
    } else {
      w = cw;
      h = Math.round(cw / va);
    }
    gl.viewport(Math.floor((cw - w) / 2), Math.floor((ch - h) / 2), w, h);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  destroy() {
    this._stopLoop();
    this.mode = "off";
    this.canvas.style.display = "none";
    this.video.style.opacity = "";
    try {
      const gl = this.gl;
      if (gl) {
        for (const t of this._pool || []) gl.deleteTexture(t);
        gl.deleteBuffer(this.buf);
        gl.deleteProgram(this.prog);
      }
    } catch {}
    this.gl = null;
    this.prog = null;
    this._pool = [];
    this._ring = [];
  }
}
