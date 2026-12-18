#!/bin/bash
# Prints the env lines that make an OpenRho build a prod release, or nothing for a dev preview. Read from the
# environment: GITHUB_REF (the full ref, so a branch named v1.2.3 is not a tag) and INPUT_VERSION (workflow_dispatch).
# A release is a v* tag (refs/tags/vX.Y.Z), a push to ci/openrho-release-X.Y.Z (a test release, never published) or a
# dispatched version. `case` is case-sensitive, as the signing gate is: V1.2.3 is not a release tag.
set -euo pipefail
v=${INPUT_VERSION:-}
case "${GITHUB_REF:-}" in
  refs/tags/v*) v=${GITHUB_REF#refs/tags/v} ;;
  refs/heads/ci/openrho-release-*) v=${GITHUB_REF#refs/heads/ci/openrho-release-} ;;
esac
[ -n "$v" ] || exit 0
[[ "$v" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo "version must be X.Y.Z, got $v" >&2; exit 1; }
echo "OPENCODE_VERSION=$v"
echo "OPENCODE_CHANNEL=latest"
