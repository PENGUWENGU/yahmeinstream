package com.yahstream.app;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * MPEG-TS audio track tools for the local HLS proxy (Java twin of tools/ts_audio.mjs).
 *
 * Some MeowTV / Catflix streams are one MPEG-TS file with many audio tracks
 * (for example Hindi first, then English, Tamil, Telugu...). hls.js only plays
 * the first audio track. filter() reads the stream's PAT/PMT, keeps the video
 * and ONE audio track for the wanted language, rebuilds the PMT, and drops the
 * other audio packets. info() lists the audio languages for the player's picker.
 */
final class TsAudio {
  static final class Track {
    final String code;
    final String raw;

    Track(String code, String raw) {
      this.code = code;
      this.raw = raw;
    }
  }

  static final class Info {
    final List<Track> tracks;
    final String selected;
    final int selectedIndex;

    Info(List<Track> tracks, String selected, int selectedIndex) {
      this.tracks = tracks;
      this.selected = selected;
      this.selectedIndex = selectedIndex;
    }
  }

  private static final Map<String, String> ISO3 = new HashMap<>();
  private static final Set<Integer> AUDIO_TYPES = new HashSet<>();

  static {
    // ISO 639-2 (3 letters, as carried in the PMT) -> short language code.
    String[][] pairs = {
      {"eng", "en"}, {"spa", "es"}, {"hin", "hi"}, {"tam", "ta"}, {"tel", "te"}, {"mal", "ml"},
      {"kan", "kn"}, {"ben", "bn"}, {"mar", "mr"}, {"guj", "gu"}, {"pan", "pa"}, {"urd", "ur"},
      {"ori", "or"}, {"asm", "as"}, {"san", "sa"}, {"nep", "ne"}, {"sin", "si"}, {"ara", "ar"},
      {"fra", "fr"}, {"fre", "fr"}, {"deu", "de"}, {"ger", "de"}, {"ita", "it"}, {"por", "pt"},
      {"rus", "ru"}, {"jpn", "ja"}, {"kor", "ko"}, {"zho", "zh"}, {"chi", "zh"}, {"cmn", "zh"},
      {"yue", "zh"}, {"tha", "th"}, {"vie", "vi"}, {"ind", "id"}, {"msa", "ms"}, {"may", "ms"},
      {"fil", "tl"}, {"tgl", "tl"}, {"tur", "tr"}, {"pol", "pl"}, {"nld", "nl"}, {"dut", "nl"},
      {"swe", "sv"}, {"nor", "no"}, {"nob", "no"}, {"nno", "no"}, {"dan", "da"}, {"fin", "fi"},
      {"ces", "cs"}, {"cze", "cs"}, {"slk", "sk"}, {"slo", "sk"}, {"hun", "hu"}, {"ron", "ro"},
      {"rum", "ro"}, {"bul", "bg"}, {"ell", "el"}, {"gre", "el"}, {"heb", "he"}, {"ukr", "uk"},
      {"hrv", "hr"}, {"srp", "sr"}, {"slv", "sl"}, {"cat", "ca"}, {"eus", "eu"}, {"baq", "eu"},
      {"glg", "gl"}, {"isl", "is"}, {"ice", "is"}, {"sqi", "sq"}, {"alb", "sq"}, {"mkd", "mk"},
      {"mac", "mk"}, {"bos", "bs"}, {"afr", "af"}, {"swa", "sw"}, {"swh", "sw"}, {"lat", "la"},
      {"mya", "my"}, {"bur", "my"}, {"khm", "km"}, {"lao", "lo"}, {"kat", "ka"}, {"geo", "ka"},
      {"hye", "hy"}, {"arm", "hy"}, {"aze", "az"}, {"kaz", "kk"}, {"uzb", "uz"}, {"kur", "ku"},
      {"fas", "fa"}, {"per", "fa"}, {"pus", "ps"}, {"amh", "am"}, {"hau", "ha"}, {"yor", "yo"},
      {"ibo", "ig"}, {"zul", "zu"}, {"xho", "xh"}, {"som", "so"}, {"mlg", "mg"}, {"cym", "cy"},
      {"wel", "cy"}, {"gle", "ga"}, {"ina", "ia"}, {"epo", "eo"}, {"und", ""}, {"mul", ""},
    };
    for (String[] p : pairs) ISO3.put(p[0], p[1]);
    int[] types = {0x03, 0x04, 0x0f, 0x11, 0x81, 0x87};
    for (int t : types) AUDIO_TYPES.add(t);
  }

  private TsAudio() {}

  /** Normalize a language code or name to a short code ("eng" / "English" -> "en"). */
  static String normAudioCode(String v) {
    if (v == null) return "";
    String s = v.trim().toLowerCase(Locale.US);
    if (s.isEmpty()) return "";
    int cut = s.length();
    for (int i = 0; i < s.length(); i++) {
      char c = s.charAt(i);
      if (c == '-' || c == '_' || c == ' ' || c == '(') {
        cut = i;
        break;
      }
    }
    s = s.substring(0, cut);
    if (s.isEmpty()) return "";
    if (s.equals("english")) return "en";
    if (s.equals("spanish") || s.equals("espanol") || s.equals("español") || s.equals("latino") || s.equals("castellano")) return "es";
    if (s.length() == 2) return s;
    String mapped = ISO3.get(s);
    if (mapped != null) return mapped;
    return s.substring(0, Math.min(3, s.length()));
  }

  private static int chooseIndex(List<Es> audios, String pref) {
    String raw = pref == null ? "" : pref.trim();
    // "#3" picks the 3rd audio track by position (0-based): used for tracks with no language tag.
    if (raw.startsWith("#")) {
      try {
        int i = Integer.parseInt(raw.substring(1));
        return i >= 0 && i < audios.size() ? i : 0;
      } catch (NumberFormatException ignored) {
        return 0;
      }
    }
    // A language code or name ("hi", "Hindi") picks the matching track; English is the default.
    String code = normAudioCode(raw);
    if (!code.isEmpty()) {
      int picked = indexOfCode(audios, code);
      if (picked >= 0) return picked;
    }
    int idx = indexOfCode(audios, "en");
    return idx >= 0 ? idx : 0;
  }

  private static int indexOfCode(List<Es> audios, String code) {
    for (int i = 0; i < audios.size(); i++) if (audios.get(i).code.equals(code)) return i;
    return -1;
  }

  private static int crc32Mpeg(byte[] bytes, int off, int len) {
    int crc = 0xffffffff;
    for (int i = off; i < off + len; i++) {
      crc ^= (bytes[i] & 0xff) << 24;
      for (int k = 0; k < 8; k++) {
        if ((crc & 0x80000000) != 0) crc = (crc << 1) ^ 0x04c11db7;
        else crc <<= 1;
      }
    }
    return crc;
  }

  private static byte[] slice(byte[] b, int from, int to) {
    int n = Math.max(0, Math.min(b.length, to) - from);
    byte[] out = new byte[n];
    System.arraycopy(b, from, out, 0, n);
    return out;
  }

  /** True when bytes look like a sequence of 188-byte MPEG-TS packets. */
  static boolean isTs(byte[] b) {
    if (b == null || b.length < 188 || (b[0] & 0xff) != 0x47) return false;
    int n = Math.min(b.length, 188 * 8);
    for (int i = 188; i < n; i += 188) if ((b[i] & 0xff) != 0x47) return false;
    return true;
  }

  /**
   * Some CDNs send a small PNG/WebP cover before the MPEG-TS packets
   * (content-type image/png). Return the TS part, or null when the bytes
   * are not an image-wrapped TS segment.
   */
  static byte[] unwrapImageTs(byte[] b) {
    if (b == null || b.length < 188 * 4 + 16 || isTs(b)) return null;
    int b0 = b[0] & 0xff;
    int b1 = b.length > 1 ? b[1] & 0xff : 0;
    boolean isPng = b0 == 0x89 && b1 == 0x50 && (b[2] & 0xff) == 0x4e && (b[3] & 0xff) == 0x47;
    boolean isWebp = b.length > 11 && b0 == 0x52 && b1 == 0x49 && (b[2] & 0xff) == 0x46
        && (b[3] & 0xff) == 0x46 && (b[8] & 0xff) == 0x57 && (b[9] & 0xff) == 0x45
        && (b[10] & 0xff) == 0x42 && (b[11] & 0xff) == 0x50;
    boolean isGif = b0 == 0x47 && b1 == 0x49 && (b[2] & 0xff) == 0x46;
    boolean isJpeg = b0 == 0xff && b1 == 0xd8;
    if (!isPng && !isWebp && !isGif && !isJpeg) return null;
    int max = Math.min(b.length - 188 * 4, 64 * 1024);
    for (int off = 8; off <= max; off++) {
      if ((b[off] & 0xff) != 0x47) continue;
      boolean ok = true;
      for (int k = 1; k <= 4; k++) {
        if ((b[off + 188 * k] & 0xff) != 0x47) {
          ok = false;
          break;
        }
      }
      if (ok) return slice(b, off, b.length);
    }
    return null;
  }

  private static int parsePatPmtPid(byte[] b) {
    for (int off = 0; off + 188 <= b.length; off += 188) {
      if ((b[off] & 0xff) != 0x47) return -1;
      int pid = ((b[off + 1] & 0x1f) << 8) | (b[off + 2] & 0xff);
      if (pid != 0 || (b[off + 1] & 0x40) == 0) continue;
      int afc = (b[off + 3] >> 4) & 3;
      if (afc == 2) continue;
      int p = off + 4;
      if (afc == 3) {
        if (p >= off + 188) continue;
        p += 1 + (b[p] & 0xff);
      }
      if (p >= off + 188) continue;
      p += 1 + (b[p] & 0xff); // pointer_field
      if (p + 12 > off + 188 || (b[p] & 0xff) != 0x00) continue;
      int secLen = ((b[p + 1] & 0x0f) << 8) | (b[p + 2] & 0xff);
      int end = Math.min(off + 188, p + 3 + secLen - 4);
      for (int i = p + 8; i + 4 <= end; i += 4) {
        int prog = ((b[i] & 0xff) << 8) | (b[i + 1] & 0xff);
        int pmtPid = ((b[i + 2] & 0x1f) << 8) | (b[i + 3] & 0xff);
        if (prog != 0) return pmtPid;
      }
    }
    return -1;
  }

  /** Join PMT packets into one section (null when it is not complete). */
  private static byte[] collectPmt(byte[] b, int pmtPid) {
    boolean collecting = false;
    int need = 0;
    int total = 0;
    List<byte[]> chunks = new ArrayList<>();
    for (int off = 0; off + 188 <= b.length; off += 188) {
      if ((b[off] & 0xff) != 0x47) return null;
      int pid = ((b[off + 1] & 0x1f) << 8) | (b[off + 2] & 0xff);
      if (pid != pmtPid) continue;
      boolean pusi = (b[off + 1] & 0x40) != 0;
      int afc = (b[off + 3] >> 4) & 3;
      if (afc == 2) continue;
      int p = off + 4;
      if (afc == 3) {
        if (p >= off + 188) continue;
        p += 1 + (b[p] & 0xff);
      }
      if (pusi) {
        if (p >= off + 188) return null;
        p += 1 + (b[p] & 0xff); // pointer_field
        if (p + 3 > off + 188) return null;
        int secLen = ((b[p + 1] & 0x0f) << 8) | (b[p + 2] & 0xff);
        need = 3 + secLen;
        chunks.clear();
        chunks.add(slice(b, p, off + 188));
        total = chunks.get(0).length;
        collecting = true;
      } else if (collecting) {
        if (p >= off + 188) continue;
        int take = Math.max(0, Math.min(off + 188 - p, need - total));
        if (take > 0) {
          chunks.add(slice(b, p, p + take));
          total += take;
        }
      } else {
        continue;
      }
      if (total >= need) {
        byte[] out = new byte[need];
        int w = 0;
        for (byte[] c : chunks) {
          int n = Math.min(c.length, need - w);
          System.arraycopy(c, 0, out, w, n);
          w += n;
          if (w >= need) break;
        }
        return out;
      }
    }
    return null;
  }

  private static final class Es {
    int type;
    int pid;
    byte[] entry;
    String raw;
    String code;
    boolean isAudio;
  }

  private static final class Parsed {
    byte[] header;
    byte[] programInfo;
    List<Es> streams;
  }

  private static Parsed parsePmt(byte[] sec) {
    if (sec == null || sec.length < 16 || (sec[0] & 0xff) != 0x02) return null;
    int secLen = ((sec[1] & 0x0f) << 8) | (sec[2] & 0xff);
    int total = 3 + secLen;
    int loopEnd = total - 4;
    int progInfoLen = ((sec[10] & 0x0f) << 8) | (sec[11] & 0xff);
    byte[] programInfo = slice(sec, 12, 12 + progInfoLen);
    List<Es> streams = new ArrayList<>();
    int i = 12 + progInfoLen;
    while (i + 5 <= loopEnd) {
      Es es = new Es();
      es.type = sec[i] & 0xff;
      es.pid = ((sec[i + 1] & 0x1f) << 8) | (sec[i + 2] & 0xff);
      int esLen = ((sec[i + 3] & 0x0f) << 8) | (sec[i + 4] & 0xff);
      es.entry = slice(sec, i, Math.min(loopEnd, i + 5 + esLen));
      String raw = "";
      int d = i + 5;
      int dEnd = Math.min(loopEnd, d + esLen);
      while (d + 2 <= dEnd) {
        int tag = sec[d] & 0xff;
        int len = sec[d + 1] & 0xff;
        if (tag == 0x0a && len >= 3) {
          raw = ("" + (char) (sec[d + 2] & 0xff) + (char) (sec[d + 3] & 0xff) + (char) (sec[d + 4] & 0xff))
              .replace("\0", "")
              .toLowerCase(Locale.US);
          break;
        }
        d += 2 + len;
      }
      es.raw = raw;
      es.code = normAudioCode(raw);
      es.isAudio = AUDIO_TYPES.contains(es.type);
      streams.add(es);
      i += 5 + esLen;
    }
    Parsed p = new Parsed();
    p.header = slice(sec, 0, 12);
    p.programInfo = programInfo;
    p.streams = streams;
    return p;
  }

  private static byte[] buildPmt(Parsed parsed, Es chosen) {
    int size = 12 + parsed.programInfo.length + 4;
    for (Es s : parsed.streams) if (!s.isAudio || s == chosen) size += s.entry.length;
    byte[] sec = new byte[size];
    System.arraycopy(parsed.header, 0, sec, 0, 12);
    System.arraycopy(parsed.programInfo, 0, sec, 12, parsed.programInfo.length);
    int w = 12 + parsed.programInfo.length;
    for (Es s : parsed.streams) {
      if (s.isAudio && s != chosen) continue;
      System.arraycopy(s.entry, 0, sec, w, s.entry.length);
      w += s.entry.length;
    }
    int sectionLength = size - 3;
    sec[1] = (byte) (0xb0 | ((sectionLength >> 8) & 0x0f));
    sec[2] = (byte) (sectionLength & 0xff);
    int ver = ((((sec[5] & 0xff) >> 1) & 0x1f) + 1) & 0x1f;
    sec[5] = (byte) (((sec[5] & 0xff) & 0xc1) | (ver << 1));
    int crc = crc32Mpeg(sec, 0, size - 4);
    sec[size - 4] = (byte) ((crc >>> 24) & 0xff);
    sec[size - 3] = (byte) ((crc >>> 16) & 0xff);
    sec[size - 2] = (byte) ((crc >>> 8) & 0xff);
    sec[size - 1] = (byte) (crc & 0xff);
    return sec;
  }

  private static final class Analysis {
    int pmtPid;
    Parsed parsed;
    List<Es> audios;
    int chosenIndex;
  }

  private static Analysis analyze(byte[] b, String pref) {
    if (!isTs(b)) return null;
    int pmtPid = parsePatPmtPid(b);
    if (pmtPid < 0) return null;
    byte[] sec = collectPmt(b, pmtPid);
    if (sec == null) return null;
    Parsed parsed = parsePmt(sec);
    if (parsed == null || parsed.streams == null) return null;
    List<Es> audios = new ArrayList<>();
    for (Es s : parsed.streams) if (s.isAudio) audios.add(s);
    if (audios.isEmpty()) return null;
    Analysis a = new Analysis();
    a.pmtPid = pmtPid;
    a.parsed = parsed;
    a.audios = audios;
    a.chosenIndex = chooseIndex(audios, pref);
    return a;
  }

  /**
   * Pick one audio track in an MPEG-TS buffer.
   * Returns the new bytes, or null when nothing needs to change (not TS, one audio track, or PMT too big).
   */
  static byte[] filter(byte[] b, String pref) {
    Analysis a = analyze(b, pref);
    if (a == null || a.audios.size() < 2) return null;
    Es chosen = a.audios.get(a.chosenIndex);
    byte[] newSec = buildPmt(a.parsed, chosen);
    if (newSec.length + 5 > 188) return null;
    Set<Integer> drop = new HashSet<>();
    for (Es e : a.audios) if (e != chosen) drop.add(e.pid);
    byte[] out = new byte[b.length];
    int w = 0;
    boolean pmtWritten = false;
    for (int off = 0; off + 188 <= b.length; off += 188) {
      if ((b[off] & 0xff) != 0x47) return null;
      int pid = ((b[off + 1] & 0x1f) << 8) | (b[off + 2] & 0xff);
      if (pid == a.pmtPid) {
        if ((b[off + 1] & 0x40) == 0 || pmtWritten) continue;
        pmtWritten = true;
        out[w] = 0x47;
        out[w + 1] = (byte) ((b[off + 1] & 0x1f) | 0x40);
        out[w + 2] = b[off + 2];
        out[w + 3] = (byte) (0x10 | (b[off + 3] & 0x0f));
        out[w + 4] = 0x00;
        System.arraycopy(newSec, 0, out, w + 5, newSec.length);
        for (int k = w + 5 + newSec.length; k < w + 188; k++) out[k] = (byte) 0xff;
        w += 188;
        continue;
      }
      if (drop.contains(pid)) continue;
      System.arraycopy(b, off, out, w, 188);
      w += 188;
    }
    return slice(out, 0, w);
  }

  /** Audio languages inside an MPEG-TS buffer, plus the chosen code. */
  static Info info(byte[] b, String pref) {
    Analysis a = analyze(b, pref);
    if (a == null) return null;
    List<Track> tracks = new ArrayList<>();
    for (Es e : a.audios) tracks.add(new Track(e.code, e.raw));
    return new Info(tracks, a.audios.get(a.chosenIndex).code, a.chosenIndex);
  }
}
