# D01: `upgrade` upgrades nothing

TypeScript: `openrho upgrade` (alias `update`) updates the TypeScript CLI it is.

Rust: `openrho-native upgrade` never delegates and upgrades nothing (`crates/cli/src/commands/upgrade.rs`). Its
flags (`--method`, the version argument) parse as in TS, with TS's errors (P-CLI `D.1/upgrade-bad-method`). Past
them, it prints one message on stderr and exits 1. A release build says to download the newest `cli-rs-v` release
from GitHub and replace the whole folder, `openrho-native` and the `openrho` beside it, which were tested together.
A source build (version `local`) says to rebuild it. Both end by saying that `openrho upgrade` updates a
separate TypeScript install, not this one.

An `openrho` on `PATH` or named by `OPENRHO_TS_BIN` is a separate TypeScript install, and `upgrade` never runs it.
Those lookups only find the binary that starts a server and runs the other delegated commands (D.1).

After the folder is replaced, the background service may still run an older `openrho`. The next `openrho-native`
(TUI) or `openrho-native mini` restarts it on the new one, as TS's client does after `openrho upgrade`
(`S03-never-replace`).

Reason: the user decided (native-upgrade, after U8 of dx-fresh) that `openrho-native upgrade` must not upgrade
something else. Delegating to an `openrho` on `PATH` or in `OPENRHO_TS_BIN` would update a separate install. The
bundled `openrho` cannot do it either: its updater does not recognise a folder unpacked from a release archive, and
it knows only OpenRho's own releases. The D.2 update flow replaces this.