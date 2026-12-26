# session/interrupt

## POST /api/session/{sessionID}/interrupt

Stop the session's agent if it is running in this server process; interrupted=false means nothing was running. With resume=true it continues with pending steer items, compaction and moves, while queued messages keep waiting.

Parameters:
- `resume?: "true" | "false"` Set to true to resume pending steering input and next-in-line control items after interrupting.
- `think?: "answer" | "less"` Only while the model is thinking, otherwise nothing happens and interrupted=false. answer: stop and answer now with what it has, thinking as little as the model can, for this one answer. less: go on one thinking level lower, and stay there; interrupted=false when there is no lower level.

Returns: `SessionInterruptResponse`

## Types

- `SessionInterruptResponse`: `{ interrupted: boolean }`
