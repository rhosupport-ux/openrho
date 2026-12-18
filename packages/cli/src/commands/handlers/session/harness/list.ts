import { Effect } from "effect"
import { EOL } from "node:os"
import { Commands } from "../../../commands"
import { Runtime } from "../../../../framework/runtime"
import { ServerConnection } from "../../../../services/server-connection"
import { harnessAPI } from "./api"
import { formatList } from "./shared"

export default Runtime.handler(
  Commands.commands.session.commands.harness.commands.list,
  Effect.fn("cli.session.harness.list")(function* (input) {
    const server = yield* ServerConnection.resolve()
    const api = harnessAPI(server.endpoint)
    const scan = yield* Effect.tryPromise({
      try: () => api.scan(),
      catch: (cause) =>
        new Error(`Failed to scan for other harnesses' sessions: ${cause instanceof Error ? cause.message : String(cause)}`),
    })
    if (input.format === "json") {
      process.stdout.write(JSON.stringify(scan.sessions, null, 2) + EOL)
      return
    }
    if (scan.sessions.length === 0) {
      process.stderr.write(`No sessions found from Claude Code or Codex${EOL}`)
      return
    }
    process.stdout.write(formatList(scan.sessions, Date.now()))
    if (scan.offer.pending) {
      process.stderr.write(`The first-run offer is still pending; import with 'rho session harness import --all'${EOL}`)
    }
  }),
)
