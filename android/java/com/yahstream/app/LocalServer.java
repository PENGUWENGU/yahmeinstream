package com.yahstream.app;

import android.content.Context;
import android.content.res.AssetManager;
import android.util.Base64;

import org.json.JSONObject;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.FileNotFoundException;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Tiny HTTP server bound to 127.0.0.1 inside the app process.
 * It serves the bundled web app from assets/www and provides the same API as
 * tools/dev_server.mjs:
 *   POST /api/http          {url, method, headers, body} -> {status, headers, body, finalUrl} | {error}
 *   POST /api/hls-register  {headers, audio}           -> {id}
 *   POST /api/hls-audio     {url, headers, audio}      -> audio tracks in a stream
 *   POST /api/elevenlabs/transcribe  {audio, mime, key} -> ElevenLabs speech-to-text (word timestamps) for subtitle sync
 *   GET  /hls?id=&u=        header-injecting media proxy (m3u8 rewritten, MPEG-TS audio picked, Range passed through)
 */
final class LocalServer {
  private static final int MAX_HEADER_BYTES = 64 * 1024;
  private static final int MAX_BODY_BYTES = 8 * 1024 * 1024;

  private static final class Reg {
    final Map<String, String> headers;
    final String audio;

    Reg(Map<String, String> headers, String audio) {
      this.headers = headers;
      this.audio = audio == null ? "" : audio;
    }
  }

  private final AssetManager assets;
  private final ExecutorService pool = Executors.newCachedThreadPool();
  // LRU map capped so long sessions cannot grow the header registry without limit.
  private static final int MAX_HEADER_SETS = 2048;
  private final Map<String, Reg> headerSets = Collections.synchronizedMap(
      new LinkedHashMap<String, Reg>(64, 0.75f, true) {
        @Override
        protected boolean removeEldestEntry(Map.Entry<String, Reg> eldest) {
          return size() > MAX_HEADER_SETS;
        }
      });
  private final AtomicInteger seq = new AtomicInteger();
  // Random per-process token: only the app WebView can read it through the JS bridge.
  private final String secret = makeSecret();
  private ServerSocket server;
  private volatile boolean running;
  private volatile int boundPort;

  LocalServer(Context ctx) {
    this.assets = ctx.getAssets();
  }

  /** Protect the local API and media proxy from other apps and web pages. */
  private static String makeSecret() {
    byte[] b = new byte[16];
    new java.security.SecureRandom().nextBytes(b);
    StringBuilder sb = new StringBuilder(32);
    for (byte x : b) sb.append(String.format(Locale.US, "%02x", x & 0xff));
    return sb.toString();
  }

  String token() {
    return secret;
  }

  // A stable loopback port keeps the WebView origin (http://127.0.0.1:<port>)
  // the same on every start, so localStorage (sign-in, My List, progress,
  // settings) survives an app restart. Nearby ports are tried when the first
  // one is busy, and a random port is the last resort. The WebView only ever
  // loads the port this server bound itself. Ports below the ephemeral range
  // do not collide with outgoing connections.
  private static final int PREFERRED_PORT = 24123;
  private static final int PORT_TRIES = 8;

  int start() throws IOException {
    InetAddress loopback = InetAddress.getByName("127.0.0.1");
    server = null;
    for (int i = 0; i < PORT_TRIES && server == null; i++) {
      ServerSocket candidate = new ServerSocket();
      candidate.setReuseAddress(true);
      try {
        candidate.bind(new InetSocketAddress(loopback, PREFERRED_PORT + i), 64);
        server = candidate;
      } catch (IOException e) {
        try {
          candidate.close();
        } catch (IOException ignored) {
        }
      }
    }
    if (server == null) {
      server = new ServerSocket();
      server.setReuseAddress(true);
      server.bind(new InetSocketAddress(loopback, 0), 64);
    }
    boundPort = server.getLocalPort();
    running = true;
    Thread t = new Thread(() -> {
      while (running) {
        try {
          final Socket s = server.accept();
          pool.execute(() -> handle(s));
        } catch (IOException e) {
          if (!running) break;
        } catch (Exception e) {
          if (!running) break;
        }
      }
    }, "zstream-http-accept");
    t.setDaemon(true);
    t.start();
    return server.getLocalPort();
  }

  void stop() {
    running = false;
    try {
      if (server != null) server.close();
    } catch (IOException ignored) {
    }
    pool.shutdownNow();
  }

  // ---------------------------------------------------------------------------
  // Connection handling
  // ---------------------------------------------------------------------------

  private void handle(Socket sock) {
    try {
      sock.setSoTimeout(30000);
      sock.setTcpNoDelay(true);
      BufferedInputStream in = new BufferedInputStream(sock.getInputStream(), 16384);
      OutputStream out = sock.getOutputStream();

      String reqLine = readLine(in);
      if (reqLine == null || reqLine.isEmpty()) return;
      String[] parts = reqLine.split(" ");
      if (parts.length < 2) return;
      String method = parts[0].toUpperCase(Locale.US);
      String target = parts[1];

      Map<String, String> reqHeaders = new LinkedHashMap<>();
      String line;
      int headerBytes = 0;
      while ((line = readLine(in)) != null && !line.isEmpty()) {
        headerBytes += line.length();
        if (headerBytes > MAX_HEADER_BYTES) return;
        int idx = line.indexOf(':');
        if (idx > 0) {
          reqHeaders.put(line.substring(0, idx).trim().toLowerCase(Locale.US), line.substring(idx + 1).trim());
        }
      }

      byte[] body = new byte[0];
      String cl = reqHeaders.get("content-length");
      if (cl != null) {
        int len;
        try {
          len = Integer.parseInt(cl.trim());
        } catch (NumberFormatException e) {
          len = 0;
        }
        if (len > 0) {
          if (len > MAX_BODY_BYTES) {
            send(out, 413, "text/plain; charset=utf-8", "too large".getBytes(StandardCharsets.UTF_8), null, false);
            return;
          }
          body = readN(in, len);
        }
      }

      // Only this app's own page may use the local API and media proxy.
      // Browsers send Origin on cross-origin calls and on POST requests, so a
      // foreign website cannot use the loopback proxy from another tab.
      String origin = reqHeaders.get("origin");
      if (origin != null && !origin.isEmpty()) {
        boolean localOrigin = origin.equals("http://127.0.0.1:" + boundPort) || origin.equals("http://localhost:" + boundPort);
        if (!localOrigin) {
          send(out, 403, "text/plain; charset=utf-8", "forbidden origin".getBytes(StandardCharsets.UTF_8), null, false);
          return;
        }
      }

      String path = target;
      String query = "";
      int q = target.indexOf('?');
      if (q >= 0) {
        path = target.substring(0, q);
        query = target.substring(q + 1);
      }
      if (path.startsWith("http://") || path.startsWith("https://")) {
        int slash = path.indexOf('/', path.indexOf("//") + 2);
        path = slash >= 0 ? path.substring(slash) : "/";
      }

      boolean apiPost = "POST".equals(method) && ("/api/http".equals(path) || "/api/hls-register".equals(path)
          || "/api/hls-audio".equals(path) || "/api/elevenlabs/transcribe".equals(path));
      if (apiPost) {
        String tok = reqHeaders.get("x-yahstream-token");
        if (tok == null || !secret.equals(tok)) {
          send(out, 403, "text/plain; charset=utf-8", "forbidden".getBytes(StandardCharsets.UTF_8), null, false);
          return;
        }
      }
      if ("OPTIONS".equals(method)) {
        send(out, 204, "text/plain; charset=utf-8", new byte[0], "Access-Control-Allow-Methods: GET, POST, OPTIONS\r\n", false);
        return;
      }
      if ("POST".equals(method) && "/api/http".equals(path)) {
        handleApiHttp(out, body);
        return;
      }
      if ("POST".equals(method) && "/api/hls-register".equals(path)) {
        handleRegister(out, body);
        return;
      }
      if ("POST".equals(method) && "/api/hls-audio".equals(path)) {
        handleHlsAudio(out, body);
        return;
      }
      if ("POST".equals(method) && "/api/elevenlabs/transcribe".equals(path)) {
        handleElevenLabs(out, body);
        return;
      }
      if ("/hls".equals(path)) {
        handleHls(out, query, reqHeaders);
        return;
      }
      if ("/favicon.ico".equals(path)) {
        send(out, 204, "text/plain; charset=utf-8", new byte[0], null, false);
        return;
      }
      if ("GET".equals(method) || "HEAD".equals(method)) {
        handleStatic(out, path, "HEAD".equals(method));
        return;
      }
      send(out, 405, "text/plain; charset=utf-8", "method not allowed".getBytes(StandardCharsets.UTF_8), null, false);
    } catch (Exception e) {
      // Dropped connection or malformed request: just close the socket.
    } finally {
      try {
        sock.close();
      } catch (IOException ignored) {
      }
    }
  }

  private void handleApiHttp(OutputStream out, byte[] body) throws IOException {
    String json;
    try {
      JSONObject req = new JSONObject(new String(body, StandardCharsets.UTF_8));
      json = Proxy.apiFetch(req).toString();
    } catch (Exception e) {
      json = "{\"error\":\"bad request\"}";
    }
    send(out, 200, "application/json; charset=utf-8", json.getBytes(StandardCharsets.UTF_8), null, false);
  }

  private void handleRegister(OutputStream out, byte[] body) throws IOException {
    Map<String, String> map = new LinkedHashMap<>();
    String audio = "";
    try {
      JSONObject req = new JSONObject(new String(body, StandardCharsets.UTF_8));
      JSONObject h = req.optJSONObject("headers");
      if (h != null) {
        Iterator<String> it = h.keys();
        while (it.hasNext()) {
          String k = it.next();
          map.put(k, h.optString(k, ""));
        }
      }
      audio = req.optString("audio", "");
    } catch (Exception ignored) {
    }
    String id = "h" + makeSecret();
    headerSets.put(id, new Reg(map, audio));
    send(out, 200, "application/json; charset=utf-8", ("{\"id\":\"" + id + "\"}").getBytes(StandardCharsets.UTF_8), null, false);
  }

  private void handleHlsAudio(OutputStream out, byte[] body) throws IOException {
    String json;
    try {
      JSONObject req = new JSONObject(new String(body, StandardCharsets.UTF_8));
      String url = req.optString("url", "");
      if (!url.matches("(?i)^https?://.*")) {
        json = "{\"kind\":\"none\",\"tracks\":[]}";
      } else {
        Map<String, String> headers = new LinkedHashMap<>();
        JSONObject h = req.optJSONObject("headers");
        if (h != null) {
          Iterator<String> it = h.keys();
          while (it.hasNext()) {
            String k = it.next();
            headers.put(k, h.optString(k, ""));
          }
        }
        json = Proxy.streamAudioInfo(url, headers, req.optString("audio", "")).toString();
      }
    } catch (Exception e) {
      json = "{\"kind\":\"none\",\"tracks\":[]}";
    }
    send(out, 200, "application/json; charset=utf-8", json.getBytes(StandardCharsets.UTF_8), null, false);
  }

  private void handleElevenLabs(OutputStream out, byte[] body) throws IOException {
    String json;
    try {
      JSONObject req = new JSONObject(new String(body, StandardCharsets.UTF_8));
      json = Proxy.elevenLabsTranscribe(req).toString();
    } catch (Exception e) {
      json = "{\"ok\":false,\"error\":\"bad_request\"}";
    }
    send(out, 200, "application/json; charset=utf-8", json.getBytes(StandardCharsets.UTF_8), null, false);
  }

  private void handleHls(OutputStream out, String query, Map<String, String> reqHeaders) throws IOException {
    Map<String, String> params = parseQuery(query);
    String tok = params.get("t");
    if (tok == null || !secret.equals(tok)) {
      send(out, 403, "text/plain; charset=utf-8", "forbidden".getBytes(StandardCharsets.UTF_8), null, false);
      return;
    }
    String id = params.containsKey("id") ? params.get("id") : "";
    String target = "";
    try {
      String u = params.get("u");
      if (u != null && !u.isEmpty()) {
        target = new String(Base64.decode(u, Base64.URL_SAFE | Base64.NO_PADDING | Base64.NO_WRAP), StandardCharsets.UTF_8);
      }
    } catch (Exception ignored) {
    }
    if (!target.matches("(?i)^https?://.*")) {
      send(out, 400, "text/plain; charset=utf-8", "bad url".getBytes(StandardCharsets.UTF_8), null, false);
      return;
    }
    Reg reg = headerSets.get(id);
    Proxy.hls(target, id, reg == null ? null : reg.headers, reg == null ? "" : reg.audio, reqHeaders.get("range"), out, secret);
  }

  // ---------------------------------------------------------------------------
  // Static files from assets/www
  // ---------------------------------------------------------------------------

  private void handleStatic(OutputStream out, String path, boolean headOnly) throws IOException {
    String rel;
    try {
      rel = URLDecoder.decode(path, "UTF-8");
    } catch (Exception e) {
      rel = path;
    }
    if (rel.endsWith("/")) rel = rel + "index.html";
    if (rel.contains("..")) {
      send(out, 403, "text/plain; charset=utf-8", "forbidden".getBytes(StandardCharsets.UTF_8), null, false);
      return;
    }
    if (!rel.startsWith("/")) rel = "/" + rel;
    String assetPath = "www" + rel;
    try {
      InputStream is = assets.open(assetPath, AssetManager.ACCESS_STREAMING);
      byte[] data = Proxy.readAll(is);
      is.close();
      send(out, 200, mimeFor(rel), data, "Cache-Control: no-store\r\n", headOnly);
    } catch (FileNotFoundException e) {
      send(out, 404, "text/plain; charset=utf-8", "not found".getBytes(StandardCharsets.UTF_8), null, false);
    } catch (IOException e) {
      send(out, 500, "text/plain; charset=utf-8", "read error".getBytes(StandardCharsets.UTF_8), null, false);
    }
  }

  private static String mimeFor(String path) {
    String p = path.toLowerCase(Locale.US);
    if (p.endsWith(".html") || p.endsWith(".htm")) return "text/html; charset=utf-8";
    if (p.endsWith(".js") || p.endsWith(".mjs")) return "text/javascript; charset=utf-8";
    if (p.endsWith(".css")) return "text/css; charset=utf-8";
    if (p.endsWith(".json")) return "application/json; charset=utf-8";
    if (p.endsWith(".wasm")) return "application/wasm";
    if (p.endsWith(".png")) return "image/png";
    if (p.endsWith(".svg")) return "image/svg+xml";
    if (p.endsWith(".ico")) return "image/x-icon";
    if (p.endsWith(".txt")) return "text/plain; charset=utf-8";
    return "application/octet-stream";
  }

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------

  private static void send(OutputStream out, int status, String contentType, byte[] body, String extra, boolean headOnly) throws IOException {
    Proxy.writeHead(out, status, contentType, body.length, extra == null ? "Cache-Control: no-store\r\n" : extra);
    if (!headOnly && body.length > 0) out.write(body);
    out.flush();
  }

  private static Map<String, String> parseQuery(String query) {
    Map<String, String> map = new LinkedHashMap<>();
    if (query == null || query.isEmpty()) return map;
    for (String pair : query.split("&")) {
      if (pair.isEmpty()) continue;
      int eq = pair.indexOf('=');
      String k = eq >= 0 ? pair.substring(0, eq) : pair;
      String v = eq >= 0 ? pair.substring(eq + 1) : "";
      try {
        map.put(URLDecoder.decode(k, "UTF-8"), URLDecoder.decode(v, "UTF-8"));
      } catch (Exception ignored) {
      }
    }
    return map;
  }

  /** Read one HTTP header line (without CRLF). Returns null on EOF. */
  private static String readLine(InputStream in) throws IOException {
    ByteArrayOutputStream buf = new ByteArrayOutputStream(128);
    int b;
    while ((b = in.read()) != -1) {
      if (b == '\n') break;
      if (buf.size() < 16384) buf.write(b);
    }
    if (b == -1 && buf.size() == 0) return null;
    String s = new String(buf.toByteArray(), StandardCharsets.ISO_8859_1);
    if (s.endsWith("\r")) s = s.substring(0, s.length() - 1);
    return s;
  }

  private static byte[] readN(InputStream in, int len) throws IOException {
    byte[] buf = new byte[len];
    int off = 0;
    while (off < len) {
      int n = in.read(buf, off, len - off);
      if (n < 0) break;
      off += n;
    }
    if (off == len) return buf;
    byte[] out = new byte[off];
    System.arraycopy(buf, 0, out, 0, off);
    return out;
  }
}
