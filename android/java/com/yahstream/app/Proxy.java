package com.yahstream.app;

import android.util.Base64;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Remote HTTP helpers that mirror tools/dev_server.mjs:
 *  - apiFetch(): the JSON fetch API used by POST /api/http
 *  - hls():      the header-injecting HLS proxy used by GET /hls
 */
final class Proxy {
  static final String UA =
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
      "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
  private static final Pattern URI_ATTR = Pattern.compile("URI=\"([^\"]+)\"");
  private static final int API_MAX_BYTES = 16 * 1024 * 1024;
  private static final int SNIFF_BYTES = 64 * 1024;

  private Proxy() {}

  static String describe(Throwable e) {
    String m = e.getMessage();
    return (m == null || m.isEmpty()) ? e.getClass().getSimpleName() : m;
  }

  private static void addHeader(Map<String, String> headers, String key, String value) {
    if (key == null) return;
    String k = key.trim().toLowerCase(Locale.US);
    if (k.isEmpty() || value == null) return;
    // Hop-by-hop and encoding headers are managed by HttpURLConnection itself.
    if (k.equals("host") || k.equals("connection") || k.equals("content-length")
        || k.equals("transfer-encoding") || k.equals("accept-encoding")) return;
    headers.put(k, value);
  }

  private static boolean hasHeader(Map<String, String> headers, String lowerKey) {
    return headers.containsKey(lowerKey);
  }

  /** Open a connection, following redirects. Safe for GET/HEAD (no request body). */
  static HttpURLConnection openFollowing(String url, String method, Map<String, String> headers) throws IOException {
    if (!"GET".equals(method) && !"HEAD".equals(method)) {
      // Requests with a body: let HttpURLConnection handle redirects itself.
      HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
      c.setInstanceFollowRedirects(true);
      c.setConnectTimeout(15000);
      c.setReadTimeout(45000);
      c.setUseCaches(false);
      c.setRequestMethod(method);
      applyHeaders(c, headers);
      return c;
    }
    URL current = new URL(url);
    for (int hop = 0; hop < 6; hop++) {
      HttpURLConnection c = (HttpURLConnection) current.openConnection();
      c.setInstanceFollowRedirects(false);
      c.setConnectTimeout(15000);
      c.setReadTimeout(45000);
      c.setUseCaches(false);
      c.setRequestMethod(method);
      applyHeaders(c, headers);
      int st = c.getResponseCode();
      if (st == 301 || st == 302 || st == 303 || st == 307 || st == 308) {
        String loc = c.getHeaderField("Location");
        if (loc != null && !loc.isEmpty()) {
          URL next = new URL(current, loc);
          c.disconnect();
          current = next;
          continue;
        }
      }
      return c;
    }
    throw new IOException("too many redirects");
  }

  /** Open a request with a body, following redirects and resending the body on 307/308. */
  static HttpURLConnection openFollowingWithBody(String url, String method, Map<String, String> headers, byte[] body) throws IOException {
    URL current = new URL(url);
    String m = method;
    byte[] b = body;
    for (int hop = 0; hop < 6; hop++) {
      HttpURLConnection c = (HttpURLConnection) current.openConnection();
      c.setInstanceFollowRedirects(false);
      c.setConnectTimeout(15000);
      c.setReadTimeout(45000);
      c.setUseCaches(false);
      c.setRequestMethod(m);
      applyHeaders(c, headers);
      if (b != null) {
        c.setDoOutput(true);
        c.setFixedLengthStreamingMode(b.length);
        OutputStream os = c.getOutputStream();
        os.write(b);
        os.close();
      }
      int st = c.getResponseCode();
      if (st == 301 || st == 302 || st == 303 || st == 307 || st == 308) {
        String loc = c.getHeaderField("Location");
        if (loc != null && !loc.isEmpty()) {
          URL next = new URL(current, loc);
          c.disconnect();
          current = next;
          // 301/302/303 turn a body request into GET; 307/308 keep the method and body.
          if (st == 301 || st == 302 || st == 303) {
            m = "GET";
            b = null;
          }
          continue;
        }
      }
      return c;
    }
    throw new IOException("too many redirects");
  }

  private static void applyHeaders(HttpURLConnection c, Map<String, String> headers) {
    for (Map.Entry<String, String> e : headers.entrySet()) {
      try {
        c.setRequestProperty(e.getKey(), e.getValue());
      } catch (IllegalArgumentException ignored) {
      }
    }
  }

  // ---------------------------------------------------------------------------
  // POST /api/http
  // ---------------------------------------------------------------------------

  static JSONObject apiFetch(JSONObject req) {
    JSONObject out = new JSONObject();
    try {
      String url = req.optString("url", "");
      if (!url.matches("(?i)^https?://.*")) {
        out.put("error", "bad url");
        return out;
      }
      String method = req.optString("method", "GET").trim().toUpperCase(Locale.US);
      if (method.isEmpty()) method = "GET";
      Map<String, String> headers = new LinkedHashMap<>();
      JSONObject hj = req.optJSONObject("headers");
      if (hj != null) {
        Iterator<String> it = hj.keys();
        while (it.hasNext()) {
          String k = it.next();
          addHeader(headers, k, hj.optString(k, ""));
        }
      }
      if (!hasHeader(headers, "user-agent")) headers.put("user-agent", UA);

      byte[] bodyBytes = null;
      if (req.has("body") && !req.isNull("body") && !"GET".equals(method) && !"HEAD".equals(method)) {
        bodyBytes = String.valueOf(req.get("body")).getBytes(StandardCharsets.UTF_8);
      }
      if (bodyBytes == null && ("POST".equals(method) || "PUT".equals(method) || "PATCH".equals(method))) {
        bodyBytes = new byte[0];
      }

      HttpURLConnection conn = bodyBytes != null
          ? openFollowingWithBody(url, method, headers, bodyBytes)
          : openFollowing(url, method, headers);
      try {
        int status = conn.getResponseCode();
        InputStream is = status >= 400 ? conn.getErrorStream() : conn.getInputStream();
        if (is == null) is = conn.getErrorStream();
        String body = is == null ? "" : new String(readCapped(is, API_MAX_BYTES), StandardCharsets.UTF_8);
        isClosed(is);
        JSONObject h = new JSONObject();
        Map<String, List<String>> hf = conn.getHeaderFields();
        if (hf != null) {
          for (Map.Entry<String, List<String>> e : hf.entrySet()) {
            String k = e.getKey();
            if (k == null || e.getValue() == null) continue;
            h.put(k.toLowerCase(Locale.US), joinValues(e.getValue()));
          }
        }
        out.put("status", status);
        out.put("headers", h);
        out.put("body", body);
        out.put("finalUrl", conn.getURL().toString());
      } finally {
        conn.disconnect();
      }
    } catch (Exception e) {
      try {
        out.put("error", describe(e));
      } catch (Exception ignored) {
      }
    }
    return out;
  }

  private static String joinValues(List<String> values) {
    StringBuilder sb = new StringBuilder();
    for (int i = 0; i < values.size(); i++) {
      if (i > 0) sb.append(", ");
      sb.append(values.get(i));
    }
    return sb.toString();
  }

  private static void isClosed(InputStream is) {
    if (is == null) return;
    try {
      is.close();
    } catch (IOException ignored) {
    }
  }

  // ---------------------------------------------------------------------------
  // GET /hls
  // ---------------------------------------------------------------------------

  static void hls(String target, String id, Map<String, String> regHeaders, String audioPref, String range, OutputStream rawOut, String token) {
    Map<String, String> headers = new LinkedHashMap<>();
    if (regHeaders != null) {
      for (Map.Entry<String, String> e : regHeaders.entrySet()) addHeader(headers, e.getKey(), e.getValue());
    }
    if (!hasHeader(headers, "user-agent")) headers.put("user-agent", UA);
    boolean pickAudio = audioPref != null && !audioPref.isEmpty();
    // A filtered segment is rebuilt as a whole, so Range is not forwarded for it.
    if (range != null && !range.isEmpty() && !pickAudio) headers.put("range", range);

    HttpURLConnection conn = null;
    boolean started = false;
    try {
      conn = openFollowing(target, "GET", headers);
      int status = conn.getResponseCode();
      String ct = conn.getContentType() == null ? "" : conn.getContentType().toLowerCase(Locale.US);
      String finalUrl = conn.getURL().toString();
      boolean looksM3u8 = ct.contains("mpegurl") || isM3u8(target) || isM3u8(finalUrl);
      InputStream is = status >= 400 ? conn.getErrorStream() : conn.getInputStream();
      if (is == null) is = conn.getErrorStream();

      // Some hosts serve playlists as text/plain from extensionless URLs: peek at
      // the first bytes so a whole movie or segment is never buffered in memory.
      byte[] sniffed = null;
      String sniffedText = null;
      boolean sniffedEof = false;
      if (!looksM3u8 && is != null && status < 400
          && (ct.startsWith("image/") || ct.isEmpty() || ct.startsWith("text/plain") || ct.contains("octet-stream"))) {
        sniffed = readUpTo(is, SNIFF_BYTES);
        sniffedEof = sniffed.length < SNIFF_BYTES;
        String peek = new String(sniffed, 0, Math.min(sniffed.length, 16), StandardCharsets.UTF_8);
        if (peek.startsWith("\uFEFF")) peek = peek.substring(1);
        if (peek.trim().startsWith("#EXTM3U")) {
          looksM3u8 = true;
          String rest = is == null ? "" : new String(readAll(is), StandardCharsets.UTF_8);
          isClosed(is);
          is = null;
          sniffedText = new String(sniffed, StandardCharsets.UTF_8) + rest;
        } else if (sniffedEof) {
          isClosed(is);
          is = null;
        }
      }

      if (looksM3u8) {
        String text = sniffedText != null ? sniffedText : (is == null ? "" : new String(readAll(is), StandardCharsets.UTF_8));
        isClosed(is);
        if (text.startsWith("\uFEFF")) text = text.substring(1);
        if (status < 400 && text.trim().startsWith("#EXTM3U")) {
          byte[] out = rewritePlaylist(text, finalUrl, id, token).getBytes(StandardCharsets.UTF_8);
          started = true;
          writeHead(rawOut, 200, "application/vnd.apple.mpegurl", out.length, "Cache-Control: no-store\r\n");
          rawOut.write(out);
          rawOut.flush();
        } else {
          byte[] out = text.getBytes(StandardCharsets.UTF_8);
          started = true;
          writeHead(rawOut, status, ct.isEmpty() ? "text/plain; charset=utf-8" : ct, out.length, "Cache-Control: no-store\r\n");
          rawOut.write(out);
          rawOut.flush();
        }
        return;
      }

      // Multi-audio MPEG-TS: keep only the audio track for the wanted language.
      if (pickAudio && status < 400) {
        byte[] bytes;
        if (sniffed != null) {
          ByteArrayOutputStream bos = new ByteArrayOutputStream(sniffed.length + 64 * 1024);
          bos.write(sniffed);
          if (is != null) {
            bos.write(readAll(is));
            isClosed(is);
            is = null;
          }
          bytes = bos.toByteArray();
        } else {
          bytes = is == null ? new byte[0] : readAll(is);
          isClosed(is);
          is = null;
        }
        byte[] innerTs = TsAudio.unwrapImageTs(bytes);
        if (innerTs != null) bytes = innerTs;
        byte[] picked = null;
        try {
          picked = TsAudio.filter(bytes, audioPref);
        } catch (RuntimeException ignored) {
          // Not a clean MPEG-TS stream: pass the bytes through unchanged.
        }
        byte[] body = picked != null ? picked : bytes;
        String outCt;
        if (picked != null || innerTs != null) outCt = "video/mp2t";
        else outCt = conn.getContentType() == null ? "application/octet-stream" : conn.getContentType();
        started = true;
        writeHead(rawOut, status, outCt, body.length, "Cache-Control: no-store\r\n");
        rawOut.write(body);
        rawOut.flush();
        return;
      }

      // Media segment: stream it straight through (Range / 206 pass-through).
      StringBuilder extra = new StringBuilder();
      String ar = conn.getHeaderField("Accept-Ranges");
      String cr = conn.getHeaderField("Content-Range");
      if (ar != null) extra.append("Accept-Ranges: ").append(ar).append("\r\n");
      if (cr != null) extra.append("Content-Range: ").append(cr).append("\r\n");
      extra.append("Cache-Control: no-store\r\n");
      long contentLength = -1;
      String cl = conn.getHeaderField("Content-Length");
      if (cl != null) {
        try {
          contentLength = Long.parseLong(cl.trim());
        } catch (NumberFormatException ignored) {
        }
      }
      String outCt = conn.getContentType() == null ? "application/octet-stream" : conn.getContentType();
      started = true;
      int unwrapOff = -1;
      if (sniffed != null && sniffed.length > 0) {
        byte[] inner = TsAudio.unwrapImageTs(sniffed);
        if (inner != null) unwrapOff = sniffed.length - inner.length;
      }
      if (unwrapOff > 0) {
        // Image-wrapped TS: drop the image cover and send plain TS.
        long outLen = sniffedEof ? sniffed.length - unwrapOff : -1;
        writeHead(rawOut, 200, "video/mp2t", outLen, "Cache-Control: no-store\r\n");
        rawOut.write(sniffed, unwrapOff, sniffed.length - unwrapOff);
      } else {
        long outLen = contentLength;
        if (sniffed != null && sniffedEof && outLen < 0) outLen = sniffed.length;
        writeHead(rawOut, status, outCt, outLen, extra.toString());
        if (sniffed != null && sniffed.length > 0) rawOut.write(sniffed);
      }
      if (is != null) {
        byte[] buf = new byte[64 * 1024];
        int n;
        while ((n = is.read(buf)) > 0) rawOut.write(buf, 0, n);
        isClosed(is);
        is = null;
      }
      rawOut.flush();
    } catch (Exception e) {
      if (!started) {
        try {
          byte[] msg = ("proxy error: " + describe(e)).getBytes(StandardCharsets.UTF_8);
          writeHead(rawOut, 502, "text/plain; charset=utf-8", msg.length, "Cache-Control: no-store\r\n");
          rawOut.write(msg);
          rawOut.flush();
        } catch (IOException ignored) {
        }
      }
    } finally {
      if (conn != null) conn.disconnect();
    }
  }

  // ---------------------------------------------------------------------------
  // Audio tracks (POST /api/hls-audio)
  // ---------------------------------------------------------------------------

  private static final Pattern ATTR_LANG = Pattern.compile("LANGUAGE=\"([^\"]*)\"", Pattern.CASE_INSENSITIVE);
  private static final Pattern ATTR_NAME = Pattern.compile("NAME=\"([^\"]*)\"", Pattern.CASE_INSENSITIVE);

  /** Audio tracks of an HLS stream (MPEG-TS audio languages or EXT-X-MEDIA names). */
  static JSONObject streamAudioInfo(String url, Map<String, String> baseHeaders, String pref) {
    JSONObject out = new JSONObject();
    try {
      Map<String, String> headers = new LinkedHashMap<>();
      if (baseHeaders != null) {
        for (Map.Entry<String, String> e : baseHeaders.entrySet()) addHeader(headers, e.getKey(), e.getValue());
      }
      if (!hasHeader(headers, "user-agent")) headers.put("user-agent", UA);
      String current = url;
      for (int hop = 0; hop < 4; hop++) {
        HttpURLConnection conn = openFollowing(current, "GET", headers);
        try {
          int status = conn.getResponseCode();
          String finalUrl = conn.getURL().toString();
          InputStream is = status >= 400 ? conn.getErrorStream() : conn.getInputStream();
          byte[] data = is == null ? new byte[0] : readUpTo(is, 2 * 1024 * 1024);
          isClosed(is);
          if (status < 200 || status >= 300) break;
          String text = new String(data, StandardCharsets.UTF_8);
          if (text.startsWith("\uFEFF")) text = text.substring(1);
          if (!text.trim().startsWith("#EXTM3U")) {
            // The URL was a media segment (not a playlist).
            byte[] inner = TsAudio.unwrapImageTs(data);
            if (inner != null) data = inner;
            if (hop == 0 && TsAudio.isTs(data)) return tsInfoJson(data, pref);
            break;
          }
          String[] lines = text.split("\\r?\\n");
          JSONArray renditions = new JSONArray();
          for (String raw : lines) {
            String line = raw.trim();
            if (!line.startsWith("#EXT-X-MEDIA:") || !line.toUpperCase(Locale.US).contains("TYPE=AUDIO")) continue;
            Matcher ml = ATTR_LANG.matcher(line);
            Matcher mn = ATTR_NAME.matcher(line);
            String lang = ml.find() ? ml.group(1) : "";
            String name = mn.find() ? mn.group(1) : "";
            JSONObject t = new JSONObject();
            t.put("raw", lang.toLowerCase(Locale.US));
            t.put("name", name);
            renditions.put(t);
          }
          if (renditions.length() > 0) {
            out.put("kind", "renditions");
            out.put("tracks", renditions);
            return out;
          }
          boolean master = text.toUpperCase(Locale.US).contains("#EXT-X-STREAM-INF");
          String next = null;
          for (String raw : lines) {
            String line = raw.trim();
            if (line.isEmpty() || line.startsWith("#")) continue;
            next = line;
            break;
          }
          if (next == null) break;
          String nextUrl = new URL(new URL(finalUrl), next).toString();
          if (master) {
            current = nextUrl;
            continue;
          }
          HttpURLConnection segConn = openFollowing(nextUrl, "GET", headers);
          try {
            int sst = segConn.getResponseCode();
            if (sst >= 200 && sst < 300) {
              InputStream sis = segConn.getInputStream();
              // The PAT/PMT repeat many times per second: the start of the first segment is enough.
              byte[] seg = sis == null ? new byte[0] : readUpTo(sis, 256 * 1024);
              isClosed(sis);
              byte[] segInner = TsAudio.unwrapImageTs(seg);
              if (segInner != null) seg = segInner;
              if (TsAudio.isTs(seg)) return tsInfoJson(seg, pref);
            }
          } finally {
            segConn.disconnect();
          }
          break;
        } finally {
          conn.disconnect();
        }
      }
    } catch (Exception ignored) {
    }
    try {
      out.put("kind", "none");
      out.put("tracks", new JSONArray());
    } catch (Exception ignored) {
    }
    return out;
  }

  private static JSONObject tsInfoJson(byte[] seg, String pref) throws Exception {
    JSONObject out = new JSONObject();
    TsAudio.Info info = TsAudio.info(seg, pref);
    if (info == null) {
      out.put("kind", "none");
      out.put("tracks", new JSONArray());
      return out;
    }
    JSONArray tracks = new JSONArray();
    for (TsAudio.Track t : info.tracks) {
      JSONObject o = new JSONObject();
      o.put("code", t.code == null ? "" : t.code);
      o.put("raw", t.raw == null ? "" : t.raw);
      tracks.put(o);
    }
    out.put("kind", "ts");
    out.put("tracks", tracks);
    out.put("selected", info.selected == null ? "" : info.selected);
    out.put("selectedIndex", info.selectedIndex);
    return out;
  }

  private static boolean isM3u8(String url) {
    if (url == null) return false;
    String u = url.toLowerCase(Locale.US);
    int q = u.indexOf('?');
    if (q >= 0) u = u.substring(0, q);
    return u.endsWith(".m3u8");
  }

  /** Write an HTTP/1.1 response head. contentLength < 0 means "until connection close". */
  static void writeHead(OutputStream out, int status, String contentType, long contentLength, String extra) throws IOException {
    StringBuilder sb = new StringBuilder(256);
    sb.append("HTTP/1.1 ").append(status).append(' ').append(reason(status)).append("\r\n");
    sb.append("Content-Type: ").append(contentType).append("\r\n");
    if (contentLength >= 0) sb.append("Content-Length: ").append(contentLength).append("\r\n");
    if (extra != null) sb.append(extra);
    sb.append("Connection: close\r\n\r\n");
    out.write(sb.toString().getBytes(StandardCharsets.UTF_8));
  }

  static String reason(int status) {
    switch (status) {
      case 200: return "OK";
      case 201: return "Created";
      case 202: return "Accepted";
      case 204: return "No Content";
      case 206: return "Partial Content";
      case 301: return "Moved Permanently";
      case 302: return "Found";
      case 304: return "Not Modified";
      case 400: return "Bad Request";
      case 401: return "Unauthorized";
      case 403: return "Forbidden";
      case 404: return "Not Found";
      case 405: return "Method Not Allowed";
      case 408: return "Request Timeout";
      case 409: return "Conflict";
      case 413: return "Payload Too Large";
      case 416: return "Range Not Satisfiable";
      case 422: return "Unprocessable Entity";
      case 429: return "Too Many Requests";
      case 500: return "Internal Server Error";
      case 502: return "Bad Gateway";
      case 503: return "Service Unavailable";
      case 504: return "Gateway Timeout";
      default: return status >= 200 && status < 300 ? "OK" : "Error";
    }
  }

  // ---------------------------------------------------------------------------
  // POST /api/elevenlabs/transcribe  (subtitle auto-sync)
  // Sends the recorded audio chunk to ElevenLabs speech-to-text (scribe_v1)
  // with word timestamps. The API key comes from the request (set in Settings).
  // ---------------------------------------------------------------------------

  static JSONObject elevenLabsTranscribe(JSONObject req) {
    JSONObject out = new JSONObject();
    try {
      String key = req.optString("key", "").trim();
      String audio = req.optString("audio", "");
      if (audio.isEmpty()) {
        out.put("ok", false);
        out.put("error", "no_audio");
        return out;
      }
      if (key.isEmpty()) {
        out.put("ok", false);
        out.put("error", "no_key");
        return out;
      }
      byte[] audioBytes;
      try {
        audioBytes = Base64.decode(audio, Base64.DEFAULT);
      } catch (Exception e) {
        out.put("ok", false);
        out.put("error", "bad_audio");
        return out;
      }
      String mime = req.optString("mime", "audio/webm");
      if (mime.isEmpty()) mime = "audio/webm";
      String language = req.optString("language", "en").trim();
      String boundary = "----YahStreamBoundary" + System.currentTimeMillis();
      ByteArrayOutputStream bos = new ByteArrayOutputStream(64 * 1024 + audioBytes.length);
      writePart(bos, boundary, "model_id", null, null, "scribe_v1".getBytes(StandardCharsets.UTF_8));
      writePart(bos, boundary, "timestamps_granularity", null, null, "word".getBytes(StandardCharsets.UTF_8));
      if (!language.isEmpty()) writePart(bos, boundary, "language_code", null, null, language.getBytes(StandardCharsets.UTF_8));
      writePart(bos, boundary, "file", "audio.webm", mime, audioBytes);
      bos.write(("--" + boundary + "--\r\n").getBytes(StandardCharsets.UTF_8));
      byte[] bodyBytes = bos.toByteArray();

      Map<String, String> headers = new LinkedHashMap<>();
      headers.put("user-agent", UA);
      headers.put("accept", "application/json");
      headers.put("xi-api-key", key);
      headers.put("content-type", "multipart/form-data; boundary=" + boundary);
      HttpURLConnection conn = openFollowingWithBody("https://api.elevenlabs.io/v1/speech-to-text", "POST", headers, bodyBytes);
      try {
        int status = conn.getResponseCode();
        InputStream is = status >= 400 ? conn.getErrorStream() : conn.getInputStream();
        String text = is == null ? "" : new String(readAll(is), StandardCharsets.UTF_8);
        isClosed(is);
        if (status < 200 || status >= 300) {
          out.put("ok", false);
          out.put("error", status == 401 || status == 403 ? "bad_key" : "elevenlabs_" + status);
          out.put("detail", text.length() > 300 ? text.substring(0, 300) : text);
          return out;
        }
        JSONObject data = new JSONObject(text);
        JSONArray words = new JSONArray();
        JSONArray raw = data.optJSONArray("words");
        if (raw != null) {
          for (int i = 0; i < raw.length(); i++) {
            JSONObject w = raw.optJSONObject(i);
            if (w == null) continue;
            String type = w.optString("type", "word");
            if (!type.isEmpty() && !"word".equals(type)) continue;
            String t = w.optString("text", w.optString("word", ""));
            if (t.isEmpty() || w.isNull("start")) continue;
            JSONObject o = new JSONObject();
            o.put("text", t);
            o.put("start", w.optDouble("start", 0));
            o.put("end", w.optDouble("end", w.optDouble("start", 0)));
            words.put(o);
          }
        }
        out.put("ok", words.length() > 0);
        out.put("words", words);
        out.put("text", data.optString("text", ""));
        out.put("language", data.optString("language_code", language));
        if (words.length() == 0) out.put("error", "no_words");
      } finally {
        conn.disconnect();
      }
    } catch (Exception e) {
      try {
        out.put("ok", false);
        out.put("error", "elevenlabs_unreachable");
        out.put("detail", describe(e));
      } catch (Exception ignored) {
      }
    }
    return out;
  }

  private static void writePart(ByteArrayOutputStream bos, String boundary, String name, String filename, String contentType, byte[] data) throws IOException {
    StringBuilder head = new StringBuilder();
    head.append("--").append(boundary).append("\r\n");
    head.append("Content-Disposition: form-data; name=\"").append(name).append("\"");
    if (filename != null) head.append("; filename=\"").append(filename).append("\"");
    head.append("\r\n");
    if (contentType != null && !contentType.isEmpty()) head.append("Content-Type: ").append(contentType).append("\r\n");
    head.append("\r\n");
    bos.write(head.toString().getBytes(StandardCharsets.UTF_8));
    bos.write(data);
    bos.write("\r\n".getBytes(StandardCharsets.UTF_8));
  }

  // ---------------------------------------------------------------------------
  // Playlist rewriting
  // ---------------------------------------------------------------------------

  static String rewritePlaylist(String text, String baseUrl, String id, String token) {
    StringBuilder sb = new StringBuilder(text.length() + 1024);
    String[] lines = text.split("\r?\n");
    for (String raw : lines) {
      if (raw.trim().isEmpty()) continue;
      if (raw.startsWith("#")) {
        Matcher m = URI_ATTR.matcher(raw);
        StringBuffer sbuf = new StringBuffer();
        while (m.find()) {
          String rep;
          try {
            rep = "URI=\"" + proxied(id, new URL(new URL(baseUrl), m.group(1)).toString(), token) + "\"";
          } catch (Exception e) {
            rep = m.group(0);
          }
          m.appendReplacement(sbuf, Matcher.quoteReplacement(rep));
        }
        m.appendTail(sbuf);
        sb.append(sbuf).append('\n');
      } else {
        try {
          sb.append(proxied(id, new URL(new URL(baseUrl), raw.trim()).toString(), token)).append('\n');
        } catch (Exception e) {
          sb.append(raw).append('\n');
        }
      }
    }
    return sb.toString();
  }

  private static String encParam(String v) {
    try {
      return URLEncoder.encode(v == null ? "" : v, "UTF-8");
    } catch (Exception e) {
      return v == null ? "" : v;
    }
  }

  private static String proxied(String id, String url, String token) {
    String out = "/hls?id=" + encParam(id) + "&u=" + Base64.encodeToString(url.getBytes(StandardCharsets.UTF_8),
        Base64.URL_SAFE | Base64.NO_PADDING | Base64.NO_WRAP);
    if (token != null && !token.isEmpty()) out += "&t=" + encParam(token);
    return out;
  }

  // ---------------------------------------------------------------------------
  // Stream helpers
  // ---------------------------------------------------------------------------

  static byte[] readAll(InputStream is) throws IOException {
    ByteArrayOutputStream bos = new ByteArrayOutputStream(8192);
    byte[] buf = new byte[16 * 1024];
    int n;
    while ((n = is.read(buf)) > 0) bos.write(buf, 0, n);
    return bos.toByteArray();
  }

  /** Read a whole response up to `max` bytes; throw when it is larger (memory safety). */
  static byte[] readCapped(InputStream is, int max) throws IOException {
    ByteArrayOutputStream bos = new ByteArrayOutputStream(8192);
    byte[] buf = new byte[16 * 1024];
    int n;
    while (bos.size() <= max && (n = is.read(buf, 0, Math.min(buf.length, max + 1 - bos.size()))) > 0) bos.write(buf, 0, n);
    if (bos.size() > max) throw new IOException("response too large");
    return bos.toByteArray();
  }

  /** Read at most `max` bytes from a stream (for audio probes; the rest of the body is not downloaded). */
  static byte[] readUpTo(InputStream is, int max) throws IOException {
    ByteArrayOutputStream bos = new ByteArrayOutputStream(8192);
    byte[] buf = new byte[16 * 1024];
    int n;
    while (bos.size() < max && (n = is.read(buf, 0, Math.min(buf.length, max - bos.size()))) > 0) bos.write(buf, 0, n);
    return bos.toByteArray();
  }
}
