// Spatial audio / EQ modes for the <video> element, ported from the MeowTV
// player's Web Audio chains (localStorage key "meowtv.spatialMode"). The video
// element's audio is routed through an AudioContext graph shaped per mode.
// Everything is lazy: no AudioContext is created until a mode other than "off"
// is chosen, so normal playback never depends on Web Audio.

const IMPULSE = (ctx, seconds, decay, reverse = false) => {
  const rate = ctx.sampleRate;
  const len = Math.max(1, Math.floor(rate * seconds));
  const buf = ctx.createBuffer(2, len, rate);
  for (let ch = 0; ch < 2; ch++) {
    const data = buf.getChannelData(ch);
    for (let i = 0; i < len; i++) {
      const u = reverse ? len - i : i;
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - u / len, decay);
    }
  }
  return buf;
};

export class AudioFX {
  constructor(video) {
    this.video = video;
    this.ctx = null;
    this.source = null;
    this.chain = null;
    this.mode = "off";
    this.boost = 1;
    this.boostGain = null;
  }

  get supported() {
    return !!(window.AudioContext || window.webkitAudioContext);
  }

  resume() {
    if (this.ctx && this.ctx.state === "suspended") this.ctx.resume().catch(() => {});
  }

  /** Volume booster: 100 = normal, up to 300 = +9.5 dB through the Web Audio gain stage. */
  setBoost(pct) {
    const n = Math.max(100, Math.min(300, Number(pct) || 100));
    const b = n / 100;
    if (b > 1 && !this.ctx) {
      if (!this._ensure()) return false;
      this.resume();
    }
    this.boost = b;
    if (this.boostGain) this.boostGain.gain.value = b;
    return true;
  }

  /**
   * Seconds of delay the Web Audio sound path adds before the sound is heard.
   * The player delays the picture by the same time while this path is active,
   * so the lips stay in step with the sound.
   */
  outputDelay() {
    const ctx = this.ctx;
    if (!ctx) return 0;
    let lat = (Number(ctx.baseLatency) || 0) + (Number(ctx.outputLatency) || 0);
    try {
      if (typeof ctx.getOutputTimestamp === "function") {
        const ts = ctx.getOutputTimestamp();
        const ct = Number(ts && ts.contextTime);
        const pt = Number(ts && ts.performanceTime);
        if (ct > 0 && pt > 0) {
          const heard = ct + Math.max(0, performance.now() - pt) / 1000;
          const gap = Number(ctx.currentTime) - heard;
          if (gap > lat) lat = gap;
        }
      }
    } catch {}
    return Math.max(0, Math.min(0.4, lat));
  }

  _ensure() {
    if (this.ctx) return true;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    try {
      try {
        // Lowest-latency output the device offers, so the extra sound path
        // keeps the sound as close to the picture as possible.
        this.ctx = new AC({ latencyHint: "interactive" });
      } catch {
        this.ctx = new AC();
      }
      this.source = this.ctx.createMediaElementSource(this.video);
      this.boostGain = this.ctx.createGain();
      this.boostGain.gain.value = this.boost || 1;
      this.source.connect(this.boostGain);
      this.boostGain.connect(this.ctx.destination);
      return true;
    } catch {
      try {
        this.ctx && this.ctx.close && this.ctx.close();
      } catch {}
      this.ctx = null;
      this.source = null;
      this.boostGain = null;
      return false;
    }
  }

  _teardown() {
    // Always restore the direct path, even when no chain was connected yet.
    if (this.source) {
      try {
        this.source.disconnect();
      } catch {}
      try {
        this.source.connect(this.boostGain || (this.ctx && this.ctx.destination));
      } catch {}
    }
    if (this.chain) {
      try {
        this.chain.dispose();
      } catch {}
      this.chain = null;
    }
  }

  /** Apply a spatial mode id; returns true when the mode is active. */
  setMode(mode) {
    if (mode === this.mode) {
      this.resume();
      return true;
    }
    if (mode === "off") {
      this._teardown();
      this.mode = "off";
      return true;
    }
    if (!this._ensure()) {
      this.mode = "off";
      return false;
    }
    this.resume();
    let built = null;
    try {
      built = this._build(mode);
    } catch {
      built = null;
    }
    if (!built) {
      // Remove any old effect so the sound does not stay changed while the UI says Off.
      this._teardown();
      this.mode = "off";
      return false;
    }
    const prev = this.chain;
    try {
      this.source.disconnect();
      this.source.connect(built.input);
      built.output.connect(this.boostGain || this.ctx.destination);
    } catch {
      try {
        built.dispose();
      } catch {}
      // Restore the direct path so a failed switch never leaves the video silent.
      this._teardown();
      this.mode = "off";
      return false;
    }
    if (prev && prev !== built) {
      try {
        prev.dispose();
      } catch {}
    }
    this.chain = built;
    this.mode = mode;
    return true;
  }

  dispose() {
    try {
      this._teardown();
    } catch {}
    try {
      this.ctx && this.ctx.close && this.ctx.close();
    } catch {}
    this.ctx = null;
    this.source = null;
    this.boostGain = null;
    this.mode = "off";
  }

  _build(mode) {
    const c = this.ctx;
    const nodes = [];
    const keep = (...n) => {
      for (const x of n) nodes.push(x);
      return n[0];
    };
    const gain = (v = 1) => keep(c.createGain());
    const setGain = (g, v) => {
      g.gain.value = v;
      return g;
    };
    const filt = (type, freq, q, g) => {
      const f = keep(c.createBiquadFilter());
      f.type = type;
      f.frequency.value = freq;
      if (q !== undefined) f.Q.value = q;
      if (g !== undefined) f.gain.value = g;
      return f;
    };
    const comp = (threshold, knee, ratio, attack, release) => {
      const k = keep(c.createDynamicsCompressor());
      k.threshold.value = threshold;
      k.knee.value = knee;
      k.ratio.value = ratio;
      k.attack.value = attack;
      k.release.value = release;
      return k;
    };
    const panner = (x, y, z) => {
      const p = keep(c.createPanner());
      p.panningModel = "HRTF";
      p.distanceModel = "inverse";
      p.refDistance = 1;
      p.rolloffFactor = 0;
      if (p.coneInnerAngle !== undefined) p.coneInnerAngle = 360;
      p.setPosition(x, y, z);
      return p;
    };
    const done = (input, output) => ({
      input,
      output,
      dispose: () => {
        for (const n of nodes) {
          try {
            n.disconnect();
          } catch {}
        }
      },
    });

    if (mode === "spatial") {
      const input = gain(1);
      const split = keep(c.createChannelSplitter(2));
      const merge = keep(c.createChannelMerger(2));
      input.connect(split);
      const L = panner(-0.9, 0, -0.5);
      const R = panner(0.9, 0, -0.5);
      split.connect(L, 0);
      split.connect(R, 1);
      L.connect(merge, 0, 0);
      R.connect(merge, 0, 1);
      // Short cross-feed room reflex.
      const send = setGain(gain(), 0.12);
      const delay = keep(c.createDelay(0.2));
      delay.delayTime.value = 0.035;
      const fb = setGain(gain(), 0.25);
      const hp = filt("highpass", 200);
      merge.connect(send);
      send.connect(delay);
      delay.connect(hp);
      hp.connect(fb);
      fb.connect(delay);
      const out = gain(1);
      merge.connect(out);
      hp.connect(out);
      return done(input, out);
    }

    if (mode === "cinema") {
      const input = gain(1);
      const split = keep(c.createChannelSplitter(2));
      const merge = keep(c.createChannelMerger(2));
      input.connect(split);
      const cL = gain(1);
      const cR = gain(1);
      const d1 = keep(c.createDelay(0.05));
      const d2 = keep(c.createDelay(0.05));
      d1.delayTime.value = 0.012;
      d2.delayTime.value = 0.022;
      split.connect(cL, 0);
      split.connect(cR, 1);
      split.connect(d1, 1);
      split.connect(d2, 0);
      cL.connect(merge, 0, 0);
      d2.connect(merge, 0, 0);
      cR.connect(merge, 0, 1);
      d1.connect(merge, 0, 1);
      const low = filt("lowshelf", 110, undefined, 3);
      const pres = filt("peaking", 6500, 0.7, 2);
      const k = comp(-22, 18, 3, 0.005, 0.18);
      merge.connect(low);
      low.connect(pres);
      pres.connect(k);
      return done(input, k);
    }

    if (mode === "dialog") {
      const input = gain(1);
      const hp = filt("highpass", 110);
      const p1 = filt("peaking", 2500, 1.1, 5);
      const p2 = filt("peaking", 4500, 1.4, 3);
      const k = comp(-28, 24, 4, 0.004, 0.15);
      input.connect(hp);
      hp.connect(p1);
      p1.connect(p2);
      p2.connect(k);
      return done(input, k);
    }

    if (mode === "concert" || mode === "stadium") {
      const input = gain(1);
      const dry = gain(1);
      const wet = gain(1);
      const conv = keep(c.createConvolver());
      const sum = gain(1);
      if (mode === "concert") {
        conv.buffer = IMPULSE(c, 2.4, 2.2);
        dry.gain.value = 0.78;
        wet.gain.value = 0.42;
      } else {
        conv.buffer = IMPULSE(c, 4.5, 1.6);
        dry.gain.value = 0.7;
        wet.gain.value = 0.55;
      }
      const hp = filt("highpass", 180);
      input.connect(dry);
      dry.connect(sum);
      input.connect(conv);
      conv.connect(hp);
      hp.connect(wet);
      wet.connect(sum);
      return done(input, sum);
    }

    if (mode === "night") {
      const input = gain(1);
      const hp = filt("highpass", 50);
      const p = filt("peaking", 3000, 0.9, 3);
      const k1 = comp(-36, 30, 8, 0.003, 0.12);
      const k2 = comp(-18, 10, 12, 0.002, 0.08);
      const out = setGain(gain(), 1.6);
      input.connect(hp);
      hp.connect(p);
      p.connect(k1);
      k1.connect(k2);
      k2.connect(out);
      return done(input, out);
    }

    if (mode === "bass") {
      const input = gain(1);
      const hp = filt("highpass", 30);
      const low = filt("lowshelf", 80, undefined, 8);
      const p = filt("peaking", 120, 1, 4);
      const k = comp(-6, 0, 20, 0.001, 0.05);
      input.connect(hp);
      hp.connect(low);
      low.connect(p);
      p.connect(k);
      return done(input, k);
    }

    if (mode === "surround" || mode === "surround71") {
      const input = gain(1);
      const split = keep(c.createChannelSplitter(2));
      input.connect(split);
      const L = gain(1);
      const R = gain(1);
      split.connect(L, 0);
      split.connect(R, 1);
      const mid = setGain(gain(), 0.5);
      L.connect(mid);
      R.connect(mid);
      const inv = setGain(gain(), -1);
      R.connect(inv);
      const side = setGain(gain(), 0.5);
      L.connect(side);
      inv.connect(side);
      const out = gain(1);
      const frontL = panner(-0.8, 0, -0.6);
      const frontR = panner(0.8, 0, -0.6);
      const center = panner(0, 0, -1);
      const rearL = panner(-1, 0, 0.8);
      const rearR = panner(1, 0, 0.8);
      L.connect(frontL);
      R.connect(frontR);
      mid.connect(center);
      side.connect(rearL);
      const inv2 = setGain(gain(), -1);
      side.connect(inv2);
      inv2.connect(rearR);
      frontL.connect(out);
      frontR.connect(out);
      center.connect(out);
      rearL.connect(out);
      rearR.connect(out);
      if (mode === "surround71") {
        // Extra height channels + LFE.
        const lfeSum = setGain(gain(), 0.5);
        L.connect(lfeSum);
        R.connect(lfeSum);
        const lfe = filt("lowpass", 110, 0.7);
        const lfeOut = setGain(gain(), 0.9);
        lfeSum.connect(lfe);
        lfe.connect(lfeOut);
        lfeOut.connect(out);
        const hl = keep(c.createDelay(0.05));
        const hr = keep(c.createDelay(0.05));
        hl.delayTime.value = 0.018;
        hr.delayTime.value = 0.024;
        const hlp = filt("lowpass", 7000);
        side.connect(hlp);
        hlp.connect(hl);
        const hinv = setGain(gain(), -1);
        hlp.connect(hinv);
        hinv.connect(hr);
        const hL = panner(-0.7, 0, 1);
        const hR = panner(0.7, 0, 1);
        hl.connect(hL);
        hr.connect(hR);
        hL.connect(out);
        hR.connect(out);
      }
      return done(input, out);
    }

    if (mode === "club") {
      const input = gain(1);
      const low = filt("lowshelf", 100, undefined, 6);
      const mid = filt("peaking", 800, 0.9, -3);
      const high = filt("highshelf", 8000, undefined, 5);
      const k = comp(-18, 12, 4, 0.003, 0.12);
      input.connect(low);
      low.connect(mid);
      mid.connect(high);
      high.connect(k);
      return done(input, k);
    }

    if (mode === "vocal") {
      const input = gain(1);
      const hp = filt("highpass", 120);
      const p = filt("peaking", 1800, 0.9, 4);
      const p2 = filt("peaking", 3500, 1.2, 2);
      const k = comp(-24, 24, 3, 0.004, 0.15);
      input.connect(hp);
      hp.connect(p);
      p.connect(p2);
      p2.connect(k);
      return done(input, k);
    }

    if (mode === "studio") {
      const input = gain(1);
      const low = filt("lowshelf", 100, undefined, 1);
      const high = filt("highshelf", 10000, undefined, 1.5);
      const k = comp(-12, 12, 2, 0.01, 0.2);
      input.connect(low);
      low.connect(high);
      high.connect(k);
      return done(input, k);
    }

    return null;
  }
}
