export * as RemoteCli from "./remote-cli"

import { createHash } from "node:crypto"
import { Schema } from "effect"

export class Failure extends Schema.TaggedError<Failure>()("RemoteCliFailure", {
  code: Schema.Literals(["platform", "version", "install"]),
  detail: Schema.String,
}) {
  override get message() {
    return this.detail
  }
}

export function quote(value: string) {
  return `'${value.replaceAll("'", "'\\''")}'`
}

export function requireVersion(version: string) {
  if (version !== "local" && !/^[0-9][a-zA-Z0-9.+-]*$/.test(version))
    throw new Failure({ code: "version", detail: version })

  return version
}

export function discoverScript(options: { fromPath?: boolean; cache?: { directory: string; prefix: string } } = {}) {
  return `cli=${options.fromPath ? "$(command -v opencode || true)" : '""'}
if [ -z "$cli" ] && [ -x "$HOME/.opencode/bin/opencode" ]; then cli="$HOME/.opencode/bin/opencode"; fi
${
  options.cache
    ? `if [ -z "$cli" ]; then
  for binary in "$HOME"/${quote(options.cache.directory)}/${quote(options.cache.prefix)}*/opencode; do
    if [ -x "$binary" ]; then cli="$binary"; fi
  done
fi
`
    : ""
}if [ -n "$cli" ]; then printf '%s\\n' "$cli"; fi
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

export const probeScript = `set -eu
os=$(uname -s | tr '[:upper:]' '[:lower:]')
arch=$(uname -m)
case "$os" in linux|darwin) ;; *) exit 2 ;; esac
case "$arch" in x86_64|amd64) arch=x64 ;; aarch64|arm64) arch=arm64 ;; *) exit 2 ;; esac
target="$os-$arch"
if [ "$arch" = x64 ]; then target="$target-baseline"; fi
if [ "$os" = linux ]; then
  if [ -f /etc/alpine-release ] || (ldd --version 2>&1 | grep -qi musl); then target="$target-musl"; fi
fi
printf 'OPENCODE_REMOTE_TARGET=%s\\n' "$target"
`

/** OpenRho's CLI archives live on our release host, never on OpenCode's registry or installer. */
export const RELEASE_BIN = "https://models.rhobear.ai/releases/bin"

export function sumsUrl(version: string) {
  return `${RELEASE_BIN}/${requireVersion(version)}/SHA256SUMS.txt`
}

/** Shell that fails unless the archive at $stage/archive.tgz matches its line in the release's SHA256SUMS (keep in step with wsl/remote-cli.ts). */
export function checksumScript(url: string, sums: string) {
  return `sums=${quote(sums)}
if command -v curl >/dev/null 2>&1; then curl -fsSL --connect-timeout 15 --max-time 60 "$sums" -o "$stage/SHA256SUMS.txt"; else wget -T 60 -O "$stage/SHA256SUMS.txt" "$sums"; fi
want=$(awk -v name="$(basename ${quote(url)})" '$2 == name || $2 == "*" name { print $1 }' "$stage/SHA256SUMS.txt" | head -n 1)
test -n "$want"
if command -v sha256sum >/dev/null 2>&1; then got=$(sha256sum "$stage/archive.tgz" | cut -d' ' -f1); else got=$(shasum -a 256 "$stage/archive.tgz" | cut -d' ' -f1); fi
test "$got" = "$want"`
}

/** The client-side twin of checksumScript, for the path where this app downloads the archive and streams it to the remote. */
export function verifyArchive(archive: Uint8Array, sums: string, name: string) {
  const want = sums
    .split(/\r?\n/)
    .map((line) => line.trim().split(/\s+/))
    .find(([, file]) => file === name || file === `*${name}`)?.[0]
  const got = createHash("sha256").update(archive).digest("hex")

  if (!want || want.toLowerCase() !== got) throw new Failure({ code: "install", detail: `checksum mismatch for ${name}` })
}

export function archiveUrl(target: string, version: string) {
  if (!/^(linux|darwin)-(x64-baseline|arm64)(-musl)?$/.test(target))
    throw new Failure({ code: "platform", detail: target })

  const checked = requireVersion(version)
  return `${RELEASE_BIN}/${checked}/openrho-cli-${target}.tar.gz`
}

type Source = { type: "download"; url: string } | { type: "archive" }

export function installScript(input: { version: string; directory?: string; source: Source }) {
  const version = requireVersion(input.version)

  // Archives keep each installation's destination isolated and set up no shell PATH.
  return `set -eu
umask 077
destination="$HOME"/${quote(`${input.directory ?? ".opencode/bin"}/opencode`)}
mkdir -p "$(dirname "$destination")"
stage=$(mktemp -d "$(dirname "$destination")/.install-XXXXXX")
trap 'rm -rf "$stage"' EXIT
${stageBinary(input.source)}
chmod 755 "$stage/bin/rho"
${verifyScript('"$stage/bin/rho"', version)}
mv "$stage/bin/rho" "$destination"
`
}

function stageBinary(source: Source) {
  if (source.type === "archive") return 'cat > "$stage/archive.tgz"\ntar -xzf "$stage/archive.tgz" -C "$stage"'

  return `url=${quote(source.url)}
if command -v curl >/dev/null 2>&1; then
  curl -fsSL --connect-timeout 15 --max-time 180 "$url" -o "$stage/archive.tgz"
else
  wget -T 180 -O "$stage/archive.tgz" "$url"
fi
${checksumScript(source.url, source.url.replace(/[^/]*$/, "SHA256SUMS.txt"))}
tar -xzf "$stage/archive.tgz" -C "$stage"`
}

function verifyScript(command: string, version: string) {
  return `test "$(${command} --version | awk '{print $NF}' | sed 's/^v//')" = ${quote(version)}`
}
