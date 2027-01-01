// MPEG-TS audio track tools for the local HLS proxy.
//
// Some MeowTV / Catflix streams are one MPEG-TS file with many audio tracks
// (for example Hindi first, then English, Tamil, Telugu...). hls.js always
// decodes the first audio track, so the video plays in the wrong language.
// filterTs() reads the stream's PAT/PMT, keeps the video and ONE audio track
// for the wanted language, rebuilds the PMT, and drops the other audio packets.
// tsAudioInfo() lists the audio languages in a stream for the player's picker.

// ISO 639-2 (3 letters, as carried in the PMT) -> short language code.
const ISO3 = {
  eng: "en", spa: "es", hin: "hi", tam: "ta", tel: "te", mal: "ml", kan: "kn",
  ben: "bn", mar: "mr", guj: "gu", pan: "pa", urd: "ur", ori: "or", asm: "as",
  san: "sa", nep: "ne", sin: "si", ara: "ar", fra: "fr", fre: "fr", deu: "de",
  ger: "de", ita: "it", por: "pt", rus: "ru", jpn: "ja", kor: "ko", zho: "zh",
  chi: "zh", cmn: "zh", yue: "zh", tha: "th", vie: "vi", ind: "id", msa: "ms",
  may: "ms", fil: "tl", tgl: "tl", tur: "tr", pol: "pl", nld: "nl", dut: "nl",
  swe: "sv", nor: "no", nob: "no", nno: "no", dan: "da", fin: "fi", ces: "cs",
  cze: "cs", slk: "sk", slo: "sk", hun: "hu", ron: "ro", rum: "ro", bul: "bg",
  ell: "el", gre: "el", heb: "he", ukr: "uk", hrv: "hr", srp: "sr", slv: "sl",
  cat: "ca", eus: "eu", baq: "eu", glg: "gl", isl: "is", ice: "is", sqi: "sq",
  alb: "sq", mkd: "mk", mac: "mk", bos: "bs", afr: "af", swa: "sw", swh: "sw",
  lat: "la", mya: "my", bur: "my", khm: "km", lao: "lo", kat: "ka", geo: "ka",
  hye: "hy", arm: "hy", aze: "az", kaz: "kk", uzb: "uz", kur: "ku",
  fas: "fa", per: "fa", pus: "ps", amh: "am", hau: "ha", yor: "yo", ibo: "ig",
  zul: "zu", xho: "xh", som: "so", mlg: "mg", cym: "cy", wel: "cy", gle: "ga",
  ina: "ia", epo: "eo", und: "", mul: "",
};

// Elementary stream types that carry audio.
const AUDIO_TYPES = new Set([0x03, 0x04, 0x0f, 0x11, 0x81, 0x87]);

/** Normalize a language code or name to a short code ("eng" / "English" -> "en"). */
export function normAudioCode(v) {
  const s = String(v || "").trim().toLowerCase().split(/[-_\s(]/)[0];
  if (!s) return "";
  if (s === "english") return "en";
  if (s === "spanish" || s === "espanol" || s === "español" || s === "latino" || s === "castellano") return "es";
  if (s.length === 2) return s;
  if (Object.prototype.hasOwnProperty.call(ISO3, s)) return ISO3[s];
  const full = String(v || "").trim().toLowerCase();
  for (const [k, code] of Object.entries(ISO3)) {
    if (k.length > 3 && full.startsWith(k)) return code;
  }
  return s.slice(0, 3);
}

function chooseIndex(audios, pref) {
  const raw = String(pref == null ? "" : pref).trim();
  // "#3" picks the 3rd audio track by position (0-based): used for tracks with no language tag.
  const byIdx = /^#(\d+)$/.exec(raw);
  if (byIdx) {
    const i = Number(byIdx[1]);
    return i >= 0 && i < audios.length ? i : 0;
  }
  // A language code or name ("hi", "Hindi") picks the matching track; English is the default.
  const code = normAudioCode(raw);
  if (code) {
    const picked = audios.findIndex((a) => a.code === code);
    if (picked >= 0) return picked;
  }
  const idx = audios.findIndex((a) => a.code === "en");
  return idx >= 0 ? idx : 0;
}

function crc32Mpeg(bytes) {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc ^= bytes[i] << 24;
    for (let k = 0; k < 8; k++) {
      crc = crc & 0x80000000 ? ((crc << 1) ^ 0x04c11db7) >>> 0 : (crc << 1) >>> 0;
    }
  }
  return crc >>> 0;
}

/** True when bytes look like a sequence of 188-byte MPEG-TS packets. */
export function isTs(buf) {
  const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf || 0);
  if (b.length < 188 || b[0] !== 0x47) return false;
  const n = Math.min(b.length, 188 * 8);
  for (let i = 188; i + 1 <= n; i += 188) if (b[i] !== 0x47) return false;
  return true;
}

/**
 * Some CDNs send a small PNG/WebP cover before the MPEG-TS packets
 * (content-type image/png). Return the TS part, or null when the bytes are
 * not an image-wrapped TS segment.
 */
export function unwrapImageTs(input) {
  const b = input instanceof Uint8Array ? input : new Uint8Array(input || 0);
  if (b.length < 188 * 4 + 16 || isTs(b)) return null;
  const isPng = b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;
  const isWebp =
    b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 &&
    b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50;
  const isGif = b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46;
  const isJpeg = b[0] === 0xff && b[1] === 0xd8;
  if (!isPng && !isWebp && !isGif && !isJpeg) return null;
  const max = Math.min(b.length - 188 * 4, 64 * 1024);
  for (let off = 8; off <= max; off++) {
    if (b[off] !== 0x47) continue;
    let ok = true;
    for (let k = 1; k <= 4; k++) {
      if (b[off + 188 * k] !== 0x47) {
        ok = false;
        break;
      }
    }
    if (ok) return b.subarray(off);
  }
  return null;
}

function parsePatPmtPid(b) {
  for (let off = 0; off + 188 <= b.length; off += 188) {
    if (b[off] !== 0x47) return -1;
    const pid = ((b[off + 1] & 0x1f) << 8) | b[off + 2];
    if (pid !== 0 || !(b[off + 1] & 0x40)) continue;
    const afc = (b[off + 3] >> 4) & 3;
    if (afc === 2) continue;
    let p = off + 4;
    if (afc === 3) p += 1 + b[p];
    p += 1 + b[p]; // pointer_field
    if (p + 12 > off + 188 || b[p] !== 0x00) continue;
    const secLen = ((b[p + 1] & 0x0f) << 8) | b[p + 2];
    const end = Math.min(off + 188, p + 3 + secLen - 4);
    for (let i = p + 8; i + 4 <= end; i += 4) {
      const prog = (b[i] << 8) | b[i + 1];
      const pmtPid = ((b[i + 2] & 0x1f) << 8) | b[i + 3];
      if (prog !== 0) return pmtPid;
    }
  }
  return -1;
}

/** Join PMT packets into one section (returns null when it is not complete). */
function collectPmt(b, pmtPid) {
  let collecting = false;
  let need = 0;
  let chunks = [];
  let total = 0;
  const pmtPacket = [];
  for (let off = 0; off + 188 <= b.length; off += 188) {
    if (b[off] !== 0x47) return null;
    const pid = ((b[off + 1] & 0x1f) << 8) | b[off + 2];
    if (pid !== pmtPid) continue;
    const pusi = !!(b[off + 1] & 0x40);
    const afc = (b[off + 3] >> 4) & 3;
    if (afc === 2) continue;
    let p = off + 4;
    if (afc === 3) p += 1 + b[p];
    if (pusi) {
      p += 1 + b[p]; // pointer_field
      if (p + 3 > off + 188) return null;
      const secLen = ((b[p + 1] & 0x0f) << 8) | b[p + 2];
      need = 3 + secLen;
      chunks = [b.subarray(p, off + 188)];
      total = chunks[0].length;
      collecting = true;
    } else if (collecting) {
      const take = Math.min(off + 188 - p, need - total);
      chunks.push(b.subarray(p, p + take));
      total += take;
    } else {
      continue;
    }
    if (total >= need) {
      const out = new Uint8Array(need);
      let w = 0;
      for (const c of chunks) {
        const n = Math.min(c.length, need - w);
        out.set(c.subarray(0, n), w);
        w += n;
        if (w >= need) break;
      }
      return out;
    }
  }
  return null;
}

function parsePmt(sec) {
  if (!sec || sec.length < 16 || sec[0] !== 0x02) return null;
  const secLen = ((sec[1] & 0x0f) << 8) | sec[2];
  const total = 3 + secLen;
  const loopEnd = total - 4;
  const progInfoLen = ((sec[10] & 0x0f) << 8) | sec[11];
  const programInfo = sec.subarray(12, 12 + progInfoLen);
  const streams = [];
  let i = 12 + progInfoLen;
  while (i + 5 <= loopEnd) {
    const type = sec[i];
    const pid = ((sec[i + 1] & 0x1f) << 8) | sec[i + 2];
    const esLen = ((sec[i + 3] & 0x0f) << 8) | sec[i + 4];
    const entry = sec.subarray(i, Math.min(loopEnd, i + 5 + esLen));
    let raw = "";
    let d = i + 5;
    const dEnd = Math.min(loopEnd, d + esLen);
    while (d + 2 <= dEnd) {
      const tag = sec[d];
      const len = sec[d + 1];
      if (tag === 0x0a && len >= 3) {
        raw = String.fromCharCode(sec[d + 2], sec[d + 3], sec[d + 4]).replace(/\0/g, "").toLowerCase();
        break;
      }
      d += 2 + len;
    }
    streams.push({
      type,
      pid,
      entry: Uint8Array.from(entry),
      raw,
      code: normAudioCode(raw),
      isAudio: AUDIO_TYPES.has(type) || (type === 0x06 && /ac-?3|ec-?3/i.test(raw)),
    });
    i += 5 + esLen;
  }
  return { header: Uint8Array.from(sec.subarray(0, 12)), programInfo: Uint8Array.from(programInfo), streams };
}

function buildPmt(parsed, chosen) {
  const kept = parsed.streams.filter((s) => !s.isAudio || s === chosen);
  let size = 12 + parsed.programInfo.length + 4;
  for (const s of kept) size += s.entry.length;
  const sec = new Uint8Array(size);
  sec.set(parsed.header, 0);
  sec.set(parsed.programInfo, 12);
  let w = 12 + parsed.programInfo.length;
  for (const s of kept) {
    sec.set(s.entry, w);
    w += s.entry.length;
  }
  const sectionLength = size - 3;
  sec[1] = 0xb0 | ((sectionLength >> 8) & 0x0f);
  sec[2] = sectionLength & 0xff;
  const ver = (((sec[5] >> 1) & 0x1f) + 1) & 0x1f;
  sec[5] = (sec[5] & 0xc1) | (ver << 1);
  const crc = crc32Mpeg(sec.subarray(0, size - 4));
  sec[size - 4] = (crc >>> 24) & 0xff;
  sec[size - 3] = (crc >>> 16) & 0xff;
  sec[size - 2] = (crc >>> 8) & 0xff;
  sec[size - 1] = crc & 0xff;
  return sec;
}

function analyze(buf, pref) {
  const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf || 0);
  if (!isTs(b)) return null;
  const pmtPid = parsePatPmtPid(b);
  if (pmtPid < 0) return null;
  const sec = collectPmt(b, pmtPid);
  if (!sec) return null;
  const parsed = parsePmt(sec);
  if (!parsed) return null;
  const audios = parsed.streams.filter((s) => s.isAudio);
  if (!audios.length) return null;
  const idx = chooseIndex(audios, pref);
  return { b, pmtPid, parsed, audios, chosen: audios[idx], chosenIndex: idx };
}

/**
 * Pick one audio track in an MPEG-TS buffer.
 * Returns the new bytes, or null when nothing needs to change (not TS, one audio track, or PMT too big).
 */
export function filterTs(buf, pref) {
  const a = analyze(buf, pref);
  if (!a || a.audios.length < 2) return null;
  const { b, pmtPid, parsed, audios, chosen } = a;
  const newSec = buildPmt(parsed, chosen);
  if (newSec.length + 5 > 188) return null;
  const drop = new Set(audios.filter((x) => x !== chosen).map((x) => x.pid));
  const out = new Uint8Array(b.length);
  let w = 0;
  let pmtWritten = false;
  for (let off = 0; off + 188 <= b.length; off += 188) {
    if (b[off] !== 0x47) return null;
    const pid = ((b[off + 1] & 0x1f) << 8) | b[off + 2];
    if (pid === pmtPid) {
      if (!(b[off + 1] & 0x40) || pmtWritten) continue;
      pmtWritten = true;
      out[w] = 0x47;
      out[w + 1] = (b[off + 1] & 0x1f) | 0x40;
      out[w + 2] = b[off + 2];
      out[w + 3] = 0x10 | (b[off + 3] & 0x0f);
      out[w + 4] = 0x00;
      out.set(newSec, w + 5);
      out.fill(0xff, w + 5 + newSec.length, w + 188);
      w += 188;
      continue;
    }
    if (drop.has(pid)) continue;
    out.set(b.subarray(off, off + 188), w);
    w += 188;
  }
  return out.subarray(0, w);
}

/** Audio languages inside an MPEG-TS buffer: [{code, raw}], plus the chosen code. */
export function tsAudioInfo(buf, pref) {
  const a = analyze(buf, pref);
  if (!a) return null;
  return {
    tracks: a.audios.map((x) => ({ code: x.code, raw: x.raw })),
    selected: a.chosen.code,
    selectedIndex: a.chosenIndex,
  };
}
