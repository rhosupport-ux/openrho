import { Effect } from "effect"
import { EOL } from "node:os"
import { Commands } from "../../../commands"
import { Runtime } from "../../../../framework/runtime"
import { ServerConnection } from "../../../../services/server-connection"
import { harnessAPI } from "./api"
import { relativeTime } from "./shared"

export default Runtime.handler(
  Commands.commands.session.commands.harness.commands.import,
  Effect.fn("cli.session.harness.import")(function* (input) {
    const ids = input.id
    if (!input.all && ids.length === 0) {
      yield* Effect.fail(new Error("Nothing to import: pass --all or at least one --id (see 'rho session harness list')"))
      return
    }
    const server = yield* ServerConnection.resolve()
    const api = harnessAPI(server.endpoint)
    const report = yield* Effect.tryPromise({
      try: () => api.import_(input.all ? {} : { ids }),
      catch: (cause) =>
        new Error(`Failed to import: ${cause instanceof Error ? cause.message : String(cause)}`),
    })
    for (const entry of report.imported) {
      const source = entry.source
      process.stdout.write(
        [
          `Imported ${source.harness} session ${entry.sessionID}`,
          source.title === undefined ? undefined : source.title,
          relativeTime(source.updatedAt, Date.now()),
        ]
          .filter((part) => part !== undefined)
          .join("  ") + EOL,
      )
    }
    for (const entry of report.skipped) {
      process.stdout.write(`Already imported: ${entry.source.harness} ${entry.source.externalID}${EOL}`)
    }
    for (const entry of report.failed) {
      process.stderr.write(`Failed: ${entry.source.harness} ${entry.source.externalID}: ${entry.error}${EOL}`)
    }
    if (report.failed.length > 0) {
      process.exitCode = 1
      return
    }
    // Importing counts as answering the first-run offer only after all requested imports succeeded.
    yield* Effect.tryPromise({
      try: () => api.settle("imported"),
      catch: (cause) => new Error(`Imported sessions, but failed to record the offer: ${cause instanceof Error ? cause.message : String(cause)}`),
    })
  }),
)
