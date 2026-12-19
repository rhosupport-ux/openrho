#!/usr/bin/env bash
# Sign the OpenRho .app with the Developer ID Application identity, pack it in a DMG, notarise the DMG with the App
# Store Connect API key, staple the ticket and prove it. Same flow as rhobear-capturd's sign-and-notarize.sh.
#   packages/desktop/script/sign-mac.sh <OpenRho.app> <out.dmg>
# Needs (GitHub Actions secrets, never printed): MAC_DEVID_P12_B64, MAC_DEVID_P12_PASSWORD, ASC_KEY_ID,
# ASC_ISSUER_ID, ASC_KEY_P8_B64. Exits non-zero on any failure, so an unsigned or unnotarised build never ships.
set -euo pipefail
APP="$1"
OUT="$2"
ENT="$(cd "$(dirname "$0")/.." && pwd)/resources/mac/entitlements.plist"
TMP="${RUNNER_TEMP:-$(mktemp -d)}"
KC="$TMP/openrho-signing.keychain-db"
KCPW="$(openssl rand -hex 24)"

cleanup() { security delete-keychain "$KC" 2>/dev/null || true; rm -f "$TMP/devid.p12" "$TMP/AuthKey.p8"; }
trap cleanup EXIT

security create-keychain -p "$KCPW" "$KC"
security set-keychain-settings -lut 21600 "$KC"
security unlock-keychain -p "$KCPW" "$KC"
printf %s "$MAC_DEVID_P12_B64" | base64 --decode > "$TMP/devid.p12"
security import "$TMP/devid.p12" -k "$KC" -P "$MAC_DEVID_P12_PASSWORD" -T /usr/bin/codesign >/dev/null
security set-key-partition-list -S apple-tool:,apple:,codesign: -s -k "$KCPW" "$KC" >/dev/null
security list-keychains -d user -s "$KC" $(security list-keychains -d user | tr -d '"')
ID="$(security find-identity -v -p codesigning "$KC" | awk '/Developer ID Application/ {print $2; exit}')"
[ -n "$ID" ] || { echo "no Developer ID Application identity in the certificate"; exit 1; }

sign() { codesign --force --timestamp --options runtime --entitlements "$ENT" --sign "$ID" "$1"; }

# Inside out: every Mach-O file, then bundles (frameworks, helper apps, the app itself), deepest first.
python3 - "$APP" > "$TMP/to-sign.txt" <<'PY'
import os, subprocess, sys
root = sys.argv[1]
items = [(root, 1)]
for d, dirs, files in os.walk(root):
    for name in dirs:
        if name.endswith((".app", ".framework")):
            items.append((os.path.join(d, name), 1))
    for name in files:
        p = os.path.join(d, name)
        if not os.path.islink(p) and b"Mach-O" in subprocess.run(["file", "-b", p], capture_output=True).stdout:
            items.append((p, 0))
for path, _ in sorted(items, key=lambda i: (-i[0].count(os.sep), i[1])):
    print(path)
PY
while IFS= read -r item; do sign "$item"; done < "$TMP/to-sign.txt"
codesign --verify --deep --strict --verbose=2 "$APP"

stage="$TMP/dmg"
rm -rf "$stage"
mkdir -p "$stage"
cp -R "$APP" "$stage/"
ln -s /Applications "$stage/Applications"
hdiutil create -volname OpenRho -srcfolder "$stage" -ov -format UDZO "$OUT" >/dev/null
codesign --force --timestamp --sign "$ID" "$OUT"

printf %s "$ASC_KEY_P8_B64" | base64 --decode > "$TMP/AuthKey.p8"
xcrun notarytool submit "$OUT" --key "$TMP/AuthKey.p8" --key-id "$ASC_KEY_ID" --issuer "$ASC_ISSUER_ID" \
  --wait --timeout 1h
xcrun stapler staple "$OUT"
xcrun stapler validate "$OUT"
spctl --assess --type open --context context:primary-signature --verbose=2 "$OUT"
echo "signed, notarised and stapled: $OUT"
