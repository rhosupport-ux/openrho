#!/usr/bin/env bash
# publish-homebrew.sh <sign-macos dir> <build-archives dir>: we have no Homebrew tap, so this stops.
. "$(dirname "$0")/lib.sh"

no_upstream_publish "homebrew"
