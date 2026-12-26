#!/bin/sh
# Runs openrho-native against the elected openrho background service, as the root `dev:live` does for the
# TypeScript TUI: the dev storage channel, the service's URL, and its private password.
#
# Usage: script/live.sh [openrho-native arguments...]
set -eu

rs=$(cd "$(dirname "$0")/.." && pwd)
server=$(openrho service status)
OPENRHO_PASSWORD=$(openrho service get password)
OPENRHO_TUI_CHANNEL=dev
export OPENRHO_PASSWORD OPENRHO_TUI_CHANNEL
# Builds from the workspace so cargo reads .cargo/config.toml, then runs in the caller's directory.
(cd "$rs" && cargo build --quiet --bin openrho-native)
exec "$rs/target/debug/openrho-native" "$@" --server "$server"
