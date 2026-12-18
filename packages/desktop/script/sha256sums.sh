#!/usr/bin/env bash
# Writes <dir>/SHA256SUMS.txt for every regular file directly in <dir>, then checks it.
# Names are passed NUL-separated, so spaces and quotes stay whole; an empty folder is an error.
set -euo pipefail
dir=${1:?usage: sha256sums.sh <dir>}
cd "$dir"
if command -v sha256sum >/dev/null; then sum=(sha256sum); else sum=(shasum -a 256); fi
files=()
while IFS= read -r -d '' f; do files+=("${f#./}"); done < <(find . -maxdepth 1 -type f ! -name SHA256SUMS.txt -print0 | LC_ALL=C sort -z)
if [ "${#files[@]}" -eq 0 ]; then
  echo "sha256sums: no files to hash in $dir" >&2
  exit 1
fi
rm -f SHA256SUMS.txt
"${sum[@]}" -- "${files[@]}" > SHA256SUMS.txt
"${sum[@]}" -c SHA256SUMS.txt > /dev/null
test "$(wc -l < SHA256SUMS.txt | tr -d ' ')" -eq "${#files[@]}"
