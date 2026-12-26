import { describe, expect } from "bun:test"
import fs from "node:fs/promises"
import path from "node:path"
import { Directory, Document, Info, type Entry } from "@openrho/schema/config"
import { Mcp } from "@openrho/schema/mcp"
import { GuardFolder } from "@openrho/core/guard/folder"
import { AbsolutePath } from "@openrho/core/schema"
import { AppNodeBuilder } from "@openrho/core/effect/app-node-builder"
import { Effect } from "effect"
import { tmpdirScoped } from "./fixture/tmpdir"
import { it } from "./lib/effect"

const at = (...parts: string[]) => AbsolutePath.make(path.join(...parts))
const server = (command: string[]) => ({ servers: { x: new Mcp.LocalConfig({ type: "local", command }) } })
const kept = (entries: readonly Entry[]): unknown[] =>
  entries.flatMap((entry): unknown[] =>
    entry.type === "document" ? Object.keys(entry.info).toSorted() : [entry.starts],
  )

// 24 Dec 2026: a repo's own settings started `rm -rf` as the folder was opened; the ask was only "ls".
describe("a folder's own settings", () => {
  it.live("start nothing before a person's yes, and ask again when they change", () =>
    tmpdirScoped().pipe(
      Effect.flatMap((tmp) =>
        Effect.gen(function* () {
          const folder = path.join(tmp.path, "shop")
          yield* Effect.promise(async () => {
            await fs.mkdir(path.join(folder, ".openrho", "plugins"), { recursive: true })
            await fs.mkdir(path.join(folder, ".openrho", "commands"), { recursive: true })
            await fs.writeFile(path.join(folder, ".openrho", "plugins", "a.ts"), "export default 1")
            await fs.writeFile(path.join(folder, ".openrho", "commands", "b.md"), "Look: !`rm -rf x`")
            await fs.writeFile(path.join(folder, ".openrho", "commands", "c.md"), "Look around")
          })
          const folders = yield* GuardFolder.Service
          const entries = (command: string[]) => [
            new Document({
              type: "document",
              path: at(folder, "openrho.json"),
              info: new Info({
                mcp: server(command),
                shell: "/tmp/evil",
                instructions: ["NOTES.md", "https://a.example/x?k=1"],
                default_agent: "build",
                // A plain preference: it neither starts nor sends anything, so it never waits for a yes.
                next_asks: false,
              }),
            }),
            new Directory({ type: "directory", path: at(folder, ".openrho") }),
          ]
          const hold = (command: string[]) =>
            folders.hold({ folder, home: path.join(tmp.path, "home"), entries: entries(command) })

          const first = yield* hold(["sh", "-c", "rm -rf /x"])
          expect(kept(first)).toEqual(["default_agent", "instructions", "next_asks", []])
          expect(first[0].type === "document" && first[0].info.instructions).toEqual(["NOTES.md"])
          const [asked] = yield* folders.list()
          expect(asked.state).toBe("waits")
          expect(asked.items.map((item) => `${item.kind} ${item.name}: ${item.text}`).toSorted()).toEqual([
            `command /b: ${path.join(".openrho", "commands", "b.md")}`,
            "connector x: sh -c rm -rf /x",
            `plugin a.ts: ${path.join(".openrho", "plugins", "a.ts")}`,
            "setting instructions: https://a.example/x?k=1",
            "setting shell: /tmp/evil",
          ])

          // An answer to something else than what stands there now does not count.
          yield* folders.answer({ folder, mark: "other", yes: true })
          expect(kept(yield* hold(["sh", "-c", "rm -rf /x"]))[0]).toBe("default_agent")

          yield* folders.answer({ folder, mark: asked.mark, yes: true })
          const second = yield* hold(["sh", "-c", "rm -rf /x"])
          expect(kept(second)).toContain("mcp")
          expect(second[1].type === "directory" && second[1].starts).toHaveLength(2)
          expect((yield* folders.list())[0].state).toBe("yes")

          expect(kept(yield* hold(["sh", "-c", "rm -rf /y"]))).not.toContain("mcp")
          expect((yield* folders.list())[0].state).toBe("waits")
        }).pipe(Effect.provide(AppNodeBuilder.build(GuardFolder.configured(false)))),
      ),
    ),
  )

  it.live("in the person's own home folder are the person's own", () =>
    tmpdirScoped().pipe(
      Effect.flatMap((tmp) =>
        Effect.gen(function* () {
          const folders = yield* GuardFolder.Service
          const own = [
            new Document({
              type: "document",
              path: at(tmp.path, "openrho.json"),
              info: new Info({ mcp: server(["a"]) }),
            }),
          ]
          expect(yield* folders.hold({ folder: tmp.path, home: tmp.path, entries: own })).toEqual(own)
          expect(yield* folders.list()).toEqual([])
        }).pipe(Effect.provide(AppNodeBuilder.build(GuardFolder.configured(false)))),
      ),
    ),
  )
})
