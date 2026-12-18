# rho

rho is the RHOBEAR terminal agent: a thin fork of [OpenCode](https://github.com/anomalyco/opencode) (MIT). `main`
starts at OpenCode v2.5.1 with its full history; rho's changes sit on top as small, marked patches so each OpenCode
release merges in cleanly. The table below lists every file rho changes; `git diff main` shows the lines.

The plan, and the reasons for forking rather than writing our own terminal UI: `l0/plans/rho-cli.md` on the build box.

## What rho changes (PR 1)

| Change | Where |
| --- | --- |
| The name people type and see is `rho`, from one constant | `packages/util/src/brand.ts` |
| Own folders (`~/.config/rho`, `~/.local/share/rho`, ...), so rho never reads or writes OpenCode's | `packages/util/src/global.ts` |
| The binary is `rho` | `packages/cli/script/build.ts` |
| Own service ports (0xc0e1, local builds 0xc0e2), so rho and OpenCode run side by side | `packages/cli/src/services/service-config.ts` |
| The `rho` wordmark | `packages/tui/src/logo.ts`, `component/logo.tsx`, `util/presentation.ts` |
| The RHOBEAR theme (rhobear-design tokens, light and night; made by `script/rho/make-theme.py`), and the default | `packages/tui/src/theme/assets/v2/rhobear.json`, `theme/index.ts`, `context/theme.tsx`, `mini/theme.ts` |
| No update checks or `upgrade` until rho has its own release feed (a build switch; source runs keep OpenCode's) | `packages/cli/src/version.ts`, `services/updater.ts`, `commands/handlers/upgrade.ts` |
| First run writes a starting config into rho's folder: OpenCode's own provider (free models, Console, Go offer) off | `packages/cli/src/rho-defaults.ts`, `src/index.ts` |
| Commands shown on exit, in the mini splash and in the model error say `rho` | `util/presentation.ts`, `mini/splash.ts`, `util/error.ts` |

Still OpenCode's, on purpose for now: the model catalog (models.dev), the OAuth client details used when a third-party
MCP server asks rho to sign in, and the npm package scripts (`script/pack.ts`). Other messages that name `opencode`
(about 130, mostly in rare errors and help text) change in later PRs.

## Build

```sh
bun install --frozen-lockfile
cd packages/cli
OPENCODE_VERSION=2.5.1-rho.1 bun run script/build.ts --single --skip-web-ui                    # this machine
OPENCODE_VERSION=2.5.1-rho.1 OPENCODE_TARGET=windows-x64 bun run script/build.ts --skip-web-ui  # one target
```

The binary lands in `packages/cli/dist/cli-<os>-<arch>/bin/rho`.

## Merging a new OpenCode release

```sh
git fetch upstream --tags
git merge v<version>       # conflicts can only land in the files listed above
```
