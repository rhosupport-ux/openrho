export * as RhoRemote from "./rho-remote"

import { systemVault } from "@opencode/core/rho/credential-vault"
import { startRemoteControl } from "@opencode/core/rho/remote"
import { rhoHome } from "@opencode/core/rho/session"
import { Effect } from "effect"

/**
 * Keeps this computer reachable from the person's phone while the server runs (core/rho/remote.ts): one outbound
 * socket to the RHOBEAR relay when signed in and remote control is on. `target` is this server's loopback address.
 */
export const run = (input: { target: string; password: string; version: string }) =>
  Effect.acquireRelease(
    Effect.sync(() => {
      const home = rhoHome()
      return startRemoteControl({
        home,
        vault: systemVault({ home }),
        target: input.target,
        password: input.password,
        version: input.version,
        log: (message) => Effect.runFork(Effect.logInfo(message).pipe(Effect.annotateLogs({ role: "remote-control" }))),
      })
    }),
    (remote) => Effect.promise(() => remote.stop()),
  )
