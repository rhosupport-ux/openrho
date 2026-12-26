export * as RhoRemote from "./rho-remote"

import { systemVault } from "@openrho/core/rho/credential-vault"
import { doorOf } from "@openrho/core/rho/key-door"
import { noteOldWay, readRemoteSetting, startRemoteControl, writeRemoteSetting } from "@openrho/core/rho/remote"
import { readCloudSession, rhoHome } from "@openrho/core/rho/session"
import { Effect } from "effect"

/**
 * Keeps this computer reachable from the person's phone while the server runs (core/rho/remote.ts): one outbound
 * socket to the RHOBEAR relay when signed in and remote control is on. `target` is this server's loopback address.
 */
export const run = (input: {
  target: string
  password: string
  version: string
  /** Handed what tells whether this computer is reachable, which is a use that keeps the service up. */
  using: (holding: () => boolean) => void
  /** Whether the service ends for good, with nothing of ours to take over: the phone is then told. */
  ended: () => boolean
}) =>
  Effect.acquireRelease(
    Effect.sync(() => {
      const home = rhoHome()
      const remote = startRemoteControl({
        home,
        vault: systemVault({ home }),
        target: input.target,
        password: input.password,
        version: input.version,
        log: (message) => Effect.runFork(Effect.logInfo(message).pipe(Effect.annotateLogs({ role: "remote-control" }))),
      })
      input.using(remote.holding)
      return remote
    }),
    (remote) => Effect.promise(() => remote.stop(input.ended() ? "closed" : undefined)),
  )

/** Whether somebody is signed in to RHOBEAR here, and whether their phone reaches this computer through that. */
export const phone = (home: string) => {
  const signedIn = readCloudSession(home) !== null
  return { signedIn, on: signedIn && readRemoteSetting(home).enabled }
}

/** The person's word about the whole computer; the running server reads it within seconds. */
export const letPhoneIn = (home: string, enabled: boolean) =>
  Effect.promise(() => writeRemoteSetting(home, { enabled }))

/** This computer had the tunnel on that is gone: the app tells the person once. */
export const oldWay = (home: string) => Effect.sync(() => noteOldWay(home))

/** A new password puts everyone out who was let in under the old one: the phones let in by their digits too. */
export const forgetPhones = () => Effect.promise(() => doorOf(rhoHome()).reset())
