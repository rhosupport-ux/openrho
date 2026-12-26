import fs from "node:fs/promises"
import path from "node:path"
import { expect } from "bun:test"
import { Effect } from "effect"
import { tmpdir } from "../../core/test/fixture/tmpdir"
import { it } from "../../core/test/lib/effect"
import { ConfigMarkdown } from "@openrho/core/config/markdown"
import { startServer } from "./fixture/server"

const original = `---
name: background-felt
description: A pool table
license: MIT
"\\nname": odd
triggers: ["pool table", "billiards"]
od:
  category: look
  craft:
    requires: ["style-rich"]
---

Copy the file.
`

const setup = Effect.gen(function* () {
  const tmp = yield* Effect.acquireDisposable(Effect.promise(() => tmpdir("openrho-skill-save-")))
  const global = path.join(tmp.path, "global")
  const felt = path.join(global, "skills", "background-felt")
  yield* Effect.promise(async () => {
    await fs.mkdir(felt, { recursive: true })
    await fs.writeFile(path.join(felt, "SKILL.md"), original)
    await fs.writeFile(path.join(felt, "background.js"), "// moving picture")
  })
  const server = yield* startServer(global)
  const save = (body: unknown) =>
    Effect.promise(async () => {
      const response = await fetch(new URL("/api/experimental/skill", server.base), {
        method: "POST",
        headers: { ...server.headers, "content-type": "application/json" },
        body: JSON.stringify(body),
      })
      return { status: response.status, body: response.status === 200 ? await response.json() : undefined }
    })
  const read = (...parts: string[]) => Effect.promise(() => fs.readFile(path.join(global, "skills", ...parts), "utf8"))
  const folders = Effect.promise(() => fs.readdir(path.join(global, "skills")))
  const listed = Effect.promise(async () => {
    const response = await fetch(new URL("/api/skill", server.base), { headers: server.headers })
    const body = (await response.json()) as { data: { id: string; name: string; content: string; on: boolean }[] }
    return body.data
  })
  const turn = (id: string, body: unknown) =>
    Effect.promise(async () => {
      const response = await fetch(new URL(`/api/experimental/skill/${encodeURIComponent(id)}/turn`, server.base), {
        method: "POST",
        headers: { ...server.headers, "content-type": "application/json" },
        body: JSON.stringify(body),
      })
      return response.status
    })
  return { save, read, folders, listed, turn }
})

it.live("writes a skill of the person's own that the app then lists", () =>
  Effect.gen(function* () {
    const { save, read, listed } = yield* setup
    const saved = yield* save({ name: "My shop's voice", text: "Short and funny.\n" })
    expect(saved).toEqual({ status: 200, body: { id: "my-shops-voice" } })
    const text = yield* read("my-shops-voice", "SKILL.md")
    expect(text).toContain(`name: "My shop's voice"`)
    expect(text).toContain("Short and funny.")
    // The folder is watched, so the list follows by itself a moment later.
    let found = undefined as { name: string; content: string } | undefined
    for (let tries = 0; !found && tries < 100; tries++) {
      found = (yield* listed).find((skill) => skill.id === "my-shops-voice")
      if (!found) yield* Effect.promise(() => Bun.sleep(50))
    }
    expect(found?.name).toBe("My shop's voice")
    expect(found?.content.trim()).toBe("Short and funny.")
  }),
)

it.live("a copy keeps the words that bring it and its files; the original stays as it was", () =>
  Effect.gen(function* () {
    const { save, read } = yield* setup
    const saved = yield* save({ name: "My pool table", text: "Use blue cloth.", copyOf: "background-felt" })
    expect(saved.body).toEqual({ id: "my-pool-table" })
    const text = yield* read("my-pool-table", "SKILL.md")
    const header = ConfigMarkdown.parse(text).data
    expect(header).toMatchObject({
      name: "My pool table",
      license: "MIT",
      triggers: ["pool table", "billiards"],
      od: { category: "look", craft: { requires: ["style-rich"] } },
    })
    expect(text).toContain("Use blue cloth.")
    expect(text).not.toContain("Copy the file.")
    expect(yield* read("my-pool-table", "background.js")).toBe("// moving picture")
    expect(yield* read("background-felt", "SKILL.md")).toBe(original)
  }),
)

it.live("saves again over a skill made here, and never over one it did not make", () =>
  Effect.gen(function* () {
    const { save, read, folders } = yield* setup
    yield* save({ name: "Voice", text: "One." })
    expect((yield* save({ id: "voice", name: "Voice", text: "Two." })).body).toEqual({ id: "voice" })
    expect(yield* read("voice", "SKILL.md")).toContain("Two.")
    // The same name again is a new skill beside the first.
    expect((yield* save({ name: "Voice", text: "Three." })).body).toEqual({ id: "voice-2" })
    expect((yield* save({ id: "background-felt", name: "Felt", text: "Mine now." })).status).toBe(409)
    expect(yield* read("background-felt", "SKILL.md")).toBe(original)
    expect((yield* folders).toSorted()).toEqual(["background-felt", "voice", "voice-2"])
  }),
)

it.live("stays inside the skills folder and refuses empty ones", () =>
  Effect.gen(function* () {
    const { save, read, folders } = yield* setup
    for (const body of [
      { name: "x", text: "y", id: "../evil" },
      { name: "x", text: "y", copyOf: "../../etc" },
      { name: "   ", text: "y" },
      { name: "x", text: "  " },
    ])
      expect((yield* save(body)).status).not.toBe(200)
    expect((yield* save({ name: "../../up", text: "ok" })).body).toEqual({ id: "up" })
    expect((yield* folders).toSorted()).toEqual(["background-felt", "up"])
    // A name cannot add header lines.
    const tricky = 'a"\ntriggers: ["website"]'
    const { id } = (yield* save({ name: tricky, text: "ok" })).body as { id: string }
    const header = ConfigMarkdown.parse(yield* read(id, "SKILL.md")).data
    expect(Object.keys(header).toSorted()).toEqual(["description", "metadata", "name"])
  }),
)

it.live("turns a skill that is here off and on again, says so in the list, and refuses one that is not here", () =>
  Effect.gen(function* () {
    const { turn, listed } = yield* setup
    const on = Effect.map(listed, (skills) => skills.find((skill) => skill.id === "background-felt")?.on)
    expect(yield* turn("background-felt", { on: false })).toBe(204)
    expect(yield* on).toBe(false)
    expect(yield* turn("background-felt", { on: true })).toBe(204)
    expect(yield* on).toBe(true)
    expect(yield* turn("not-here", { on: false })).toBe(404)
    expect(yield* turn("*", { on: false })).toBe(404)
    expect(yield* turn("background-felt", {})).toBe(400)
  }),
)
