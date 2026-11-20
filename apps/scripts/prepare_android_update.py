"""Verify the APK against the existing Android signing identity and write release metadata."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import shutil
import subprocess
import sys

REPO = "https://github.com/Hrithik028/rynlo-updates"
# Public certificate fingerprint from the previously distributed 0.7.2 APK.
CERT_SHA256 = "03043eba356d012bdafa69e12c13176d4cacc9c48698fa18c8910960774c5739"
REPO_ROOT = Path(__file__).resolve().parents[2]
APK = REPO_ROOT / "apps/android/app/build/outputs/apk/debug/app-debug.apk"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--version", required=True)
    parser.add_argument("--code", type=int, required=True)
    parser.add_argument("--sdk", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    if not re.fullmatch(r"0\.8\.[0-9]+", args.version) or args.code != 8000 + int(args.version.split(".")[2]):
        parser.error("APK version and version code must identify the same release")

    tools = args.sdk / "build-tools/35.0.0"
    windows = sys.platform == "win32"
    aapt = tools / ("aapt.exe" if windows else "aapt")
    signer = tools / ("apksigner.bat" if windows else "apksigner")
    info = subprocess.check_output([aapt, "dump", "badging", APK], text=True, encoding="utf-8")
    package = re.search(r"^package: name='([^']+)' versionCode='([^']+)' versionName='([^']+)'", info, re.M)
    if not package or package.groups() != ("app.relay.mobile", str(args.code), args.version):
        raise SystemExit("Android application ID, version code, or version name does not match")
    cert_info = subprocess.check_output([signer, "verify", "--print-certs", APK], text=True, encoding="utf-8")
    digests = re.findall(r"^Signer #\d+ certificate SHA-256 digest: ([a-f0-9]{64})$", cert_info, re.M)
    if digests != [CERT_SHA256]:
        raise SystemExit("APK signing certificate does not match the previously distributed Rynlo APK")

    size = APK.stat().st_size
    if not 0 < size <= 100 * 1024 * 1024:
        raise SystemExit("APK exceeds the updater size limit")
    with APK.open("rb") as source:
        digest = hashlib.file_digest(source, "sha256").hexdigest()

    filename = f"rynlo-android-{args.version}.apk"
    args.output.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(APK, args.output / filename)
    metadata = {
        "version": args.version,
        "versionCode": args.code,
        "bytes": size,
        "sha256": digest,
        "url": f"{REPO}/releases/download/native-{args.version}/{filename}",
    }
    (args.output / "android-update.json").write_text(json.dumps(metadata, indent=2) + "\n", encoding="utf-8")
    print(f"Verified Android {args.version} ({args.code}), {size} bytes, SHA-256 {digest}")


if __name__ == "__main__":
    main()
