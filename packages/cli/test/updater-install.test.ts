import { NodeServices } from "@effect/platform-node"
import { expect, spyOn } from "bun:test"
import { Effect } from "effect"
import { Updater } from "../src/services/updater"
import { testEffect } from "../../core/test/lib/effect"

const it = testEffect(NodeServices.layer)

// OpenRho is a hard fork: it never asks OpenCode's servers (or Homebrew's, or WinGet's) for a release and never runs
// a package manager to replace itself with OpenCode. The OpenRho desktop app is the one updater for the engine.
it.live("checks nothing, installs nothing, and points to the OpenRho desktop app", () =>
  Effect.gen(function* () {
    const fetch = spyOn(globalThis, "fetch")
    const spawn = spyOn(Bun, "spawn")
    try {
      const updater = yield* Updater.Service
      expect(yield* updater.run()).toBeUndefined()
      const checked = yield* updater.check()
      expect(checked).toMatchObject({ type: "unavailable" })
      expect(checked?.type === "unavailable" && checked.message).toContain("OpenRho desktop app")
      expect(yield* updater.method()).toBeUndefined()
      expect(yield* updater.managed()).toBeUndefined()
      for (const method of Updater.methods) {
        expect(updater.removal(method)).toBeUndefined()
        const failed = yield* updater.upgrade(method, "9.9.9").pipe(Effect.flip)
        expect(failed).toBeInstanceOf(Updater.UpgradeError)
        expect(failed.message).not.toContain("OpenCode")
      }
      const latest = yield* updater.latest().pipe(Effect.flip)
      expect(latest).toBeInstanceOf(Updater.UpgradeError)
      expect((yield* updater.apply("9.9.9").pipe(Effect.flip)).message).toContain("OpenRho desktop app")
      expect(fetch).not.toHaveBeenCalled()
      expect(spawn).not.toHaveBeenCalled()
    } finally {
      fetch.mockRestore()
      spawn.mockRestore()
    }
  }).pipe(Effect.provide(Updater.layer)),
)
