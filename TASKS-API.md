# Background tasks and automations API

These routes are in the server's `experimental` API group. They may change without compatibility guarantees. All times are milliseconds since the Unix epoch unless a field is explicitly a date/time string. Automation access can be disabled by directory configuration; a disabled route returns `403 ForbiddenError`.

The examples use `http://localhost:4096`. Add the server's normal authentication header when authentication is enabled.

## Background jobs

### Job fields

Every job has:

- `id`: stable job ID.
- `sessionID`: owning chat session.
- `status`: `running`, `completed`, `error`, or `cancelled`.
- `title` (optional): the agent's plain-language description.
- `output` (optional): final standard output or result, when available.
- `error` (optional): final failure detail, when available.
- `time.started`: start time.
- `time.completed` (optional): terminal time.

The `kind` discriminates these additional fields:

| Kind       | Additional fields                        |
| ---------- | ---------------------------------------- |
| `shell`    | `shellID`, `command`                     |
| `subagent` | `childSessionID`, `agent`, `description` |
| `image`    | `path`, `model`                          |
| `video`    | `path`                                   |
| `codemode` | none                                     |

`output` and `error` are additive optional response fields; existing response fields are unchanged. A completed job remains in the list only until its completion notice is consumed. Poll or retain a result when the client needs a longer-lived history.

### List jobs

```http
GET /api/experimental/job
```

Optional query parameters:

- `sessionID=ses_...`: only jobs owned by this session.
- `descendants=true`: with `sessionID`, include jobs in child and nested helper sessions. Defaults to `false`.
- `kind=shell|subagent|image|video|codemode`: only one kind.
- `status=running|completed|error|cancelled`: only one status.

Example:

```sh
curl 'http://localhost:4096/api/experimental/job?sessionID=ses_build&descendants=true&status=running'
```

```json
{
  "data": [
    {
      "kind": "shell",
      "id": "job_build",
      "sessionID": "ses_build",
      "status": "running",
      "title": "Build the release and report failures",
      "time": { "started": 1787041200000 },
      "shellID": "sh_build",
      "command": "bun run build"
    }
  ]
}
```

A terminal response can include the result directly:

```json
{
  "kind": "shell",
  "id": "job_build",
  "sessionID": "ses_build",
  "status": "completed",
  "title": "Build the release and report failures",
  "output": "Build passed\n",
  "time": { "started": 1787041200000, "completed": 1787041260000 },
  "shellID": "sh_build",
  "command": "bun run build"
}
```

An unknown `sessionID` returns `404 SessionNotFoundError`.

### Watch job updates

Subscribe to the server-sent event stream and handle `experimental.job.updated`:

```http
GET /api/event
```

The route is `/api/event`; the job's event type carries the `experimental` name. To subscribe only to job updates:

```sh
curl -N 'http://localhost:4096/api/event?types=experimental.job.updated'
```

Example event data:

```json
{
  "id": "evt_01...",
  "created": 1787041260000,
  "type": "experimental.job.updated",
  "data": {
    "info": {
      "kind": "shell",
      "id": "job_build",
      "sessionID": "ses_build",
      "status": "completed",
      "output": "Build passed\n",
      "time": { "started": 1787041200000, "completed": 1787041260000 },
      "shellID": "sh_build",
      "command": "bun run build"
    }
  }
}
```

The stream is volatile: events during a disconnect are missed. Re-list jobs after reconnecting. Use the event as an invalidation signal or apply its complete `data.info` snapshot.

### Stop a job

```http
POST /api/experimental/job/:id/cancel
```

```sh
curl -X POST 'http://localhost:4096/api/experimental/job/job_build/cancel'
```

Success is `204 No Content`. Cancelling a job that already finished does nothing. Cancellation interrupts the work; a helper's owning chat may still need to recover from the missing result.

### Read live shell output

A shell job's `shellID` addresses the retained, combined stdout/stderr stream:

```http
GET /api/shell/:id/output?location[directory]=/work/site&cursor=0&limit=65536
```

```sh
curl 'http://localhost:4096/api/shell/sh_build/output?location%5Bdirectory%5D=%2Fwork%2Fsite&cursor=0&limit=65536'
```

```json
{
  "location": {
    "directory": "/work/site",
    "project": { "id": "prj_site", "directory": "/work/site", "canonical": "/work/site" }
  },
  "data": {
    "output": "Building...\n",
    "cursor": 12,
    "size": 12,
    "truncated": false
  }
}
```

- `cursor` is an absolute byte offset and defaults to `0`.
- `limit` is a maximum byte count and defaults to `65536`.
- Pass the returned `cursor` on the next request. More bytes are available while `cursor < size`.
- `location[directory]` selects the shell's server location when the server requires it.
- An unknown or removed shell returns `404 ShellNotFoundError`.

For a live view, poll output about once per second and append new pages. Once the job is terminal, its job-level `output` or `error` may be sufficient and avoids a separate shell request.

## Automations

### Automation fields

Every automation response contains:

- `id`: `aut_...` ID.
- `name`: short display label.
- `projectID`, `directory`: owning project and working directory.
- `sessionID` (optional): chat that created it. Deleting that chat does not delete the automation.
- `trigger`: one trigger object described below.
- `tz`: resolved IANA time zone.
- `action`: one action object described below.
- `expires` (optional): terminal expiry time.
- `status`: `active`, `paused`, or `done`.
- `nextDueAt` (optional): next scheduled run.
- `runCount`: completed run count.
- `lastRunAt`, `lastOutcome`, `lastOutput` (optional): most recent result. Outcomes are `fired`, `late`, `skipped`, `disabled`, `failed`, or `expired`.
- `running` (optional): true while a shell or code run is in progress on the answering server. Prompt runs only enqueue work.
- `state` (optional): JSON state retained by a Code Mode action.
- `time.created`, `time.updated`: creation and update times.

Triggers:

```json
{ "type": "at", "at": "in 20 minutes", "tz": "America/Los_Angeles" }
{ "type": "at", "at": "2026-12-24T09:00", "tz": "America/Los_Angeles" }
{ "type": "every", "every": "30 minutes", "tz": "America/Los_Angeles" }
{ "type": "cron", "cron": "0 7 * * *", "tz": "America/Los_Angeles" }
{ "type": "event", "server": "github", "event": "push", "args": { "branch": "main" } }
```

`at` accepts an instant with an offset, a wall-clock time in `tz`, or a relative expression such as `in 10 minutes`. `every` accepts a duration such as `90 seconds`, `5 minutes`, or `2 hours`. Event watches require the in-session `automation_create` tool and a connected MCP server that advertises push delivery; an HTTP `sessionID` alone does not authorize creating one.

Actions:

```json
{ "type": "prompt", "prompt": "Summarize overnight failures", "to": { "session": "ses_build" } }
{ "type": "prompt", "prompt": "Review the release", "to": { "subagent": "explore", "model": "provider/model" } }
{ "type": "shell", "command": "bun run build" }
{ "type": "code", "code": "return { done: true }", "args": { "source": "morning-check" } }
```

For a prompt, `to` defaults to the creating session. Use either `{ "session": "ses_..." }` or `{ "subagent": "agent", "model": "provider/model#variant" }`, not both. Code Mode runs confined JavaScript without model calls or `fetch`; statically called tools are authorized at creation. A code result may retain `state`, set `done`, and send at most one prompt.

### Create an automation

```http
POST /api/experimental/automation
Content-Type: application/json
```

```sh
curl -X POST 'http://localhost:4096/api/experimental/automation' \
  -H 'Content-Type: application/json' \
  --data '{
    "sessionID": "ses_build",
    "name": "Morning build summary",
    "trigger": { "type": "cron", "cron": "0 7 * * *", "tz": "America/Los_Angeles" },
    "action": {
      "type": "prompt",
      "prompt": "Summarize the overnight build results",
      "to": { "session": "ses_build" }
    },
    "expires": "2027-01-31T09:00"
  }'
```

`sessionID` supplies the directory, default prompt recipient, and authority for code or child actions. Without it, `directory` selects where the automation runs and defaults to the server user's home folder.

Example `200` response:

```json
{
  "data": {
    "id": "aut_morning",
    "name": "Morning build summary",
    "projectID": "prj_site",
    "sessionID": "ses_build",
    "directory": "/work/site",
    "trigger": { "type": "cron", "cron": "0 7 * * *", "tz": "America/Los_Angeles" },
    "tz": "America/Los_Angeles",
    "action": {
      "type": "prompt",
      "prompt": "Summarize the overnight build results",
      "to": { "session": "ses_build" }
    },
    "expires": 1798333200000,
    "status": "active",
    "nextDueAt": 1787122800000,
    "runCount": 0,
    "time": { "created": 1787041260000, "updated": 1787041260000 }
  }
}
```

Invalid schedules or actions return `400 InvalidRequestError`; unknown sessions return `404 SessionNotFoundError`; disabled or unauthorized actions return `403 ForbiddenError`.

### List automations

```http
GET /api/experimental/automation
```

Optional query parameters are `sessionID=ses_...` (created by that chat) and `directory=/work/site` (the project owning that directory). Results are oldest first.

```sh
curl 'http://localhost:4096/api/experimental/automation?directory=%2Fwork%2Fsite'
```

```json
{
  "data": [
    {
      "id": "aut_morning",
      "name": "Morning build summary",
      "projectID": "prj_site",
      "sessionID": "ses_build",
      "directory": "/work/site",
      "trigger": { "type": "cron", "cron": "0 7 * * *", "tz": "America/Los_Angeles" },
      "tz": "America/Los_Angeles",
      "action": {
        "type": "prompt",
        "prompt": "Summarize the overnight build results",
        "to": { "session": "ses_build" }
      },
      "status": "active",
      "nextDueAt": 1787122800000,
      "runCount": 3,
      "lastRunAt": 1787036400000,
      "lastOutcome": "fired",
      "lastOutput": "Prompt sent to ses_build",
      "time": { "created": 1787041260000, "updated": 1787041260000 }
    }
  ]
}
```

### Get one automation

```http
GET /api/experimental/automation/:automationID
```

```sh
curl 'http://localhost:4096/api/experimental/automation/aut_morning'
```

The response is the same `{ "data": AutomationInfo }` envelope as create. An unknown ID returns `404 AutomationNotFoundError`.

### Pause

```http
POST /api/experimental/automation/:automationID/pause
```

```sh
curl -X POST 'http://localhost:4096/api/experimental/automation/aut_morning/pause'
```

Success returns the updated automation with `status: "paused"`. Pausing prevents scheduled runs until resume.

### Resume

```http
POST /api/experimental/automation/:automationID/resume
```

```sh
curl -X POST 'http://localhost:4096/api/experimental/automation/aut_morning/resume'
```

Success returns the updated automation with `status: "active"`. A missed one-time run executes once. Repeating timers continue at their next slot; missed repeats are not replayed. Event watches request replay from their saved cursor. This also describes sleep: the computer must wake before work can execute.

### Run now

```http
POST /api/experimental/automation/:automationID/run
```

```sh
curl -X POST 'http://localhost:4096/api/experimental/automation/aut_morning/run'
```

Success returns the automation. An active timer runs once immediately without changing its schedule or next regular slot. Event automations run only when their event arrives; requesting one returns `400 InvalidRequestError`.

### Delete

```http
DELETE /api/experimental/automation/:automationID
```

```sh
curl -X DELETE 'http://localhost:4096/api/experimental/automation/aut_morning'
```

Success is `204 No Content`. Deleting an automation does not delete its creating chat or prior chat messages.

## Keeping work running and run history

The API does not install or control an operating-system service, prevent sleep, or keep a computer powered on. The desktop's **Keep It Running** control is therefore disabled until such a service exists. A future implementation needs a service that starts OpenRho at login or boot, plus power-management integration; scheduling API calls alone cannot provide this guarantee.

`AutomationInfo` retains the latest `lastRunAt`, `lastOutcome`, and `lastOutput`, but not a run-history list, per-run model token usage, or cost. The timer detail can honestly show the latest result only. Clients must not infer a price from `runCount`; a future run-history API needs an entry per run with its result and measured usage or cost.
