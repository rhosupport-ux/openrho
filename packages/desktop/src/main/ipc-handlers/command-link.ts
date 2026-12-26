import { homedir } from "node:os"
import { Effect } from "effect"
import { CommandLinkRpcs } from "../../shared/ipc-rpc/command-link"
import { DesktopCli, sharedEngines } from "../service/desktop-cli"
import { updateCommandLink } from "../service/command-link"
import { getUserShell } from "../service/shell-env"
import { COMMAND_LINK_KEY } from "../storage/keys"
import { getStore } from "../storage/store"

/** What the person last asked for, kept so a start does not undo it. */
function remembered() {
  const value = getStore().get(COMMAND_LINK_KEY)

  return { added: value === "added", removed: value === "removed" }
}

const run = (mode: "status" | "start" | "add" | "remove") =>
  Effect.gen(function* () {
    // A development run has no shared engine folder, so there is no command to link and nothing to say.
    const shared = sharedEngines()

    if (!shared) return null

    const cli = yield* DesktopCli.Service
    const resolved = yield* cli.resolve

    if (!resolved.binary) return null

    const memory = remembered()

    const result = yield* updateCommandLink({
      mode,
      platform: process.platform,
      home: homedir(),
      engine: resolved.binary,
      root: shared.root,
      env: process.env,
      added: memory.added,
      removed: memory.removed,
      // Asked again only when About is read: at start the app has just probed the login shell.
      shell: getUserShell(),
    })

    const remember = result.remember

    if (remember)
      yield* Effect.try(() => getStore().set(COMMAND_LINK_KEY, remember)).pipe(
        Effect.catch((error) => Effect.logWarning("could not remember the command choice", { error })),
      )

    return result.status
  })

/** Runs after the window stands, so the command follows the engine without holding up the first paint. */
export const startCommandLink = run("start")

export const commandLinkHandlers = CommandLinkRpcs.toLayer({
  AppCommandLinkStatus: () => run("status"),
  AppAddCommandLink: () => run("add"),
  AppRemoveCommandLink: () => run("remove"),
})
