"""Writes the update.json manifest used by the in-app updater.

Usage: python tools/make_update_manifest.py <apk> <version_code> <version_name> <out.json> [notes]
Set ZS_APK_URL to put a full URL in apkUrl; otherwise the APK file name is used.
"""
import hashlib
import json
import os
import sys


def main():
    if len(sys.argv) < 5:
        print(__doc__)
        return 1
    apk, code, name, out = sys.argv[1:5]
    notes = " ".join(sys.argv[5:]).strip()
    h = hashlib.sha256()
    with open(apk, "rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    channel = os.environ.get("ZS_UPDATE_CHANNEL", "stable").strip()
    apk_url = os.environ.get("ZS_APK_URL", "").strip() or os.path.basename(apk)
    # A hash in the query string gives each APK its own URL, so a cached
    # manifest can never point at a newer APK with a different checksum.
    apk_url = apk_url.replace("{sha256}", h.hexdigest())
    manifest = {
        "versionCode": int(code),
        "versionName": name,
        "channel": "experimental" if channel == "experimental" else "stable",
        "apkUrl": apk_url,
        "sha256": h.hexdigest(),
        "size": os.path.getsize(apk),
    }
    if notes:
        manifest["notes"] = notes
    with open(out, "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2)
        f.write("\n")
    print("update manifest: %s" % out)
    print("sha256: %s" % manifest["sha256"])
    return 0


if __name__ == "__main__":
    sys.exit(main())
