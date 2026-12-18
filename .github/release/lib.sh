# Shared helpers for the release scripts. Sourced, never executed.
#
# These scripts run in sign and publish jobs that hold secrets. They must never execute repository code
# or artifact contents: artifacts are data, and every value that names a destination comes from the
# environment the workflow sets (OPENCODE_VERSION, OPENCODE_CHANNEL, OPENCODE_DRY_RUN, ...).

set -euo pipefail
# Without this, set -e does not apply inside $(...), so a failing command in a function called as
# files=$(upload_files ...) is ignored. macOS /bin/bash is 3.2, which lacks the option.
if [ "${BASH_VERSINFO[0]}" -gt 4 ] || { [ "${BASH_VERSINFO[0]}" = 4 ] && [ "${BASH_VERSINFO[1]}" -ge 4 ]; }; then
  shopt -s inherit_errexit
fi

# shellcheck disable=SC2034 # used by the scripts that source this file
release_dir=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)

die() {
  echo "::error::$*" >&2
  exit 1
}

dry_run() {
  [ "${OPENCODE_DRY_RUN:-false}" = true ]
}

stage_account() {
  case "$1" in
    dev) echo d8e944f537ceef3f06a5bd3aec1d7a53 ;;
    production) echo 15d29c8639fd3733b1b5486a2acfd968 ;;
    *) die "Unknown Cloudflare stage: $1" ;;
  esac
}

sha256() {
  if command -v sha256sum > /dev/null; then sha256sum "$@"; else shasum -a 256 "$@"; fi
}

# Windows runners pass D:\a\_temp style paths; Git Bash tools want /d/a/_temp.
posix() {
  if command -v cygpath > /dev/null; then cygpath -u "$1"; else printf '%s' "$1"; fi
}

size() {
  wc -c < "$1" | tr -d ' '
}

# OpenRho never publishes to OpenCode's servers (a hard fork: no OpenCode bucket, update feed or tap). Its releases are
# uploaded to models.rhobear.ai by rhobear-operations releases/upload-build.sh after the openrho-desktop-build run, so the
# helpers that used to push to OpenCode stop here instead of reaching a server we do not own.
no_upstream_publish() {
  die "$1: OpenRho does not publish to OpenCode's servers; releases go through rhobear-operations releases/upload-build.sh"
}

# Where this version's files are published: release_base. OPENRHO_RELEASE_BASE has no default on purpose.
release_base() {
  [ -n "${OPENRHO_RELEASE_BASE:-}" ] || die "Set OPENRHO_RELEASE_BASE to our release host (https://models.rhobear.ai/releases)"
  printf '%s/bin/%s' "${OPENRHO_RELEASE_BASE%/}" "$OPENCODE_VERSION"
}

# Prints the update-server file map for the files named. Dry runs only; a real upload stops, see no_upstream_publish.
upload_files() {
  local base
  base=$(release_base)
  for file in "$@"; do
    test -s "$file" || die "Missing release file: $file"
    local name
    name=$(basename "$file")
    if dry_run; then
      echo "dry-run upload: bin/$OPENCODE_VERSION/$name" >&2
    else
      no_upstream_publish "upload $name"
    fi
    jq -n --arg name "$name" --arg url "$base/$name" \
      --arg sha256 "$(sha256 "$file" | cut -c1-64)" --argjson size "$(size "$file")" \
      '{($name): {url: $url, sha256: $sha256, size: $size}}'
  done | jq -s 'add'
}

upload_file() {
  no_upstream_publish "upload ${2:-$1}"
}

r2_credentials() {
  no_upstream_publish "storage credentials"
}

# Prints the registration body for one artifact: publish_update <name> <distribution> <metadata json>. Dry runs only.
publish_update() {
  local body
  body=$(jq -n --arg channel "$OPENCODE_CHANNEL" --arg version "$OPENCODE_VERSION" --arg name "$1" --arg distribution "$2" \
    --argjson metadata "$3" '{channel: $channel, name: $name, distribution: $distribution, version: $version, metadata: $metadata}')
  echo "$body" | jq .
  if dry_run; then return; fi
  no_upstream_publish "update registration for $1"
}

# Clones a repository, lets a render script fill it, then commits and pushes any change:
# push_git <clone url> <commit message> <render script> [args...]. Dry runs render into an empty directory.
push_git() {
  local url=$1 message=$2 dir
  shift 2
  dir=$(mktemp -d)
  if ! dry_run; then git clone -q "$url" "$dir"; fi
  "$@" "$dir"
  if dry_run; then return; fi
  git -C "$dir" add -A
  if git -C "$dir" diff --cached --quiet; then return; fi
  git -C "$dir" -c user.name="github-actions[bot]" -c user.email="41898282+github-actions[bot]@users.noreply.github.com" \
    commit -q -m "$message"
  git -C "$dir" push -q origin HEAD:master
}
