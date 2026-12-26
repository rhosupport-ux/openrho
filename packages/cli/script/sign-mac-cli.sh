#!/usr/bin/env bash
# Sign the macOS OpenRho CLI archives with the Developer ID Application identity, notarise each binary with the App Store
# Connect API key, repack the archives and write SHA256SUMS.txt. Same keychain flow as the desktop's sign-mac.sh.
#   packages/cli/script/sign-mac-cli.sh <out-dir> <openrho-cli-darwin-*.tar.gz>...
# Needs (GitHub Actions secrets, never printed): MAC_DEVID_P12_B64, MAC_DEVID_P12_PASSWORD, ASC_KEY_ID, ASC_ISSUER_ID,
# ASC_KEY_P8_B64. A bare executable cannot carry a stapled ticket, so Gatekeeper looks the notarisation up online on the
# first run; the ticket is the Accepted status checked here. Exits non-zero on any failure and writes an archive to
# <out-dir> only after it is signed, notarised and verified, so an unsigned build never ships.
set -euo pipefail
OUT="${1:?usage: sign-mac-cli.sh <out-dir> <archive>...}"
shift
[ "$#" -gt 0 ] || { echo "sign-mac-cli: no archives given" >&2; exit 2; }
for v in MAC_DEVID_P12_B64 MAC_DEVID_P12_PASSWORD ASC_KEY_ID ASC_ISSUER_ID ASC_KEY_P8_B64; do
  [ -n "${!v:-}" ] || { echo "sign-mac-cli: $v is not set" >&2; exit 1; }
done
HERE="$(cd "$(dirname "$0")" && pwd)"
ENT="$HERE/mac-entitlements.plist"
SUMS="$HERE/../../desktop/script/sha256sums.sh"
IDENTIFIER="ai.rhobear.openrho-cli"
TMP="${RUNNER_TEMP:-$(mktemp -d)}"
KC="$TMP/openrho-cli-signing.keychain-db"
KCPW="$(openssl rand -hex 24)"

cleanup() { security delete-keychain "$KC" 2>/dev/null || true; rm -f "$TMP/devid.p12" "$TMP/AuthKey.p8"; }
trap cleanup EXIT

for a in "$@"; do
  case "$(basename "$a")" in
    openrho-cli-darwin-*.tar.gz) ;;
    *) echo "sign-mac-cli: $a is not a darwin archive (openrho-cli-darwin-*.tar.gz)" >&2; exit 1 ;;
  esac
done

security create-keychain -p "$KCPW" "$KC"
security set-keychain-settings -lut 21600 "$KC"
security unlock-keychain -p "$KCPW" "$KC"
printf %s "$MAC_DEVID_P12_B64" | base64 --decode > "$TMP/devid.p12"
security import "$TMP/devid.p12" -k "$KC" -P "$MAC_DEVID_P12_PASSWORD" -T /usr/bin/codesign >/dev/null
security set-key-partition-list -S apple-tool:,apple:,codesign: -s -k "$KCPW" "$KC" >/dev/null
security list-keychains -d user -s "$KC" $(security list-keychains -d user | tr -d '"')
ID="$(security find-identity -v -p codesigning "$KC" | awk '/Developer ID Application/ {print $2; exit}')"
[ -n "$ID" ] || { echo "sign-mac-cli: no Developer ID Application identity in the certificate" >&2; exit 1; }
printf %s "$ASC_KEY_P8_B64" | base64 --decode > "$TMP/AuthKey.p8"

mkdir -p "$OUT"
for archive in "$@"; do
  name="$(basename "$archive")"
  work="$(mktemp -d "$TMP/cli-sign.XXXXXX")"
  mkdir -p "$work/pkg"
  tar -xzf "$archive" -C "$work/pkg"
  bin="$work/pkg/bin/rho"
  [ -f "$bin" ] || { echo "sign-mac-cli: $name has no bin/rho" >&2; exit 1; }
  case "$(file -b "$bin")" in
    *Mach-O*) ;;
    *) echo "sign-mac-cli: $name: bin/rho is not a Mach-O executable" >&2; exit 1 ;;
  esac

  codesign --force --timestamp --options runtime --entitlements "$ENT" --identifier "$IDENTIFIER" --sign "$ID" "$bin"
  codesign --verify --strict --verbose=2 "$bin"
  # Read all of it before looking: under pipefail, grep -q leaving at the first match kills codesign and fails the check.
  signed="$(codesign -dvv "$bin" 2>&1)"
  printf '%s\n' "$signed" | grep -q "Authority=Developer ID Application" \
    || { echo "sign-mac-cli: $name: not signed by a Developer ID Application identity" >&2; exit 1; }

  ditto -c -k --keepParent "$bin" "$work/rho.zip"
  result="$(xcrun notarytool submit "$work/rho.zip" --key "$TMP/AuthKey.p8" --key-id "$ASC_KEY_ID" --issuer "$ASC_ISSUER_ID" \
    --wait --timeout 1h 2>&1)" || true
  echo "$result"
  if ! printf '%s\n' "$result" | grep -q 'status: Accepted'; then
    sid="$(printf '%s\n' "$result" | awk '/^ *id:/ {print $2; exit}')"
    [ -z "$sid" ] || xcrun notarytool log "$sid" --key "$TMP/AuthKey.p8" --key-id "$ASC_KEY_ID" --issuer "$ASC_ISSUER_ID" || true
    echo "sign-mac-cli: $name: notarisation was not Accepted" >&2
    exit 1
  fi

  tar -czf "$work/$name" -C "$work/pkg" .
  # Prove the file that ships, not the one that was signed: unpack the new archive and check the binary in it.
  mkdir -p "$work/check"
  tar -xzf "$work/$name" -C "$work/check"
  codesign --verify --strict --verbose=2 "$work/check/bin/rho"
  # spctl --assess --type execute only knows app bundles: it answers "does not seem to be an app" for every bare
  # executable, notarised or not. So the shipped binary is judged by what codesign reports, plus Apple's Accepted above.
  shipped="$(codesign -dvv "$work/check/bin/rho" 2>&1)"
  printf '%s\n' "$shipped" | grep -q "Authority=Developer ID Application" \
    || { echo "sign-mac-cli: $name: the shipped binary is not signed by a Developer ID Application identity" >&2; exit 1; }
  printf '%s\n' "$shipped" | grep -Eq 'flags=0x[0-9a-f]+\([a-z,]*runtime' \
    || { echo "sign-mac-cli: $name: the shipped binary has no hardened runtime" >&2; exit 1; }
  printf '%s\n' "$shipped" | grep -q "^Timestamp=" \
    || { echo "sign-mac-cli: $name: the shipped binary has no secure timestamp" >&2; exit 1; }
  mv "$work/$name" "$OUT/$name"
  rm -rf "$work"
  echo "signed and notarised: $OUT/$name"
done
bash "$SUMS" "$OUT"
