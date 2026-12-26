# System Prompts

Most prompts in this directory override the baseline prompt at `packages/core/src/session/runner/prompt/system.txt` (see `packages/core/src/plugin/optimize.ts`; `anthropic.txt` and `meta.txt` append to it).

The line that says who the model is, the one on reading before an edit, and the sections `# When something is missing`, `# RHOBEAR`, `# Stay current` and `# Safety` stand once, in `packages/core/src/session/runner/prompt/rhobear.txt`. They reach every model: a prompt here that overrides the baseline gets them behind it, so never copy them into one.

When updating high-level harness instructions in `system.txt` or any override prompt here — such as `# Harness` rules, `<system-update>`, `<background-result>`, `${OPENRHO_TOOL_GUIDANCE}`, or `# Working in codebases` — update the other override prompts in this directory too so they stay consistent.
