<!--
  Built-in skill. Name and description are registered in code at
  packages/core/src/plugin/skill.ts. The body below becomes the skill's
  content.
-->

# Report an OpenRho Problem

Use this skill when the user wants to report an OpenRho bug or problem. Your job
is to turn the user's problem into a useful support report with standard
diagnostics plus the context needed to reproduce and resolve it. Reports go to
RHOBEAR support, at <https://rhobear.ai/support> or support@rhobear.ai. Never
open an issue or post anywhere else.

## Workflow

1. Check that it is a bug. Read the documentation at <https://rhobear.ai/docs>
   for the area. If OpenRho works as documented, tell the user instead of
   writing a report.
2. Collect the standard diagnostics below. If the user is not on the latest
   version, ask them to update and check whether it still happens.
3. Ask only for missing details that are necessary to reproduce or understand
   impact.
4. Draft the report in the standard format below.
5. Show the user the title and body. They send it themselves: by email to
   support@rhobear.ai, or through <https://rhobear.ai/support>. Offer to copy it
   to their clipboard or save it to a file.

Do not send anything on the user's behalf. Do not open issues or comments on
any code-hosting site.

## Standard Diagnostics

The runtime diagnostics snapshot at the end of this skill already has most of
these values. Use them, and only run commands for values it marks unavailable or
that the user says differ, for example when the bug is in another install.

Collect these values when possible:

- OpenRho version: run `rho --version`.
- Client: the TUI, the desktop app, `rho run`, the web app, or a server
  started with `rho serve`.
- Model and provider: the provider and model ID in use when the problem
  happened, if the problem involves a model.
- Operating system: run `uname -a` on Unix-like systems, or `ver` on Windows.
- Terminal: inspect `$TERM`, `$TERM_PROGRAM`, `$COLORTERM`, and any obvious
  terminal app context the user provides.
- Shell: inspect `$SHELL` on Unix-like systems, or `%COMSPEC%`/`$ComSpec` on
  Windows when relevant.
- Install/channel context: include whether this appears to be local, dev, beta,
  or release if the version output or environment reveals it.
- Active plugins: the snapshot lists plugins from the OpenRho config only. Also
  check `plugins` in `~/.config/rho/cli.json` for terminal plugins, and
  local plugin files under `.openrho/plugins/` (or the older `.openrho/plugins/`). Record
  plugin names and versions, and note if plugin status could not be determined.

If a diagnostic command fails, include `Unavailable` with the reason instead of
guessing.

## Logs

OpenRho writes logs to `openrho.log` in the log directory named in the
snapshot, or `openrho-<channel>.log` for builds run from source. Find the
lines around the failure, such as the error and the few lines before it, and
include only those, at most about 40 lines. Never attach a whole log file.

## User-Specific Context

Capture the details that make the issue actionable:

- What the user was trying to do.
- What happened.
- What the user expected to happen.
- Reproduction steps, ideally minimal and numbered.
- Relevant logs, stack traces, screenshots, terminal output, or config snippets.
- Whether the issue is reproducible consistently, intermittently, or only once.
- Recent changes that may be related, such as updating OpenRho, changing
  config, installing a plugin, changing terminal, or switching workspace.
- Workarounds tried and whether they helped.

Include only what helps someone reproduce or fix the bug. Support reports are read by people. Redact tokens, API keys, authorization headers, private URLs, usernames in paths,
and project-specific confidential data unless the user explicitly says it is
safe. Do not include prompts, conversation text, or file contents unless they are
needed to reproduce the bug and the user agrees.

## Report Format

Use this exact structure:

```markdown
## Summary

<!-- One or two sentences describing the bug and impact. -->

## Environment

- OpenRho version: <!-- value or Unavailable: reason -->
- Client: <!-- TUI, desktop, run, web, or serve -->
- Model and provider: <!-- provider/model, or Not relevant -->
- OS: <!-- value or Unavailable: reason -->
- Terminal: <!-- value or Unavailable: reason -->
- Shell: <!-- value or Unavailable: reason -->
- Install/channel: <!-- value or Unavailable: reason -->
- Active plugins: <!-- list, none found, or Unavailable: reason -->

## Reproduction

1. <!-- step -->
2. <!-- step -->
3. <!-- step -->

## Expected Behavior

<!-- What should have happened. -->

## Actual Behavior

<!-- What happened instead. Include exact errors when available. -->

## Additional Context

<!-- Log excerpt, config snippets, screenshots, frequency, workarounds, related issues. -->
```

Keep the title short and searchable. Prefer the form:

```text
<area>: <specific failure or symptom>
```

Examples: `tui: skills dialog crashes outside location provider`,
`cli: local service config writes release filename`.
