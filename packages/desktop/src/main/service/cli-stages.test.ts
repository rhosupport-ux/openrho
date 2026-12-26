import { describe, expect, test } from "bun:test"
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { NodeFileSystem, NodePath } from "@effect/platform-node"
import { Effect, Layer } from "effect"

import { cleanStages } from "./cli-stages"

describe("cleanStages", () => {
  test.each([
    { name: "upgrade", staged: ["2.0.18", "2.0.19", "2.0.20"], current: "2.0.20" },
    { name: "downgrade", staged: ["2.0.18", "2.0.19", "2.0.20"], current: "2.0.18" },
    { name: "prerelease", staged: ["2.0.20", "2.1.0-beta.1", "local"], current: "2.1.0-beta.1" },
    { name: "adopted server", staged: ["2.0.18", "2.0.19", "2.0.20"], current: "2.0.20", keep: ["2.0.19"] },
  ])("keeps only the current and adopted staged CLIs after $name", async (input) => {
    const root = mkdtempSync(path.join(tmpdir(), "openrho-cli-stages-"))

    try {
      input.staged.forEach((version) => {
        mkdirSync(path.join(root, version))
        writeFileSync(path.join(root, version, "openrho-cli"), version)
      })
      writeFileSync(path.join(root, "unrelated"), "")

      await Effect.runPromise(
        cleanStages(path.join(root, input.current, "openrho-cli"), { keep: input.keep }).pipe(
          Effect.provide(Layer.mergeAll(NodeFileSystem.layer, NodePath.layer)),
        ),
      )

      expect(readdirSync(root).sort()).toEqual([input.current, ...(input.keep ?? []), "unrelated"].sort())
      expect(readdirSync(path.join(root, input.current))).toEqual(["openrho-cli"])
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  // The Windows command link lives in `bin` in the shared engine folder (command-link.ts). A start must leave it,
  // or `rho` stops answering after the first launch.
  test("keeps the command link folder in the shared engine root", async () => {
    const base = mkdtempSync(path.join(tmpdir(), "openrho-cli-stages-"))
    const shared = path.join(base, "ai.rhobear.engine")
    const current = "2.6.0-x64"

    try {
      mkdirSync(path.join(shared, current), { recursive: true })
      writeFileSync(path.join(shared, current, "openrho-cli"), current)
      mkdirSync(path.join(shared, "users"), { recursive: true })
      writeFileSync(
        path.join(shared, "users", "ai.rhobear.openrho.json"),
        JSON.stringify({ app: "ai.rhobear.openrho", needs: "2.6.0", program: process.execPath, checked: {} }),
      )
      mkdirSync(path.join(shared, "bin"), { recursive: true })
      writeFileSync(path.join(shared, "bin", "rho.cmd"), "@rem OpenRho command link\r\n")

      await Effect.runPromise(
        cleanStages(path.join(shared, current, "openrho-cli"), {
          keep: [current],
          roots: [],
          shared,
          app: "ai.rhobear.openrho",
        }).pipe(Effect.provide(Layer.mergeAll(NodeFileSystem.layer, NodePath.layer))),
      )

      expect(existsSync(path.join(shared, "bin", "rho.cmd"))).toBe(true)
    } finally {
      rmSync(base, { recursive: true, force: true })
    }
  })

  // An update from a version that copied its CLI, or a move that worked only the second time, leaves copies behind.
  test("removes copies once the CLI is moved, except one a running service uses", async () => {
    const root = mkdtempSync(path.join(tmpdir(), "openrho-cli-stages-"))
    const [copies, moves] = [path.join(root, "copies"), path.join(root, "moves")]

    try {
      for (const stage of ["copies/2.5.9", "copies/2.5.10", "copies/2.4.0", "moves/2.5.10", "moves/2.5.9"]) {
        mkdirSync(path.join(root, stage), { recursive: true })
        writeFileSync(path.join(root, stage, "openrho-cli"), "")
      }

      const clean = (keep: string[]) =>
        Effect.runPromise(
          cleanStages(path.join(moves, "2.5.10", "openrho-cli"), { keep, roots: [copies, moves, path.join(root, "never-made")] }).pipe(
            Effect.provide(Layer.mergeAll(NodeFileSystem.layer, NodePath.layer)),
          ),
        )

      await clean(["2.5.10", "2.5.9"])
      expect([readdirSync(copies), readdirSync(moves).sort()]).toEqual([["2.5.9"], ["2.5.10", "2.5.9"]])
      await clean(["2.5.10"])
      expect([readdirSync(copies), readdirSync(moves)]).toEqual([[], ["2.5.10"]])
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})
