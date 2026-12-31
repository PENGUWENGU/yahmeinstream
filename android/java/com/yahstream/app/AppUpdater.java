package com.yahstream.app;

import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.content.pm.SigningInfo;
import android.net.Uri;
import android.os.Build;
import android.os.SystemClock;
import android.provider.Settings;
import android.util.Log;

import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * Downloads an update APK, checks it, and hands it to the Android package
 * installer. The installer enforces the app signature; this class also checks
 * the checksum, package name, signer and version before the install prompt.
 */
final class AppUpdater {
  static final String ACTION_INSTALL_STATUS = "com.yahstream.app.action.INSTALL_STATUS";
  private static final String TAG = "YahStreamUpdate";
  private static final int MAX_APK_BYTES = 150 * 1024 * 1024;
  private static final int PENDING_REQUEST = 24124;

  private static AppUpdater active;
  private final Context appContext;
  private volatile MainActivity activity;
  private volatile boolean cancelled;
  private volatile boolean busy;

  AppUpdater(MainActivity activity) {
    this.activity = activity;
    this.appContext = activity.getApplicationContext();
  }

  static synchronized void attach(AppUpdater u) {
    active = u;
  }

  static synchronized void detach(AppUpdater u) {
    if (active == u) active = null;
  }

  static void onInstallStatus(Intent intent) {
    AppUpdater u;
    synchronized (AppUpdater.class) {
      u = active;
    }
    if (u != null) u.handleInstallStatus(intent);
  }

  String infoJson() {
    JSONObject out = new JSONObject();
    try {
      PackageInfo pi = appContext.getPackageManager().getPackageInfo(appContext.getPackageName(), 0);
      out.put("versionCode", versionCode(pi));
      out.put("versionName", pi.versionName == null ? "" : pi.versionName);
      out.put("canInstall", canInstall());
    } catch (Exception e) {
      try {
        out.put("versionCode", 0);
        out.put("versionName", "");
        out.put("canInstall", false);
      } catch (Exception ignored) {
      }
    }
    return out.toString();
  }

  private boolean canInstall() {
    if (Build.VERSION.SDK_INT < 26) return true;
    try {
      return appContext.getPackageManager().canRequestPackageInstalls();
    } catch (Exception e) {
      return true;
    }
  }

  void start(String rawUrl, String rawSha256, int expectedVersionCode, long expectedSize) {
    String url = rawUrl == null ? "" : rawUrl.trim();
    if (!url.matches("(?i)^https?://\\S+$") || url.length() > 2048) {
      emit("failed", 0, "The update link is not valid.");
      return;
    }
    String hash = rawSha256 == null ? "" : rawSha256.trim().toLowerCase(Locale.US);
    if (!hash.isEmpty() && !hash.matches("[a-f0-9]{64}")) {
      emit("failed", 0, "The update details are not valid. Check the update file.");
      return;
    }
    final int wantCode = Math.max(0, expectedVersionCode);
    final long wantSize = Math.max(0L, expectedSize);

    synchronized (this) {
      if (busy) {
        emit("failed", 0, "An update is already in progress.");
        return;
      }
      final MainActivity a = activity;
      if (a == null) return;
      if (!canInstall()) {
        emit("permission", 0, "Allow YahStream to install apps in the settings that opened. Then come back and press Try again.");
        a.runOnUiThread(() -> openInstallSettings(a));
        return;
      }
      busy = true;
      cancelled = false;
      Thread t = new Thread(() -> runDownload(url, hash, wantCode, wantSize), "yahstream-update");
      t.setDaemon(true);
      t.start();
    }
  }

  void cancel() {
    cancelled = true;
  }

  void restart() {
    MainActivity a = activity;
    if (a == null) return;
    a.runOnUiThread(() -> {
      try {
        Intent intent = appContext.getPackageManager().getLaunchIntentForPackage(appContext.getPackageName());
        if (intent == null) return;
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK);
        a.startActivity(intent);
        a.finishAffinity();
      } catch (Exception e) {
        Log.w(TAG, "Restart failed", e);
      }
    });
  }

  void destroy() {
    cancelled = true;
    detach(this);
    activity = null;
  }

  private void openInstallSettings(MainActivity a) {
    try {
      Intent intent = new Intent(
          Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
          Uri.parse("package:" + appContext.getPackageName()));
      intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
      a.startActivity(intent);
    } catch (Exception e) {
      try {
        Intent intent = new Intent(Settings.ACTION_SECURITY_SETTINGS);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        a.startActivity(intent);
      } catch (Exception e2) {
        Log.w(TAG, "No install permission screen", e2);
        emit("failed", 0, "Open device settings and allow YahStream to install apps, then try again.");
      }
    }
  }

  private void runDownload(String url, String hash, int wantCode, long wantSize) {
    File dir = new File(appContext.getCacheDir(), "updates");
    File apk = new File(dir, "YahStream-update.apk");
    HttpURLConnection conn = null;
    try {
      if (!dir.exists() && !dir.mkdirs()) throw new IOException("Cannot create the update folder.");
      if (apk.exists() && !apk.delete()) throw new IOException("Cannot replace the old update file.");

      Map<String, String> headers = new LinkedHashMap<>();
      headers.put("user-agent", Proxy.UA);
      headers.put("accept", "application/vnd.android.package-archive, application/octet-stream, */*");
      emit("downloading", 0, "Starting the download…");
      conn = Proxy.openFollowing(url, "GET", headers);
      int status = conn.getResponseCode();
      if (status != HttpURLConnection.HTTP_OK) {
        throw new IOException("The update link replied with error " + status + ".");
      }
      long total = conn.getContentLengthLong();
      if (total > MAX_APK_BYTES) throw new IOException("The update file is too large.");
      if (wantSize > 0 && total > 0 && total != wantSize) {
        throw new IOException("The update file size does not match the update details.");
      }
      InputStream in = conn.getInputStream();
      if (in == null) throw new IOException("The update link sent no file.");

      MessageDigest md = MessageDigest.getInstance("SHA-256");
      long done = 0;
      long lastEmit = 0;
      int lastPct = -1;
      byte[] buf = new byte[16384];
      try (OutputStream out = new FileOutputStream(apk)) {
        int n;
        while ((n = in.read(buf)) > 0) {
          if (cancelled) {
            closeQuietly(in);
            deleteQuietly(apk);
            finish("cancelled", 0, "Download cancelled.");
            return;
          }
          done += n;
          if (done > MAX_APK_BYTES) throw new IOException("The update file is too large.");
          if (wantSize > 0 && done > wantSize) {
            throw new IOException("The update file size does not match the update details.");
          }
          out.write(buf, 0, n);
          md.update(buf, 0, n);
          long now = SystemClock.elapsedRealtime();
          int pct = -1;
          if (total > 0) pct = (int) Math.min(100, Math.round(done * 100.0 / total));
          else if (wantSize > 0) pct = (int) Math.min(100, Math.round(done * 100.0 / wantSize));
          if (pct != lastPct || now - lastEmit >= 200) {
            lastPct = pct;
            lastEmit = now;
            emit("downloading", pct, "Downloading the update…");
          }
        }
      } finally {
        closeQuietly(in);
      }

      if (cancelled) {
        deleteQuietly(apk);
        finish("cancelled", 0, "Download cancelled.");
        return;
      }
      if (wantSize > 0 && done != wantSize) {
        throw new IOException("The update file size does not match the update details.");
      }
      emit("verifying", 100, "Checking the update file…");
      if (!hash.isEmpty()) {
        String actual = hex(md.digest());
        if (!actual.equals(hash)) {
          throw new IOException("The downloaded update did not pass its safety check.");
        }
      }
      verifyApk(apk, wantCode);
      if (cancelled) {
        deleteQuietly(apk);
        finish("cancelled", 0, "Download cancelled.");
        return;
      }
      installApk(apk);
      deleteQuietly(apk);
      // Keep busy until the installer reports a final status, so a second update cannot start.
      emit("installing", 100, "Confirm the update on your screen to finish.");
    } catch (Exception e) {
      deleteQuietly(apk);
      Log.w(TAG, "Update failed", e);
      if (cancelled) {
        finish("cancelled", 0, "Download cancelled.");
        return;
      }
      String msg = e.getMessage();
      if (e instanceof SecurityException) {
        msg = "Allow YahStream to install apps in device settings, then try again.";
      } else if (msg == null || !msg.startsWith("The ")) {
        msg = "The update could not be downloaded. Check the connection and the update link, then try again.";
      }
      finish("failed", 0, msg);
    } finally {
      if (conn != null) conn.disconnect();
    }
  }

  @SuppressWarnings("deprecation")
  private void verifyApk(File apk, int wantCode) throws Exception {
    PackageManager pm = appContext.getPackageManager();
    boolean modern = Build.VERSION.SDK_INT >= 28;
    int flags = modern ? PackageManager.GET_SIGNING_CERTIFICATES : PackageManager.GET_SIGNATURES;
    PackageInfo archive = pm.getPackageArchiveInfo(apk.getAbsolutePath(), flags);
    if (archive == null) throw new IOException("The downloaded file is not a valid YahStream update.");
    if (!appContext.getPackageName().equals(archive.packageName)) {
      throw new IOException("The downloaded file is for a different app.");
    }
    PackageInfo installed = pm.getPackageInfo(appContext.getPackageName(), flags);
    long curCode = versionCode(installed);
    long newCode = versionCode(archive);
    if (wantCode > 0 && newCode != wantCode) {
      throw new IOException("The update file does not match the update details.");
    }
    if (newCode <= curCode) {
      throw new IOException("This update is not newer than the version installed.");
    }
    // The system installer still enforces the signer. This check gives a clear
    // message early when the platform can read the signers from the APK.
    List<String> cur = signerDigests(installed, modern);
    List<String> next = signerDigests(archive, modern);
    if (!cur.isEmpty() && !next.isEmpty() && !cur.containsAll(next)) {
      throw new IOException("This update is signed with a different key and cannot be installed.");
    }
  }

  private static List<String> signerDigests(PackageInfo info, boolean modern) throws Exception {
    List<String> out = new ArrayList<>();
    Signature[] sigs;
    if (modern) {
      SigningInfo si = info.signingInfo;
      if (si == null) return out;
      sigs = si.hasMultipleSigners() ? si.getApkContentsSigners() : si.getSigningCertificateHistory();
    } else {
      sigs = info.signatures;
    }
    if (sigs != null) {
      for (Signature s : sigs) {
        if (s != null) out.add(hex(MessageDigest.getInstance("SHA-256").digest(s.toByteArray())));
      }
    }
    return out;
  }

  @SuppressWarnings("deprecation")
  private static long versionCode(PackageInfo pi) {
    if (Build.VERSION.SDK_INT >= 28) return pi.getLongVersionCode();
    return pi.versionCode;
  }

  private void installApk(File apk) throws Exception {
    PackageManager pm = appContext.getPackageManager();
    PackageInstaller installer = pm.getPackageInstaller();
    PackageInstaller.SessionParams params =
        new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
    params.setSize(apk.length());
    final int sessionId = installer.createSession(params);
    PackageInstaller.Session session = null;
    boolean committed = false;
    try {
      session = installer.openSession(sessionId);
      try (InputStream in = new FileInputStream(apk);
           OutputStream out = session.openWrite("base.apk", 0, apk.length())) {
        byte[] buf = new byte[16384];
        int n;
        while ((n = in.read(buf)) > 0) {
          if (cancelled) throw new IOException("The install was cancelled.");
          out.write(buf, 0, n);
        }
        session.fsync(out);
      }
      Intent status = new Intent(appContext, UpdateReceiver.class).setAction(ACTION_INSTALL_STATUS);
      int flags = PendingIntent.FLAG_UPDATE_CURRENT;
      if (Build.VERSION.SDK_INT >= 31) flags |= PendingIntent.FLAG_MUTABLE;
      PendingIntent pi = PendingIntent.getBroadcast(appContext, PENDING_REQUEST, status, flags);
      session.commit(pi.getIntentSender());
      committed = true;
    } finally {
      if (session != null) {
        try {
          session.close();
        } catch (Exception ignored) {
        }
      }
      if (!committed) {
        try {
          installer.abandonSession(sessionId);
        } catch (Exception ignored) {
        }
      }
    }
  }

  private void handleInstallStatus(Intent intent) {
    if (intent == null) return;
    int status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
    String raw = intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE);
    Log.i(TAG, "install status " + status + (raw == null || raw.isEmpty() ? "" : ": " + raw));

    if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
      Intent confirm = getConfirmIntent(intent);
      MainActivity a = activity;
      if (confirm == null || a == null) {
        busy = false;
        emit("failed", 0, "The installer did not open. Try again.");
        return;
      }
      confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
      try {
        a.startActivity(confirm);
        emit("installing", 100, "Confirm the update on your screen to finish.");
      } catch (Exception e) {
        Log.w(TAG, "Could not open installer", e);
        busy = false;
        emit("failed", 0, "The installer did not open. Try again.");
      }
      return;
    }
    if (status == PackageInstaller.STATUS_SUCCESS) {
      busy = false;
      emit("success", 100, "Update installed. Open YahStream again to use the new version.");
      return;
    }

    String message;
    switch (status) {
      case PackageInstaller.STATUS_FAILURE_ABORTED:
        message = "The install was cancelled. Nothing changed.";
        break;
      case PackageInstaller.STATUS_FAILURE_BLOCKED:
        message = "The device blocked the install. Allow YahStream to install apps in settings, then try again.";
        break;
      case PackageInstaller.STATUS_FAILURE_CONFLICT:
        message = "The update conflicts with the installed app. Try again.";
        break;
      case PackageInstaller.STATUS_FAILURE_INCOMPATIBLE:
        message = "This update is not compatible with this device.";
        break;
      case PackageInstaller.STATUS_FAILURE_STORAGE:
        message = "There is not enough free space for the update.";
        break;
      case PackageInstaller.STATUS_FAILURE_TIMEOUT:
        message = "The install took too long. Try again.";
        break;
      default:
        message = "The update could not be installed. Try again.";
        break;
    }
    busy = false;
    emit("failed", 0, message);
  }

  @SuppressWarnings("deprecation")
  private static Intent getConfirmIntent(Intent intent) {
    if (Build.VERSION.SDK_INT >= 33) {
      return intent.getParcelableExtra(Intent.EXTRA_INTENT, Intent.class);
    }
    return intent.getParcelableExtra(Intent.EXTRA_INTENT);
  }

  private void finish(String state, int progress, String message) {
    busy = false;
    emit(state, progress, message);
  }

  private void emit(String state, int progress, String message) {
    MainActivity a = activity;
    if (a == null) return;
    JSONObject ev = new JSONObject();
    try {
      ev.put("state", state);
      ev.put("progress", progress);
      ev.put("message", message == null ? "" : message);
    } catch (Exception ignored) {
    }
    a.postUpdateEvent(ev);
  }

  private static String hex(byte[] bytes) {
    StringBuilder sb = new StringBuilder(bytes.length * 2);
    for (byte b : bytes) sb.append(String.format(Locale.US, "%02x", b & 0xff));
    return sb.toString();
  }

  private static void closeQuietly(InputStream in) {
    if (in == null) return;
    try {
      in.close();
    } catch (IOException ignored) {
    }
  }

  private static void deleteQuietly(File f) {
    if (f == null) return;
    try {
      if (f.exists()) f.delete();
    } catch (Exception ignored) {
    }
  }
}
