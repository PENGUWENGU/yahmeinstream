"""Packs classes.dex and android/assets into a linked APK (forward-slash entry names).

Usage: python tools/package_apk.py <base.apk> <dex_dir> <assets_dir> <out.apk>
"""
import os
import sys
import zipfile

FIXED_TIME = (1981, 1, 1, 0, 0, 0)


def main():
    if len(sys.argv) != 5:
        print(__doc__)
        return 1
    base, dex_dir, assets_dir, out = sys.argv[1:5]
    count = 0
    with zipfile.ZipFile(base) as zin, zipfile.ZipFile(out, "w") as zout:
        for info in zin.infolist():
            data = zin.read(info.filename)
            zi = zipfile.ZipInfo(info.filename, date_time=FIXED_TIME)
            zi.compress_type = info.compress_type  # keeps resources.arsc stored
            zi.external_attr = info.external_attr
            zout.writestr(zi, data)
            count += 1

        with open(os.path.join(dex_dir, "classes.dex"), "rb") as f:
            zi = zipfile.ZipInfo("classes.dex", date_time=FIXED_TIME)
            zi.compress_type = zipfile.ZIP_DEFLATED
            zout.writestr(zi, f.read())
        count += 1

        for root, dirs, files in os.walk(assets_dir):
            dirs.sort()
            files.sort()
            for fn in files:
                fp = os.path.join(root, fn)
                rel = os.path.relpath(fp, assets_dir).replace(os.sep, "/")
                zi = zipfile.ZipInfo("assets/" + rel, date_time=FIXED_TIME)
                zi.compress_type = zipfile.ZIP_DEFLATED
                with open(fp, "rb") as f:
                    zout.writestr(zi, f.read())
                count += 1

    print("packaged %d entries into %s" % (count, out))
    return 0


if __name__ == "__main__":
    sys.exit(main())
