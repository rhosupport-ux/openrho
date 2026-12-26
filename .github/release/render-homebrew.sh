#!/usr/bin/env bash
# render-homebrew.sh <sign-macos dir> <build-archives dir> <tap dir>: writes Formula openrho-v2.rb with the
# hashes of the signed macOS and the Linux archives.
. "$(dirname "$0")/lib.sh"

macos=$1 archives=$2 tap=$3
sum() { sha256 "$1" | cut -c1-64; }
base=$(release_base)
cat > "$tap/openrho-v2.rb" <<FORMULA
# typed: false
# frozen_string_literal: true

class OpenrhoV2 < Formula
  desc "OpenRho V2 - the AI coding agent for the terminal"
  homepage "https://rhobear.ai/openrho"
  version "$OPENRHO_VERSION"
  license "MIT"

  depends_on "ripgrep"
  conflicts_with "openrho", because: "both install an openrho binary"

  on_macos do
    if Hardware::CPU.arm?
      url "$base/openrho-darwin-arm64.zip"
      sha256 "$(sum "$macos/openrho-darwin-arm64.zip")"
    else
      url "$base/openrho-darwin-x64-baseline.zip"
      sha256 "$(sum "$macos/openrho-darwin-x64-baseline.zip")"
    end
  end

  on_linux do
    if Hardware::CPU.arm?
      url "$base/openrho-linux-arm64.tar.gz"
      sha256 "$(sum "$archives/openrho-linux-arm64.tar.gz")"
    else
      url "$base/openrho-linux-x64-baseline.tar.gz"
      sha256 "$(sum "$archives/openrho-linux-x64-baseline.tar.gz")"
    end
  end

  def install
    bin.install "openrho"
  end
end
FORMULA
cat "$tap/openrho-v2.rb"
