# automation

## GET /api/experimental/automation (experimental)

List automations, oldest first.

Parameters:
- `sessionID?: string` Only automations created by this Session.
- `directory?: string` Only automations in the project that owns this directory.

Returns: `{ data: Automation.Info[] }`

## POST /api/experimental/automation (experimental)

Create an automation that sends a prompt, runs a Code Mode program, or runs a shell command at a time, every interval, or on a cron. Creating an MCP event watch requires the automation_create tool in a local session; a session ID over HTTP is not a watch authorization.

Body:
- `sessionID?: string`
- `directory?: string` Where it runs when there is no Session. Defaults to the server user's home folder.
- `name: string` A short label shown in lists.
- `trigger: Automation.Trigger`
- `action: Automation.ActionInput`
- `expires?: string`

Returns: `{ data: Automation.Info }`

## GET /api/experimental/automation/{automationID} (experimental)

Read one automation.

Returns: `{ data: Automation.Info }`

## DELETE /api/experimental/automation/{automationID} (experimental)

Delete an automation.

Returns: nothing

## POST /api/experimental/automation/{automationID}/pause (experimental)

Stop an automation from running until it is resumed.

Returns: `{ data: Automation.Info }`

## POST /api/experimental/automation/{automationID}/stop (experimental)

Pause an automation and stop it at once: a shell command or script running now is killed, and a prompt it admitted that nobody has read is taken back.

Returns: `{ data: Automation.Info }`

## GET /api/experimental/automation/{automationID}/runs (experimental)

The newest runs of an automation with what each spent, and what all of them spent together. A run whose answer is still in progress, or whose Session is gone, has no usage: not known, never nothing.

Parameters:
- `limit?: string` How many of the newest runs to list. Defaults to 50, at most 200.

Returns: `{ data: Automation.Runs }`

## POST /api/experimental/automation/{automationID}/resume (experimental)

Resume a paused automation. A missed `at` runs once; repeating timers resume at their next slot. Event watches request replay from their saved cursor.

Returns: `{ data: Automation.Info }`

## POST /api/experimental/automation/{automationID}/run (experimental)

Run an active timer automation once now. Its schedule stays as it was, so it still runs at its next slot. Event automations run only when their event arrives.

Returns: `{ data: Automation.Info }`

## Types

- `Automation.ActionInput`: `Automation.PromptActionInput | Automation.CodeActionInput | Automation.ShellActionInput` What it does: { type: "prompt", prompt, to? } sends a prompt; { type: "code", code, args? } runs Code Mode; { type: "shell", command } runs a fixed shell command.
- `Automation.CodeActionInput`: `{ type: "code"; code: string; args?: unknown }`
- `Automation.Info`: `{ id, name, projectID, sessionID, directory, trigger, tz, action, expires, status, nextDueAt, runCount, lastRunAt, lastDueAt, lastOutcome, lastOutput, running, state, time }`
- `Automation.PromptActionInput`: `{ type: "prompt"; prompt: string; to?: Automation.Target }`
- `Automation.Run`: `{ run: number; at: number; outcome: "fired" | "late" | "skipped" | "disabled" | "failed" | "expired" | "stopped"; sessionID?: string; usage?: Automation.Usage }`
- `Automation.Runs`: `{ runs: Automation.Run[]; total?: Automation.Usage; unknown: number; earlier: number }`
- `Automation.ShellActionInput`: `{ type: "shell"; command: string }`
- `Automation.Target`: `{ session: string; subagent?: unknown; model?: unknown } | { subagent: string; session?: unknown; model?: string }`
- `Automation.Trigger`: `Automation.Trigger.At | Automation.Trigger.Every | Automation.Trigger.Cron | Automation.Trigger.Event` When it runs: { type: "at", at: "in 20 minutes" | "2026-10-27T09:00" }, { type: "every", every: "1 hour" } or { type: "cron", cron: "0 9 * * 1-5" }, each with an optional tz. Or { type: "event", server, event, args? } for a connected MCP server advertising push delivery.
- `Automation.Trigger.At`: `{ type: "at"; at: string; tz?: string }`
- `Automation.Trigger.Cron`: `{ type: "cron"; cron: string; tz?: string }`
- `Automation.Trigger.Event`: `{ type: "event"; server: string; event: string; args?: Record<string, unknown> }`
- `Automation.Trigger.Every`: `{ type: "every"; every: string; tz?: string }`
- `Automation.Usage`: `{ tokens: TokenUsage.Info; cost: number }`
- `TokenUsage.Info`: `{ input: number; output: number; reasoning: number; cache: { read, write } }`
