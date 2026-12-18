// The part of the SSH plugin's remote CLI scripts that WSL uses. Plugins share only contracts, so
// keep the two copies in step.

export function quote(value: string) {
  return `'${value.replaceAll("'", "'\\''")}'`
}

function requireVersion(version: string) {
  if (version !== "local" && !/^[0-9][a-zA-Z0-9.+-]*$/.test(version)) throw new Error(version)

  return version
}

export function discoverScript() {
  return `cli=""
if [ -z "$cli" ] && [ -x "$HOME/.opencode/bin/opencode" ]; then cli="$HOME/.opencode/bin/opencode"; fi
if [ -n "$cli" ]; then printf '%s\\n' "$cli"; fi
`
}

// Adapters supply a quoted shell expression, including remote HOME or wslpath expansion.
export function versionScript(command: string) {
  return `if [ -x ${command} ]; then ${command} --version 2>/dev/null || true; fi\n`
}

export function parseVersion(output: string) {
  const line = output
    .split(/\r?\n/)
    .find((line) => line.trim())
    ?.trim()

  if (!line) return null
  const marker = line.lastIndexOf(" v")
  const version = marker === -1 ? line : line.slice(marker + 2)

  if (!version) throw new Error("V2 CLI did not provide a version")

  return version
}

/** OpenRho's CLI archives live on our release host (keep in step with ssh/remote-cli.ts). */
const RELEASE_BIN = "https://models.rhobear.ai/releases/bin"

/** Installs the CLI for this distro: a local build when `binary` is given, else our release archive. */
export function installScript(input: { version: string; binary?: string }) {
  const version = requireVersion(input.version)
  const source = input.binary
    ? `cp ${input.binary} "$stage/opencode"`
    : `case "$(uname -m)" in x86_64|amd64) target=linux-x64-baseline ;; aarch64|arm64) target=linux-arm64 ;; *) exit 2 ;; esac
if [ -f /etc/alpine-release ] || (ldd --version 2>&1 | grep -qi musl); then target="$target-musl"; fi
url=${quote(`${RELEASE_BIN}/${version}/openrho-cli-`)}"$target"${quote(".tar.gz")}
if command -v curl >/dev/null 2>&1; then curl -fsSL --connect-timeout 15 --max-time 180 "$url" -o "$stage/archive.tgz"; else wget -T 180 -O "$stage/archive.tgz" "$url"; fi
sums=${quote(`${RELEASE_BIN}/${version}/SHA256SUMS.txt`)}
if command -v curl >/dev/null 2>&1; then curl -fsSL --connect-timeout 15 --max-time 60 "$sums" -o "$stage/SHA256SUMS.txt"; else wget -T 60 -O "$stage/SHA256SUMS.txt" "$sums"; fi
want=$(awk -v name="$(basename "$url")" '$2 == name || $2 == "*" name { print $1 }' "$stage/SHA256SUMS.txt" | head -n 1)
test -n "$want"
if command -v sha256sum >/dev/null 2>&1; then got=$(sha256sum "$stage/archive.tgz" | cut -d' ' -f1); else got=$(shasum -a 256 "$stage/archive.tgz" | cut -d' ' -f1); fi
test "$got" = "$want"
tar -xzf "$stage/archive.tgz" -C "$stage"
mv "$stage/bin/rho" "$stage/opencode"`

  return `set -eu
umask 077
destination="$HOME/.opencode/bin/opencode"
mkdir -p "$(dirname "$destination")"
stage=$(mktemp -d "$(dirname "$destination")/.install-XXXXXX")
trap 'rm -rf "$stage"' EXIT
${source}
chmod 755 "$stage/opencode"
test "$("$stage/opencode" --version | awk '{print $NF}' | sed 's/^v//')" = ${quote(version)}
mv "$stage/opencode" "$destination"
`
}
