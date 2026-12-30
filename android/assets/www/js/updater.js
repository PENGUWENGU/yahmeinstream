// In-app updates for YahStream: reads update.json from GitHub releases, checks
// the checksum and version, then hands the APK to the Android downloader.
import { APP_VERSION, store, loadJSON, saveJSON } from "./core.js";
import { httpRequest } from "./api.js";

export function updaterBridge() {
  try {
    return window.YahStreamUpdater || window.ZStreamUpdater || null;
  } catch {
    return null;
  }
}

export function updaterInfo() {
  const bridge = updaterBridge();
  try {
    const raw = bridge && bridge.info ? bridge.info() : "";
    const info = raw ? JSON.parse(raw) : null;
    if (info && typeof info === "object") {
      return {
        versionCode: Number(info.versionCode) || 0,
        versionName: String(info.versionName || APP_VERSION),
        canInstall: info.canInstall !== false,
      };
    }
  } catch {}
  return { versionCode: 0, versionName: APP_VERSION, canInstall: true };
}

export function normalizeUpdateSource(raw) {
  let text = String(raw || "").trim();
  if (!text) return "";
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) text = "http://" + text;
  let u;
  try {
    u = new URL(text);
  } catch {
    return "";
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return "";
  if (!u.hostname) return "";
  u.hash = "";
  const last = (u.pathname.split("/").pop() || "").trim();
  if (!last || !last.includes(".")) u.pathname = u.pathname.replace(/\/?$/, "/") + "update.json";
  return u.href;
}

export function formatBytes(n) {
  const bytes = Number(n) || 0;
  if (bytes <= 0) return "";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Fetch and validate update.json for a channel ("stable" or "experimental"). Never throws. */
export async function fetchUpdateManifest(channel = "stable") {
  const ch = channel === "experimental" ? "experimental" : "stable";
  const source = normalizeUpdateSource(store.updateUrl(ch));
  if (!source) return { ok: false, error: "No update link is set." };
  try {
    const res = await httpRequest({ url: source, method: "GET", headers: { accept: "application/json, text/plain, */*" } });
    if (res.status < 200 || res.status >= 300) {
      return { ok: false, error: `The update link replied with error ${res.status}.` };
    }
    let data;
    try {
      data = JSON.parse(String(res.body || ""));
    } catch {
      return { ok: false, error: "The update file is not valid JSON." };
    }
    const code = Number(data && data.versionCode);
    const name = String((data && data.versionName) || "").trim() || "New version";
    const sha = String((data && data.sha256) || "").trim().toLowerCase();
    const size = Math.max(0, Number((data && data.size) || 0) || 0);
    if (!Number.isInteger(code) || code <= 0) return { ok: false, error: "The update file has no version number." };
    if (!/^[a-f0-9]{64}$/.test(sha)) return { ok: false, error: "The update file has no valid checksum." };
    let apkUrl;
    try {
      apkUrl = new URL(String((data && data.apkUrl) || "YahStream.apk").trim(), res.finalUrl || source).href;
    } catch {
      return { ok: false, error: "The update file has a bad APK link." };
    }
    if (!/^https?:\/\//i.test(apkUrl)) return { ok: false, error: "The update file has a bad APK link." };
    let notes = "";
    if (Array.isArray(data.notes)) notes = data.notes.filter((x) => typeof x === "string").join(" ").trim();
    else if (typeof data.notes === "string") notes = data.notes.trim();
    store.update.lastCheck = Date.now();
    store.saveUpdate();
    const info = updaterInfo();
    const manifestChannel = data && data.channel === "experimental" ? "experimental" : data && data.channel === "stable" ? "stable" : ch;
    const manifest = { versionCode: code, versionName: name, channel: manifestChannel, sha256: sha, size, apkUrl, notes, manifestUrl: res.finalUrl || source };
    const upToDate = info.versionCode > 0 && code <= info.versionCode;
    return { ok: true, upToDate, manifest, info };
  } catch (e) {
    return { ok: false, error: "The update link could not be reached. Check that the device is online and the link is correct." };
  }
}

export function startUpdateInstall(u) {
  const bridge = updaterBridge();
  if (!bridge) return { ok: false, error: "Installing works only in the YahStream Android app. This page can check for updates." };
  if (!u || !u.apkUrl) return { ok: false, error: "No update file is ready." };
  try {
    bridge.downloadAndInstall(String(u.apkUrl), String(u.sha256 || ""), Number(u.versionCode) || 0, Number(u.size) || 0);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e || "Could not start the update.") };
  }
}

let progressHandler = null;
export function setUpdateProgressHandler(fn) {
  progressHandler = typeof fn === "function" ? fn : null;
}
const onNativeProgress = (ev) => {
  if (!ev || typeof ev !== "object") return;
  if (progressHandler) {
    try {
      progressHandler(ev);
    } catch {}
  }
};
try {
  window.__YahStreamUpdateEvent = onNativeProgress;
  window.__zsUpdateEvent = onNativeProgress;
} catch {}
