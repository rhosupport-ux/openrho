# U01: a broken custom `openrho` theme falls back to the built-in one

**TypeScript.** A custom theme file named `openrho` replaces the built-in `openrho` theme
(`packages/tui/src/theme/index.ts:42-52`), and `openrho` is the theme every failed theme falls back to. When the
custom `openrho` is malformed, that fallback fails too: the `selected` memo rethrows for `openrho`
(`packages/tui/src/context/theme.tsx:298-308`), so the TUI stops. For example, `setCustomThemes({ openrho: { base:
{} } })` makes `parseTheme(allThemes().openrho)` throw `Invalid theme: openrho value is an invalid value`.

**Rust.** `ThemeState` (`crates/ui/src/theme/state.rs`) shows the failed theme's error toast as for any broken
theme, then loads the built-in `openrho` theme and logs `custom theme openrho: <message>; using the built-in
openrho theme`. This holds whether the broken custom `openrho` was selected or was the fallback of another theme
(a broken custom theme, or `system` without a terminal palette).

**Reason.** Defects the TypeScript client shares are fixed in Rust and recorded as deviations. A broken theme file should not stop the client.
