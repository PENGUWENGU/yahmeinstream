package com.yahstream.app;

import android.app.Activity;
import android.app.UiModeManager;
import android.content.Context;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.util.Log;
import android.view.View;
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

import org.json.JSONObject;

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

    setContentView(wv);
    if (port > 0) {
      wv.loadUrl("http://127.0.0.1:" + port + "/index.html");
    }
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
        try {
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
    webView.evaluateJavascript(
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
