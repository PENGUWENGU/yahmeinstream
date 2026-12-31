// Subtitle handling: fetch via the local proxy, parse WebVTT / SRT into cues,
// find the active cue. Subtitles are drawn in an HTML overlay (not inside the
// video), so they stay visible above the upscaler canvas.
import { httpText } from "./api.js";

function parseTime(s) {
  const p = String(s).replace(",", ".").split(":").map(Number);
  if (p.length === 3) return p[0] * 3600 + p[1] * 60 + p[2];
  if (p.length === 2) return p[0] * 60 + p[1];
  return p[0] || 0;
}

function cleanCueText(s) {
  return s
    .replace(/\{\\[^}]*\}/g, "") // ASS style tags like {\an8}
    .replace(/<[^>]+>/g, "") // <i>, <v Speaker>, <font ...>, timestamps
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/[ \t]+\n/g, "\n")
    .trim();
}

/** Parse WebVTT or SubRip text into sorted [{start, end, text}] (seconds). */
export function parseSubtitle(text) {
  if (!text) return [];
  const t = String(text).replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  if (/\[Events\]/i.test(t) || /^\s*Dialogue\s*:/im.test(t)) return parseAss(t);
  const cues = [];
  const timeRe = /(\d{1,3}:\d{2}(?::\d{2})?[.,]\d{1,3})\s*-->\s*(\d{1,3}:\d{2}(?::\d{2})?[.,]\d{1,3})/;
  for (const block of t.split(/\n{2,}/)) {
    const lines = block.split("\n");
    const idx = lines.findIndex((l) => l.includes("-->"));
    if (idx === -1) continue;
    const m = timeRe.exec(lines[idx]);
    if (!m) continue;
    const start = parseTime(m[1]);
    const end = parseTime(m[2]);
    if (!(end > start)) continue;
    const body = cleanCueText(lines.slice(idx + 1).join("\n"));
    if (body) cues.push({ start, end, text: body });
  }
  cues.sort((a, b) => a.start - b.start);
  return cues;
}

/** Split on the first n-1 commas; the rest stays in the last field. */
function splitFields(s, n) {
  const out = [];
  let start = 0;
  for (let i = 0; i < n - 1; i++) {
    const k = s.indexOf(",", start);
    if (k === -1) {
      out.push(s.slice(start));
      start = s.length;
      break;
    }
    out.push(s.slice(start, k));
    start = k + 1;
  }
  out.push(s.slice(start));
  while (out.length < n) out.push("");
  return out;
}

/** Parse Advanced SubStation Alpha (ASS/SSA) Dialogue lines. */
function parseAss(t) {
  const cues = [];
  let fields = null; // Format columns of the current section
  let inEvents = false;
  for (const raw of t.split("\n")) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith("[")) {
      inEvents = /^\[events\]$/i.test(line);
      fields = null;
      continue;
    }
    if (!inEvents) continue;
    if (/^format\s*:/i.test(line)) {
      fields = line
        .slice(line.indexOf(":") + 1)
        .split(",")
        .map((x) => x.trim().toLowerCase());
      continue;
    }
    if (!/^dialogue\s*:/i.test(line)) continue;
    const cols = fields && fields.includes("start") && fields.includes("end")
      ? fields
      : ["layer", "start", "end", "style", "name", "marginl", "marginr", "marginv", "effect", "text"];
    const parts = splitFields(line.slice(line.indexOf(":") + 1).trimStart(), cols.length);
    const start = parseTime(parts[cols.indexOf("start")]);
    const end = parseTime(parts[cols.indexOf("end")]);
    const textIdx = cols.indexOf("text");
    let body = textIdx >= 0 ? parts[textIdx] : "";
    body = body
      .replace(/\\N/g, "\n")
      .replace(/\\n/g, "\n")
      .replace(/\\h/g, " ")
      .replace(/\{[^}]*\}/g, "");
    body = cleanCueText(body);
    if (body && end > start) cues.push({ start, end, text: body });
  }
  cues.sort((a, b) => a.start - b.start);
  return cues;
}

/** Fetch and parse one subtitle track: {file, headers}. */
export async function fetchSubtitleCues(track, headers) {
  const text = await httpText(track.file, { headers: headers || {} });
  return parseSubtitle(text);
}

/** Binary search for the cue at `time` (seconds). Returns null when none. */
export function cueAt(cues, time) {
  let lo = 0;
  let hi = cues.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (cues[mid].start <= time) {
      found = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  if (found < 0) return null;
  // A later short cue can start inside a longer cue, so check earlier cues too.
  for (let i = found; i >= 0; i--) {
    if (time <= cues[i].end) return cues[i];
  }
  return null;
}

// Common audio / subtitle languages: short code -> English name.
export const LANG_NAMES = {
  en: "English", es: "Spanish", hi: "Hindi", ta: "Tamil", te: "Telugu", ml: "Malayalam",
  kn: "Kannada", bn: "Bengali", mr: "Marathi", gu: "Gujarati", pa: "Punjabi", ur: "Urdu",
  or: "Odia", as: "Assamese", ne: "Nepali", si: "Sinhala", sa: "Sanskrit", ar: "Arabic",
  fr: "French", de: "German", it: "Italian", pt: "Portuguese", ru: "Russian", ja: "Japanese",
  ko: "Korean", zh: "Chinese", th: "Thai", vi: "Vietnamese", id: "Indonesian", ms: "Malay",
  tl: "Filipino", tr: "Turkish", pl: "Polish", nl: "Dutch", sv: "Swedish", no: "Norwegian",
  da: "Danish", fi: "Finnish", cs: "Czech", sk: "Slovak", hu: "Hungarian", ro: "Romanian",
  bg: "Bulgarian", el: "Greek", he: "Hebrew", uk: "Ukrainian", hr: "Croatian", sr: "Serbian",
  sl: "Slovenian", ca: "Catalan", eu: "Basque", gl: "Galician", is: "Icelandic",
  sq: "Albanian", mk: "Macedonian", bs: "Bosnian", af: "Afrikaans", sw: "Swahili",
  fa: "Persian", my: "Burmese", km: "Khmer", lo: "Lao", ka: "Georgian", hy: "Armenian",
  az: "Azerbaijani", kk: "Kazakh", uz: "Uzbek", ku: "Kurdish", ps: "Pashto", am: "Amharic",
  ha: "Hausa", yo: "Yoruba", ig: "Igbo", zu: "Zulu", xh: "Xhosa", so: "Somali", la: "Latin",
};

// ISO 639-2 (3 letters, common in HLS / MPEG-TS) -> short code.
const ISO3_LANG = {
  eng: "en", spa: "es", hin: "hi", tam: "ta", tel: "te", mal: "ml", kan: "kn", ben: "bn",
  mar: "mr", guj: "gu", pan: "pa", urd: "ur", ori: "or", asm: "as", nep: "ne", sin: "si",
  san: "sa", ara: "ar", fra: "fr", fre: "fr", deu: "de", ger: "de", ita: "it", por: "pt",
  rus: "ru", jpn: "ja", kor: "ko", zho: "zh", chi: "zh", cmn: "zh", yue: "zh", tha: "th",
  vie: "vi", ind: "id", msa: "ms", may: "ms", fil: "tl", tgl: "tl", tur: "tr", pol: "pl",
  nld: "nl", dut: "nl", swe: "sv", nor: "no", nob: "no", dan: "da", fin: "fi", ces: "cs",
  cze: "cs", slk: "sk", slo: "sk", hun: "hu", ron: "ro", rum: "ro", bul: "bg", ell: "el",
  gre: "el", heb: "he", ukr: "uk", hrv: "hr", srp: "sr", slv: "sl", cat: "ca", eus: "eu",
  baq: "eu", glg: "gl", isl: "is", ice: "is", sqi: "sq", alb: "sq", mkd: "mk", bos: "bs",
  afr: "af", swa: "sw", swh: "sw", fas: "fa", per: "fa", pus: "ps", mya: "my", bur: "my",
  khm: "km", lao: "lo", kat: "ka", geo: "ka", hye: "hy", arm: "hy", aze: "az", kaz: "kk",
  uzb: "uz", kur: "ku", amh: "am", hau: "ha", yor: "yo", ibo: "ig", zul: "zu", xho: "xh",
  som: "so", lat: "la", und: "", mul: "",
};

/** Short language code from a label or code ("English", "en", "eng", "Spanish (LA)" -> en/es). */
export function normLang(s) {
  const v = String(s || "").trim().toLowerCase();
  if (!v) return "";
  if (/^(en|eng|english)\b/.test(v)) return "en";
  if (/^(es|spa|sp|spanish|espa[nñ]ol|latino|castellano)\b/.test(v)) return "es";
  const first = v.split(/[-_\s(]/)[0];
  if (Object.prototype.hasOwnProperty.call(LANG_NAMES, first)) return first;
  if (Object.prototype.hasOwnProperty.call(ISO3_LANG, first)) return ISO3_LANG[first];
  for (const [code, name] of Object.entries(LANG_NAMES)) {
    if (name.toLowerCase() === v) return code;
  }
  return first;
}

export function langName(code) {
  const c = normLang(code);
  if (c && LANG_NAMES[c]) return LANG_NAMES[c];
  const raw = String(code || "").trim();
  return raw ? raw.toUpperCase() : "";
}

// ---------------------------------------------------------------------------
// SDH (Subtitles for the Deaf and Hard of hearing)
// SDH tracks include sound descriptions, music notes and speaker labels, so
// the text lines up with what is heard on screen.
// ---------------------------------------------------------------------------

const SDH_LABEL_RE = /(^|[^a-z])(sdh|cc|closed[ -]?captions?|hearing[ -]?impaired|deaf|hoh)([^a-z]|$)/i;

/** True when a subtitle label / track name marks it as SDH or CC. */
export function isSdhLabel(label) {
  return SDH_LABEL_RE.test(String(label || ""));
}

/** True when a subtitle object is marked as SDH. */
export function isSdhSubtitle(sub) {
  return !!(sub && (sub.sdh === true || isSdhLabel(sub.label)));
}

const SDH_MARK_RE = /\[[^\]]{1,60}\]|\([^)]{1,50}\)|[\u266a\u266b\u266c]|^\s*[A-Z][A-Z0-9 .'-]{1,20}:/;

/** Content check: how many cues look like SDH (sound tags, notes, speaker labels). */
export function sdhInfo(cues) {
  const list = Array.isArray(cues) ? cues : [];
  const total = list.length;
  let marked = 0;
  for (const c of list) {
    const text = String((c && c.text) || "");
    const lines = text.split("\n");
    if (SDH_MARK_RE.test(text) || lines.some((l) => SDH_MARK_RE.test(l))) marked++;
  }
  const ratio = total ? marked / total : 0;
  const sdh = total >= 10 ? marked >= 2 && ratio >= 0.05 : total > 0 && marked >= 1 && ratio >= 0.09;
  return { total, marked, ratio, sdh };
}

/**
 * English tracks for the Subtitles sheet.
 * Anime with "SDH only" keeps only SDH tracks when the stream names any;
 * when none is named, all English tracks stay so the player can pick the one
 * whose text looks like SDH.
 */
export function pickAnimeSubtitles(subs, anime, sdhOnly = true) {
  const list = Array.isArray(subs) ? subs : [];
  if (!anime || !sdhOnly) return list;
  const sdh = list.filter(isSdhSubtitle);
  return sdh.length ? sdh : list;
}
