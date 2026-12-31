// Subtitle auto-sync.
// 1. Record a short audio chunk from the playing video (captureStream + MediaRecorder).
// 2. Ask the local ElevenLabs proxy to transcribe it with word timestamps
//    (POST /api/elevenlabs/transcribe -> api.elevenlabs.io/v1/speech-to-text, scribe_v1).
// 3. Match subtitle cues to the spoken words and compute the timing offset
//    (and a small speed correction when there is enough data).
// 4. Without a key or when the proxy is not available, use speech-energy
//    detection on the same recorded chunk (no external service needed).
// The result is a {offset, scale}: cue time -> cue time * scale + offset.

import { proxyToken } from "./api.js";

const SYNC_KEY = "zstream.subsync.v1";

export function loadSyncMap() {
  try {
    const raw = localStorage.getItem(SYNC_KEY);
    const o = raw ? JSON.parse(raw) : {};
    return o && typeof o === "object" && !Array.isArray(o) ? o : {};
  } catch {
    return {};
  }
}
export function getSavedSync(file) {
  if (!file) return null;
  const m = loadSyncMap();
  const e = m[file];
  if (!e || typeof e !== "object") return null;
  const offset = Number(e.offset);
  const scale = Number(e.scale);
  if (!Number.isFinite(offset)) return null;
  return { offset, scale: Number.isFinite(scale) && scale > 0.85 && scale < 1.15 ? scale : 1, method: e.method || "", at: e.at || 0 };
}
export function saveSync(file, entry) {
  if (!file || !entry) return;
  try {
    const m = loadSyncMap();
    // Keep only the most recent 400 entries so storage stays small.
    const keys = Object.keys(m);
    if (keys.length >= 400 && !m[file]) {
      keys.sort((a, b) => (Number(m[a].at) || 0) - (Number(m[b].at) || 0));
      for (const k of keys.slice(0, keys.length - 399)) delete m[k];
    }
    m[file] = { offset: Number(entry.offset) || 0, scale: entry.scale || 1, method: entry.method || "", at: Date.now() };
    localStorage.setItem(SYNC_KEY, JSON.stringify(m));
  } catch {}
}
export function clearSync(file) {
  if (!file) return;
  try {
    const m = loadSyncMap();
    delete m[file];
    localStorage.setItem(SYNC_KEY, JSON.stringify(m));
  } catch {}
}

/** Apply {offset, scale} to parsed cues. Returns a new array. */
export function applySyncToCues(cues, sync) {
  if (!Array.isArray(cues) || !cues.length) return cues || [];
  const o = Number(sync && sync.offset) || 0;
  const s = Number(sync && sync.scale) || 1;
  if (Math.abs(o) < 0.001 && Math.abs(s - 1) < 0.0001) return cues;
  return cues.map((c) => ({ ...c, start: c.start * s + o, end: c.end * s + o }));
}

// ---------------------------------------------------------------------------
// Text alignment (pure functions, no DOM)
// ---------------------------------------------------------------------------

export function tokensOf(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/[\u2018\u2019']/g, "")
    .replace(/[^a-z0-9\u00c0-\u024f\u0370-\u03ff\u0400-\u04ff\u0590-\u06ff\u0900-\u097f\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

function flattenWords(words) {
  const out = [];
  for (const w of words || []) {
    if (!w || !Number.isFinite(Number(w.start))) continue;
    const start = Number(w.start);
    const end = Number.isFinite(Number(w.end)) ? Number(w.end) : start;
    const toks = tokensOf((w.text != null ? w.text : w.word));
    if (!toks.length) continue;
    const step = toks.length > 1 ? (end - start) / toks.length : 0;
    toks.forEach((t, i) => out.push({ t, start: start + step * i, end: start + step * (i + 1) }));
  }
  out.sort((a, b) => a.start - b.start);
  return out;
}

function pickCluster(points, width) {
  if (!points.length) return [];
  const sorted = [...points].sort((a, b) => a.offset - b.offset);
  let best = { w: -1, lo: 0, hi: 0 };
  for (let i = 0; i < sorted.length; i++) {
    const lo = sorted[i].offset;
    const hi = lo + width;
    let w = 0;
    for (let j = i; j < sorted.length && sorted[j].offset <= hi; j++) w += sorted[j].weight;
    if (w > best.w) best = { w, lo, hi };
  }
  return sorted.filter((p) => p.offset >= best.lo - 0.03 && p.offset <= best.hi + 0.03);
}

function weightedMean(points, key, weightKey = "weight") {
  let num = 0;
  let den = 0;
  for (const p of points) {
    const w = Math.max(0.0001, Number(p[weightKey]) || 1);
    num += p[key] * w;
    den += w;
  }
  return den ? num / den : 0;
}

function round(n, d) {
  const f = 10 ** d;
  return Math.round(n * f) / f;
}

/**
 * Align cues to transcript words (absolute timeline, seconds).
 * Returns {ok, offset, scale, anchors, used, confidence, errorMs} or {ok:false, reason}.
 */
export function alignCuesToWords(cues, words, opts = {}) {
  const tokens = flattenWords(words);
  if (!tokens.length) return { ok: false, reason: "no_words" };
  const list = (cues || []).filter((c) => c && Number.isFinite(c.start) && Number.isFinite(c.end) && c.end > c.start && tokensOf(c.text).length);
  if (!list.length) return { ok: false, reason: "no_cues" };
  const wStart = tokens[0].start;
  const wEnd = tokens[tokens.length - 1].end;
  const maxCues = Math.max(10, Number(opts.maxCues) || 140);
  const stride = Math.max(1, Math.floor(list.length / maxCues));
  const anchors = [];
  let considered = 0;

  for (let ci = 0; ci < list.length; ci += stride) {
    const cue = list[ci];
    if (cue.end < wStart - 1 || cue.start > wEnd + 1) continue;
    considered++;
    const ct = tokensOf(cue.text);
    const m = ct.length;
    if (!m) continue;
    // Token index range near this cue on the timeline.
    let lo = 0;
    while (lo < tokens.length && tokens[lo].start < cue.start - 18) lo++;
    let best = null;
    for (let s = lo; s < tokens.length && tokens[s].start <= cue.start + 18; s++) {
      const first = tokens[s].t;
      if (m > 1 && first !== ct[0] && first !== ct[1]) continue;
      if (m === 1 && (first !== ct[0] || first.length < 3)) continue;
      let k = s;
      let matched = 0;
      let firstStart = null;
      let lastStart = null;
      for (let ti = 0; ti < m; ti++) {
        let found = -1;
        const limit = Math.min(tokens.length, k + 14);
        for (let j = k; j < limit; j++) {
          if (tokens[j].t === ct[ti]) {
            found = j;
            break;
          }
        }
        if (found >= 0) {
          if (firstStart == null) firstStart = tokens[found].start;
          lastStart = tokens[found].start;
          matched++;
          k = found + 1;
        }
      }
      if (!matched) continue;
      const score = matched / m;
      // A match must cover at least 60% of the cue and be at least 2 words, unless the cue is 1 word.
      const okScore = m === 1 ? score === 1 : score >= 0.6 && matched >= 2;
      if (!okScore) continue;
      const cand = { score, matched, startTok: firstStart, dist: Math.abs(firstStart - cue.start) };
      if (
        !best ||
        cand.score > best.score + 0.001 ||
        (Math.abs(cand.score - best.score) <= 0.001 && cand.dist < best.dist)
      ) {
        best = cand;
      }
    }
    if (!best) continue;
    anchors.push({
      offset: best.startTok - cue.start,
      weight: best.matched * (m >= 3 ? 1.2 : 0.8),
      x: cue.start,
      matched: best.matched,
    });
  }

  if (!anchors.length) return { ok: false, reason: "no_match" };
  const cluster = pickCluster(anchors, 0.5);
  if (cluster.length < (anchors.length >= 4 ? 2 : 1)) return { ok: false, reason: "no_cluster", anchors: anchors.length };
  const totalW = anchors.reduce((a, b) => a + b.weight, 0);
  const clusterW = cluster.reduce((a, b) => a + b.weight, 0);
  let offset = weightedMean(cluster, "offset");
  let scale = 1;
  // Linear fit only when the cluster spans enough time to trust a speed change.
  const xs = cluster.map((p) => p.x);
  const spread = Math.max(...xs) - Math.min(...xs);
  if (cluster.length >= 5 && spread >= 12 && !opts.offsetOnly) {
    const mx = weightedMean(cluster, "x");
    const my = weightedMean(cluster, "offset");
    let num = 0;
    let den = 0;
    for (const p of cluster) {
      num += p.weight * (p.x - mx) * (p.offset - my);
      den += p.weight * (p.x - mx) * (p.x - mx);
    }
    if (den > 0) {
      const slope = num / den;
      const candScale = 1 + slope;
      if (candScale > 0.93 && candScale < 1.07) {
        scale = candScale;
        offset = my - slope * mx;
      }
    }
  }
  // Clamp nonsense.
  if (Math.abs(offset) > 30) {
    offset = weightedMean(cluster, "offset");
    scale = 1;
  }
  if (Math.abs(offset) > 30) return { ok: false, reason: "offset_too_large" };
  const pred = (x) => x * scale + offset - x;
  let err = 0;
  let wsum = 0;
  for (const p of cluster) {
    wsum += p.weight;
    err += p.weight * Math.abs(p.offset - pred(p.x));
  }
  const errorMs = Math.round((err / Math.max(0.0001, wsum)) * 1000);
  return {
    ok: true,
    offset: round(offset, 3),
    scale: round(scale, 5),
    anchors: anchors.length,
    used: cluster.length,
    confidence: round(clusterW / Math.max(0.0001, totalW), 3),
    errorMs,
    // Two or more cues that agree within 0.45 s are a trustworthy match.
    strong: cluster.length >= 2 && errorMs <= 450,
    considered,
  };
}

// ---------------------------------------------------------------------------
// Audio energy fallback (no external service)
// ---------------------------------------------------------------------------

/** RMS envelope in `win`-second windows. */
export function speechEnvelope(samples, sampleRate, win = 0.05) {
  const n = Math.max(1, Math.round(sampleRate * win));
  const len = samples.length;
  const count = Math.max(0, Math.floor(len / n));
  const rms = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    let sum = 0;
    const base = i * n;
    for (let j = 0; j < n; j++) {
      const v = samples[base + j] || 0;
      sum += v * v;
    }
    rms[i] = Math.sqrt(sum / n);
  }
  return { rms, win };
}

/** Speech segments [{start, end}] from an RMS envelope. */
export function speechSegments(rms, win, opts = {}) {
  const arr = rms || [];
  if (!arr.length) return [];
  const sorted = Array.from(arr).sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length * 0.5)] || 0;
  const peak = sorted[Math.floor(sorted.length * 0.95)] || 0;
  const minTh = Number(opts.minThreshold) || 0.008;
  const threshold = Math.max(minTh, median * 2.2, peak * 0.12);
  const minGap = Number(opts.minGap) || 0.28;
  const minLen = Number(opts.minLen) || 0.09;
  const raw = [];
  let start = -1;
  for (let i = 0; i < arr.length; i++) {
    const on = arr[i] >= threshold;
    if (on && start < 0) start = i;
    if ((!on || i === arr.length - 1) && start >= 0) {
      const endIdx = on && i === arr.length - 1 ? i + 1 : i;
      if ((endIdx - start) * win >= minLen) raw.push({ start: start * win, end: endIdx * win });
      start = -1;
    }
  }
  const merged = [];
  for (const seg of raw) {
    const last = merged[merged.length - 1];
    if (last && seg.start - last.end <= minGap) last.end = seg.end;
    else merged.push({ ...seg });
  }
  return merged;
}

/**
 * Align cues to speech segments (absolute timeline, seconds).
 * A cue that starts close to a speech onset gets an anchor: onset - cue.start.
 */
export function alignCuesToSegments(cues, segments, opts = {}) {
  const segs = (segments || [])
    .filter((s) => s && Number.isFinite(s.start) && s.end > s.start && s.end - s.start >= 0.18)
    .sort((a, b) => a.start - b.start);
  if (!segs.length) return { ok: false, reason: "no_speech" };
  const t0 = segs[0].start;
  const t1 = segs[segs.length - 1].end;
  const list = (cues || []).filter((c) => c && Number.isFinite(c.start) && c.end > c.start && tokensOf(c.text).length);
  const anchors = [];
  for (const cue of list) {
    let best = null;
    for (let i = 0; i < segs.length; i++) {
      const seg = segs[i];
      const prev = segs[i - 1];
      // Real speech onsets only: after a pause, and not clipped by either end of the recording.
      const afterPause = !prev || seg.start - prev.end >= 0.12;
      if (!afterPause) continue;
      if (seg.start <= t0 + 0.05 || seg.start >= t1 - 0.25) continue;
      // Subtitles normally appear shortly before speech: allow speech 2.5 s earlier to 3 s later.
      if (seg.start < cue.start - 2.5 || seg.start > cue.start + 3) continue;
      const d = Math.abs(seg.start - cue.start);
      if (!best || d < best.d) best = { d, offset: seg.start - cue.start };
    }
    if (best) anchors.push({ offset: best.offset, weight: 1, x: cue.start });
  }
  // One speech onset is never enough: a pause or sound effect can line up by chance.
  if (anchors.length < 2) return { ok: false, reason: "no_match", anchors: anchors.length };
  const cluster = pickCluster(anchors, 0.4);
  // Most onsets in the chunk must agree on the same offset.
  const need = Math.max(2, Math.ceil(anchors.length * 0.5));
  if (cluster.length < need) return { ok: false, reason: "no_cluster", anchors: anchors.length };
  const offset = weightedMean(cluster, "offset");
  if (Math.abs(offset) > 15) return { ok: false, reason: "offset_too_large" };
  const mad = cluster.reduce((a, p) => a + Math.abs(p.offset - offset), 0) / cluster.length;
  const confidence = cluster.length / anchors.length;
  if (mad > 0.3) return { ok: false, reason: "no_cluster", anchors: anchors.length };
  return {
    ok: true,
    offset: round(offset, 3),
    scale: 1,
    anchors: anchors.length,
    used: cluster.length,
    confidence: round(confidence, 3),
    errorMs: Math.round(mad * 1000),
    strong: cluster.length >= 2 && confidence >= 0.5 && mad <= 0.22,
    method: "audio",
  };
}

// ---------------------------------------------------------------------------
// Browser audio capture + local proxy calls
// ---------------------------------------------------------------------------

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    try {
      const fr = new FileReader();
      fr.onload = () => {
        const s = String(fr.result || "");
        resolve(s.slice(s.indexOf(",") + 1));
      };
      fr.onerror = () => reject(new Error("Could not read the audio chunk"));
      fr.readAsDataURL(blob);
    } catch (e) {
      reject(e);
    }
  });
}

/** Record `seconds` of the video's audio (the video keeps playing). */
export async function captureAudioChunk(video, seconds = 10, signal) {
  if (!video) return { ok: false, error: "no_video" };
  let stream = null;
  try {
    stream = typeof video.captureStream === "function" ? video.captureStream() : typeof video.mozCaptureStream === "function" ? video.mozCaptureStream() : null;
  } catch {
    stream = null;
  }
  const tracks = stream && stream.getAudioTracks ? stream.getAudioTracks() : [];
  // Only the sound is needed. A live capture track keeps the browser tapping
  // the player's audio and video output, which can hold the sound behind the
  // picture, so stop the video track at once and every track when the sample
  // is done.
  const stopTracks = () => {
    try {
      const all = stream && stream.getTracks ? stream.getTracks() : tracks;
      for (const t of all) t.stop();
    } catch {}
    try {
      for (const t of tracks) t.stop();
    } catch {}
  };
  if (stream && stream.getVideoTracks) {
    try {
      for (const t of stream.getVideoTracks()) t.stop();
    } catch {}
  }
  if (!tracks.length) return { ok: false, error: "no_audio_track" };
  if (typeof window === "undefined" || typeof window.MediaRecorder !== "function") {
    stopTracks();
    return { ok: false, error: "no_recorder" };
  }
  const audioStream = new MediaStream(tracks);
  const types = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];
  const mimeType = types.find((t) => {
    try {
      return MediaRecorder.isTypeSupported(t);
    } catch {
      return false;
    }
  });
  let rec;
  try {
    rec = new MediaRecorder(audioStream, mimeType ? { mimeType, audioBitsPerSecond: 64000 } : undefined);
  } catch (e) {
    stopTracks();
    return { ok: false, error: "recorder_failed" };
  }
  const chunks = [];
  rec.ondataavailable = (e) => {
    if (e.data && e.data.size) chunks.push(e.data);
  };
  const stopped = new Promise((resolve) => {
    rec.onstop = () => resolve(new Blob(chunks, { type: rec.mimeType || mimeType || "audio/webm" }));
  });
  const ms = Math.max(3, Math.min(20, Number(seconds) || 10)) * 1000;
  const startAt = Number(video.currentTime) || 0;
  try {
    rec.start(250);
  } catch {
    stopTracks();
    return { ok: false, error: "recorder_failed" };
  }
  // Sleep in short steps so a closed player or a new stream stops recording at once.
  const waitUntil = Date.now() + ms;
  while (Date.now() < waitUntil) {
    if (signal && signal.aborted) break;
    await new Promise((r) => setTimeout(r, Math.min(200, Math.max(1, waitUntil - Date.now()))));
  }
  if (signal && signal.aborted) {
    try {
      if (rec.state !== "inactive") rec.stop();
    } catch {}
    try {
      rec.ondataavailable = null;
      rec.onstop = null;
    } catch {}
    stopTracks();
    return { ok: false, error: "aborted" };
  }
  try {
    if (rec.state !== "inactive") rec.stop();
  } catch {}
  // Never wait forever if the recorder does not fire "stop".
  const blob = await Promise.race([
    stopped,
    new Promise((r) => setTimeout(() => r(new Blob(chunks, { type: rec.mimeType || mimeType || "audio/webm" })), 3000)),
  ]);
  // Release the whole capture so the sound returns to the direct path (the
  // video's own audio keeps playing).
  try {
    rec.ondataavailable = null;
    rec.onstop = null;
  } catch {}
  stopTracks();
  if (!blob || blob.size < 400) return { ok: false, error: "empty_audio" };
  return { ok: true, blob, mime: blob.type || "audio/webm", startAt, seconds: ms / 1000 };
}

/** POST /api/elevenlabs/transcribe -> {ok, words, text, simulated, error}. */
export async function transcribeChunk({ audio, mime, key, language, signal }) {
  try {
    const token = proxyToken();
    const init = {
      method: "POST",
      headers: { "content-type": "application/json", ...(token ? { "x-yahstream-token": token } : {}) },
      body: JSON.stringify({ audio, mime, key: key || "", language: language || "en" }),
    };
    if (signal) init.signal = signal;
    const res = await fetch("/api/elevenlabs/transcribe", init);
    if (!res.ok) return { ok: false, error: `proxy_${res.status}`, words: [] };
    const data = await res.json();
    if (!data || !data.ok) return { ok: false, error: (data && data.error) || "transcribe_failed", words: [] };
    const words = (Array.isArray(data.words) ? data.words : [])
      .map((w) => ({ text: String(w.text || w.word || ""), start: Number(w.start), end: Number(w.end) }))
      .filter((w) => w.text && Number.isFinite(w.start));
    return { ok: words.length > 0, words, text: data.text || "", simulated: !!data.simulated };
  } catch (e) {
    return { ok: false, error: "proxy_unreachable", words: [] };
  }
}

/** Speech segments from a recorded audio Blob (absolute times = startAt + local). */
export async function segmentsFromBlob(blob, startAt = 0) {
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return [];
    const ctx = new AC();
    let buf;
    try {
      buf = await ctx.decodeAudioData(await blob.arrayBuffer());
    } finally {
      try {
        ctx.close();
      } catch {}
    }
    const ch = buf.numberOfChannels > 1 ? 2 : 1;
    const n = buf.length;
    const mono = new Float32Array(n);
    for (let c = 0; c < ch; c++) {
      const data = buf.getChannelData(c);
      for (let i = 0; i < n; i++) mono[i] += data[i] / ch;
    }
    const env = speechEnvelope(mono, buf.sampleRate);
    const segs = speechSegments(env.rms, env.win);
    return segs.map((s) => ({ start: s.start + startAt, end: s.end + startAt }));
  } catch {
    return [];
  }
}

/**
 * Full sync for one recorded context. Pure orchestration around the helpers
 * above so the same code runs in the app and in tests.
 * deps: {capture(), transcribe(audioB64, mime), segments(blob), simulate?}
 */
export async function runAudioSync({ video, cues, key, language = "en", seconds = 10, startAt, onStage, signal, deps = {} }) {
  const stop = () => !!(signal && signal.aborted);
  if (stop()) return { ok: false, error: "aborted" };
  const stage = (s) => {
    try {
      onStage && onStage(s);
    } catch {}
  };
  // Simulation hook for tests: window.__zsSyncSim = { words: [...] } (absolute times).
  const sim = typeof window !== "undefined" && window.__zsSyncSim && Array.isArray(window.__zsSyncSim.words) ? window.__zsSyncSim : null;
  if (sim) {
    stage("words");
    const r = alignCuesToWords(cues, sim.words);
    return r.ok ? { ...r, method: "elevenlabs", simulated: true } : { ok: false, error: "No matching speech was found in subtitles.", ...r };
  }
  stage("listening");
  const capFn = deps.capture || (() => captureAudioChunk(video, seconds, signal));
  const chunk = await capFn();
  if (stop()) return { ok: false, error: "aborted" };
  if (!chunk || !chunk.ok) {
    if (chunk && chunk.error === "aborted") return { ok: false, error: "aborted" };
    return { ok: false, error: "Audio capture is not available for this stream. Use Subtitle sync for a manual offset." };
  }
  stage("transcribing");
  let tr = { ok: false, words: [] };
  try {
    const audio = deps.transcribe ? chunk.audio : await blobToBase64(chunk.blob);
    if (stop()) return { ok: false, error: "aborted" };
    tr = await (deps.transcribe ? deps.transcribe(audio, chunk.mime, key, language) : transcribeChunk({ audio, mime: chunk.mime, key, language, signal }));
  } catch {
    tr = { ok: false, words: [] };
  }
  if (stop()) return { ok: false, error: "aborted" };
  let best = null;
  if (tr && tr.ok && tr.words && tr.words.length) {
    const abs = tr.words.map((w) => ({ text: w.text, start: w.start + chunk.startAt, end: w.end + chunk.startAt }));
    const r = alignCuesToWords(cues, abs);
    if (r.ok) best = { ...r, method: "elevenlabs", simulated: !!tr.simulated };
    // A clear word-level match is the best result possible; use it now.
    if (best && best.strong !== false) return best;
  }
  // Fallback: speech energy in the same chunk.
  if (stop()) return { ok: false, error: "aborted" };
  stage("analysing audio");
  let segs = [];
  try {
    if (deps.segments) segs = await deps.segments(chunk.blob, chunk.startAt);
    else segs = await segmentsFromBlob(chunk.blob, chunk.startAt);
  } catch {
    segs = [];
  }
  const r2 = alignCuesToSegments(cues, segs);
  if (r2.ok) {
    const r2m = { ...r2, method: "audio", transcriptError: tr && !tr.ok ? tr.error || "" : "" };
    // Prefer a strong audio match over a weak transcript match; otherwise keep the stronger one.
    if (r2m.strong || !best || best.strong === false) return r2m;
    return best;
  }
  if (best) return best;
  return {
    ok: false,
    error: tr && tr.error === "no_key" ? "No ElevenLabs key is set, and audio analysis did not find a clear offset. Set a key in Settings > Audio & subtitles or adjust Subtitle sync." : "Could not line up the subtitles with this audio clearly. Try again in a moment, or adjust Subtitle sync.",
  };
}

export function syncLabel(sync) {
  if (!sync) return "Not synced";
  const o = Number(sync.offset) || 0;
  const s = Number(sync.scale) || 1;
  const parts = [`${o >= 0 ? "+" : ""}${o.toFixed(2).replace(/0+$/, "").replace(/\.$/, "")}s`];
  if (Math.abs(s - 1) > 0.001) parts.push(`speed ${s.toFixed(3)}×`);
  parts.push(sync.method === "elevenlabs" ? "ElevenLabs" : "audio");
  return parts.join(" · ");
}
