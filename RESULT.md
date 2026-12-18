# rho#3 Subscribe lifecycle regression — K-release-rho3-r3

Requested starting head: `8063c0a5eb5e3e5b4773eb9bcaa4e21debef62c3` on `rho/house-cli`.

Integrated current `main`: `0c21820b5c0515fed610919b6626eff6374a87c2`.

Merge commit: `5196904e777d239f5862ef5ea5aa957ddeae126d`.

Code and regression-test head: `624289cd30511d25db0a4c66d1cce7e097dc77da`.

## Diagnosis and fix

The named Subscribe test passed once at the requested head and once after merging current `main`. Its required same-process repetition exposed the lifecycle failure: before the fix, `--rerun-each 10` produced 1 pass and 9 failures. The stalled second instance already had `Refactor the parser` in its composer. The free-limit handler therefore took its existing non-empty-composer guard, preserved that draft, and did not open Subscribe.

Prompt drafts are intentionally process-global across composer remounts. This fixture creates repeated independent TUI instances with the same session id, so it must consume the previous fixture's stashed draft before starting. The change adds the existing `takeDraft(session.id)` cleanup to the named test. No production behavior, assertion, timeout, or wait budget changed.

Reuse ladder: no production code was needed; the repository already provides `takeDraft` in `packages/tui/src/component/prompt/draft-stash.ts`, and neighboring TUI tests (`session-interrupt-rearm.test.tsx`, `session-interrupt-undo.test.tsx`, `session-redo-prompt.test.tsx`, and others) already use it for this exact process-local fixture lifecycle. The standard map-backed helper is sufficient, so no package, SDK, infrastructure, or paid inference was added.

## Evidence

All commands ran on the Linux build host with Bun 1.4.4 from `packages/tui` unless noted.

Before the fix, at the merged tree:

```sh
bun test --timeout 30000 test/app-lifecycle.test.tsx --test-name-pattern "free usage limit Subscribe handles mid-auth/mid-sync Escape, sync failure, already-connected accounts, and Don't show again across restart" --rerun-each 10
```

Result: 1 pass, 9 fail, 370 filtered out. Every failure after the first was the named test waiting for `Free limit reached`; the frame showed the stale composer draft and no dialog.

After the fix, the identical command: 10 pass, 0 fail, 370 filtered out, 190 assertions.

Named test at original requested head, single run: 1 pass, 0 fail, 37 filtered out, 19 assertions.

Named test after current `main` merge, single run: 1 pass, 0 fail, 37 filtered out, 19 assertions.

Five additional named-test runs in fresh Bun processes: 5 pass, 0 fail.

Neighboring TUI suites:

```sh
bun test --timeout 30000 test/app-lifecycle.test.tsx test/usage-limits.test.tsx test/session-interrupt-rearm.test.tsx test/session-interrupt-undo.test.tsx test/session-redo-prompt.test.tsx test/prompt/draft-stash.test.ts test/component/dialog-model.test.tsx
```

Result: 59 pass, 0 fail, 282 assertions across 7 files.

TypeScript and lint:

- `bun run typecheck:tsc` from `packages/tui` (`tsc -b`): exit 0.
- `bun run typecheck` from repository root: 40 successful, 40 total, 0 cached; exit 0.
- `bun run lint` from repository root: exit 0; 452 pre-existing warnings, 0 errors across 7,841 files.
- `git diff --check`: clean.

The final branch head is the documentation commit containing this report; its exact SHA is reported in the PR and board completion records.
