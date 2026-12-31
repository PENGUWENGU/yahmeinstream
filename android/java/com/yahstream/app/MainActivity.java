package com.yahstream.app;

import android.app.Activity;
import android.app.UiModeManager;
import android.content.ContentValues;
import android.content.Context;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.provider.Settings;
import android.util.Log;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.ConsoleMessage;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Locale;

/**
 * YahStream host activity: starts the loopback server, loads the bundled web app
 * into a full-screen WebView and maps the remote/Back button to the web app.
 */
public class MainActivity extends Activity {
  private static final String TAG = "YahStream";
  private WebView webView;
  private LocalServer server;
  private AppUpdater updater;
  private int port;
  private boolean backPending = false;

  @Override
  protected void onCreate(Bundle savedInstanceState) {
    super.onCreate(savedInstanceState);
    getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    applyImmersive();

    try {
      server = new LocalServer(getApplicationContext());
      port = server.start();
    } catch (Exception e) {
      Log.e(TAG, "Local server failed to start", e);
    }

    updater = new AppUpdater(this);
    AppUpdater.attach(updater);
    setupWebView();
  }

  /**
   * Build the WebView from scratch. Also called after a renderer crash: the
   * activity and the local server (same port, same origin) stay alive, so
   * localStorage keeps every profile, sign-in and setting.
   */
  private void setupWebView() {
    backPending = false;
    // WebView debugging stays available on devices that the owner is already
    // debugging over adb (emulators, test boxes), and is off for normal users.
    boolean adbOn = false;
    try {
      adbOn = Settings.Global.getInt(getContentResolver(), Settings.Global.ADB_ENABLED, 0) != 0;
    } catch (Throwable ignored) {
    }
    WebView.setWebContentsDebuggingEnabled(adbOn);
    WebView wv = new WebView(this);
    webView = wv;
    wv.setBackgroundColor(0xFF000000);
    WebSettings s = wv.getSettings();
    s.setJavaScriptEnabled(true);
    s.setDomStorageEnabled(true);
    s.setDatabaseEnabled(true);
    s.setMediaPlaybackRequiresUserGesture(false);
    s.setAllowFileAccess(false);
    s.setAllowContentAccess(false);
    s.setSupportZoom(false);
    s.setBuiltInZoomControls(false);
    s.setDisplayZoomControls(false);
    s.setLoadWithOverviewMode(true);
    s.setUseWideViewPort(true);
    s.setJavaScriptCanOpenWindowsAutomatically(false);
    s.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);

    wv.setWebChromeClient(new WebChromeClient() {
      @Override
      public boolean onConsoleMessage(ConsoleMessage m) {
        Log.d(TAG, "console: " + m.message() + " (" + m.sourceId() + ":" + m.lineNumber() + ")");
        return true;
      }
    });
    // RenderProcessGoneDetail exists from Android 8 (API 26); minSdk is 24, so
    // only the API 26+ client class references it and older devices never load it.
    wv.setWebViewClient(Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
        ? new RenderSafeClient()
        : new BaseWebViewClient());
    wv.addJavascriptInterface(new UpdaterBridge(), "YahStreamUpdater");
    wv.addJavascriptInterface(new DeviceBridge(), "YahStreamDevice");

    if (port > 0) {
      setContentView(wv);
      wv.loadUrl("http://127.0.0.1:" + port + "/index.html");
    } else {
      // The local server did not start: show a Retry screen instead of a black WebView.
      webView = null;
      try {
        wv.destroy();
      } catch (Exception ignored) {
      }
      showServerError();
    }
  }

  private void showServerError() {
    LinearLayout box = new LinearLayout(this);
    box.setOrientation(LinearLayout.VERTICAL);
    box.setGravity(Gravity.CENTER);
    box.setBackgroundColor(Color.BLACK);
    int pad = (int) (32 * getResources().getDisplayMetrics().density);
    box.setPadding(pad, pad, pad, pad);
    TextView tv = new TextView(this);
    tv.setText("The app could not start its local server. Press Retry.");
    tv.setTextColor(Color.WHITE);
    tv.setTextSize(18);
    tv.setGravity(Gravity.CENTER);
    box.addView(tv);
    Button retry = new Button(this);
    retry.setText("Retry");
    retry.setOnClickListener(v -> retryServer());
    box.addView(retry);
    setContentView(box);
  }

  private void retryServer() {
    try {
      if (server == null) server = new LocalServer(getApplicationContext());
      port = server.start();
    } catch (Exception e) {
      Log.e(TAG, "Local server failed to start", e);
      port = 0;
    }
    if (port > 0) setupWebView();
    else showServerError();
  }

  /** WebView client for every Android version. */
  private class BaseWebViewClient extends WebViewClient {
    @Override
    public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
      String u = request.getUrl() != null ? request.getUrl().toString() : "";
      // Only the local app is allowed; external links do nothing.
      return !(u.startsWith("http://127.0.0.1:" + port + "/") || u.startsWith("about:"));
    }

    @Override
    public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
      Log.w(TAG, "web error: " + error.getDescription() + " " + request.getUrl());
    }
  }

  /** Android 8+ client: rebuild the WebView when its renderer process dies. */
  private final class RenderSafeClient extends BaseWebViewClient {
    @Override
    public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
      Log.w(TAG, "WebView renderer gone (crashed=" + (detail != null && detail.didCrash()) + "); recreating WebView");
      if (view == webView) {
        webView = null;
        backPending = false;
        try {
          // Remove the dead WebView from the window before destroy().
          android.view.ViewParent parent = view.getParent();
          if (parent instanceof ViewGroup) ((ViewGroup) parent).removeView(view);
          view.destroy();
        } catch (Exception ignored) {
        }
        setupWebView();
      }
      return true;
    }
  }

  /** WebView bridge that tells the web app when it runs on a TV (Android TV, Google TV, Fire TV). */
  private final class DeviceBridge {
    @JavascriptInterface
    public boolean isTelevision() {
      UiModeManager ui = (UiModeManager) getSystemService(Context.UI_MODE_SERVICE);
      boolean uiTv = ui != null && ui.getCurrentModeType() == Configuration.UI_MODE_TYPE_TELEVISION;
      PackageManager pm = getPackageManager();
      boolean leanback = pm.hasSystemFeature(PackageManager.FEATURE_LEANBACK) || pm.hasSystemFeature(PackageManager.FEATURE_TELEVISION);
      return uiTv || leanback;
    }

    /** Random per-process token that protects the local API and media proxy. */
    @JavascriptInterface
    public String proxyToken() {
      return server != null ? server.token() : "";
    }

    /** Save a backup text file; returns JSON {ok, name, location}. */
    @JavascriptInterface
    public String saveBackup(String filename, String text) {
      String name = filename == null ? "" : filename.replaceAll("[^A-Za-z0-9._-]", "_");
      if (name.isEmpty() || name.startsWith(".")) name = "yahstream-backup.json";
      if (!name.toLowerCase(Locale.US).endsWith(".json")) name += ".json";
      if (name.length() > 80) name = name.substring(name.length() - 80);
      try {
        byte[] data = (text == null ? "" : text).getBytes(StandardCharsets.UTF_8);
        JSONObject out = new JSONObject();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
          String savedName = QDownloads.save(getApplicationContext(), name, data);
          if (savedName == null) return out.put("ok", false).toString();
          return out.put("ok", true).put("name", savedName).put("location", "Downloads").toString();
        }
        File dir = getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
        if (dir == null) dir = new File(getFilesDir(), "backups");
        if (!dir.exists() && !dir.mkdirs()) return out.put("ok", false).toString();
        File f = new File(dir, name);
        FileOutputStream fos = new FileOutputStream(f);
        try {
          fos.write(data);
        } finally {
          fos.close();
        }
        return out.put("ok", true).put("name", f.getName()).put("location", dir.getAbsolutePath()).toString();
      } catch (Throwable e) {
        Log.w(TAG, "saveBackup failed", e);
        try {
          return new JSONObject().put("ok", false).toString();
        } catch (Exception ignored) {
          return "{\"ok\":false}";
        }
      }
    }
  }

  /** Android 10+ Downloads insert; kept in its own class so older Android never loads it. */
  private static final class QDownloads {
    private static boolean taken(Context ctx, String name) {
      try (android.database.Cursor c = ctx.getContentResolver().query(
          MediaStore.Downloads.EXTERNAL_CONTENT_URI,
          new String[]{MediaStore.Downloads._ID},
          MediaStore.Downloads.DISPLAY_NAME + "=?",
          new String[]{name},
          null)) {
        return c != null && c.moveToFirst();
      } catch (Exception e) {
        return false;
      }
    }

    /** Same name in Downloads gets a " (1)", " (2)", ... suffix before the insert. */
    private static String uniqueName(Context ctx, String name) {
      String ext = ".json";
      String base = name.toLowerCase(Locale.US).endsWith(ext) ? name.substring(0, name.length() - ext.length()) : name;
      String cand = name;
      for (int i = 1; i < 100 && taken(ctx, cand); i++) cand = base + " (" + i + ")" + ext;
      return cand;
    }

    static String save(Context ctx, String name, byte[] data) throws Exception {
      String cand = name;
      for (int attempt = 0; attempt < 3; attempt++) {
        cand = uniqueName(ctx, cand);
        Uri uri = null;
        try {
          ContentValues cv = new ContentValues();
          cv.put(MediaStore.Downloads.DISPLAY_NAME, cand);
          cv.put(MediaStore.Downloads.MIME_TYPE, "application/json");
          cv.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
          cv.put(MediaStore.Downloads.IS_PENDING, 1);
          uri = ctx.getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, cv);
          if (uri == null) return null;
          OutputStream os = ctx.getContentResolver().openOutputStream(uri, "w");
          if (os == null) {
            ctx.getContentResolver().delete(uri, null, null);
            return null;
          }
          try {
            os.write(data);
            os.flush();
          } finally {
            os.close();
          }
          ContentValues done = new ContentValues();
          done.put(MediaStore.Downloads.IS_PENDING, 0);
          ctx.getContentResolver().update(uri, done, null, null);
          String saved = cand;
          try (android.database.Cursor c = ctx.getContentResolver().query(uri, new String[]{MediaStore.Downloads.DISPLAY_NAME}, null, null, null)) {
            if (c != null && c.moveToFirst()) {
              String n = c.getString(0);
              if (n != null && !n.isEmpty()) saved = n;
            }
          }
          return saved;
        } catch (Exception e) {
          if (uri != null) {
            try {
              ctx.getContentResolver().delete(uri, null, null);
            } catch (Exception ignored) {
            }
          }
          if (attempt == 2) throw e;
          // A hidden pending row can still hold the path: try again with a time suffix.
          String ext = ".json";
          String base = cand.toLowerCase(Locale.US).endsWith(ext) ? cand.substring(0, cand.length() - ext.length()) : cand;
          cand = base + "-" + (System.currentTimeMillis() % 100000) + ext;
        }
      }
      return null;
    }
  }

  /** WebView bridge for the in-app updater. */
  private final class UpdaterBridge {
    @JavascriptInterface
    public String info() {
      AppUpdater u = updater;
      return u == null ? "{}" : u.infoJson();
    }

    @JavascriptInterface
    public void downloadAndInstall(String url, String sha256, int versionCode, long size) {
      AppUpdater u = updater;
      if (u != null) u.start(url, sha256, versionCode, size);
    }

    @JavascriptInterface
    public void cancel() {
      AppUpdater u = updater;
      if (u != null) u.cancel();
    }

    @JavascriptInterface
    public void restart() {
      AppUpdater u = updater;
      if (u != null) u.restart();
    }
  }

  /** Send an update status event to the web app. */
  void postUpdateEvent(JSONObject ev) {
    final WebView wv = webView;
    if (wv == null) return;
    final String js = "(function(){try{window.__zsUpdateEvent&&window.__zsUpdateEvent(" + ev.toString() + ")}catch(e){}})()";
    wv.post(() -> {
      if (webView != null) webView.evaluateJavascript(js, null);
    });
  }

  private void applyImmersive() {
    View d = getWindow().getDecorView();
    d.setSystemUiVisibility(
        View.SYSTEM_UI_FLAG_LAYOUT_STABLE
            | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
            | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
            | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
            | View.SYSTEM_UI_FLAG_FULLSCREEN
            | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY);
  }

  @Override
  public void onWindowFocusChanged(boolean hasFocus) {
    super.onWindowFocusChanged(hasFocus);
    if (hasFocus) applyImmersive();
  }

  @Override
  protected void onPause() {
    super.onPause();
    if (webView != null) {
      // Pause playback when the app goes to the background (Home button).
      webView.evaluateJavascript(
          "(function(){try{if(window.__zs&&window.__zs.player&&window.__zs.player.isOpen){window.__zs.player.video.pause();}}catch(e){}})()",
          null);
      webView.onPause();
    }
  }

  @Override
  protected void onResume() {
    super.onResume();
    if (webView != null) webView.onResume();
    applyImmersive();
  }

  @Override
  public void onBackPressed() {
    if (webView == null) {
      finish();
      return;
    }
    if (backPending) return;
    backPending = true;
    final WebView wv = webView;
    // Never leave Back dead if the page never answers.
    wv.postDelayed(() -> backPending = false, 1500);
    wv.evaluateJavascript(
        "(function(){try{return window.__onBack?String(window.__onBack()):'false';}catch(e){return 'false';}})()",
        new ValueCallback<String>() {
          @Override
          public void onReceiveValue(String value) {
            backPending = false;
            boolean consumed = "\"true\"".equals(value) || "true".equals(value);
            if (!consumed) finish();
          }
        });
  }

  @Override
  protected void onDestroy() {
    if (updater != null) {
      updater.destroy();
      updater = null;
    }
    if (webView != null) {
      try {
        webView.loadUrl("about:blank");
      } catch (Exception ignored) {
      }
      webView.destroy();
      webView = null;
    }
    if (server != null) {
      server.stop();
      server = null;
    }
    super.onDestroy();
  }
}
