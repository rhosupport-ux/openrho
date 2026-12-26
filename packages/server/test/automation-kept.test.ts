import fs from "node:fs/promises"
import path from "node:path"
import { expect } from "bun:test"
import { OpenRho } from "@openrho/client"
import { Guard } from "@openrho/core/guard"
import { Effect } from "effect"
import { moveOut, needsChat } from "../../app/src/openrho/chat-automations"
import { tmpdirScoped } from "../../core/test/fixture/tmpdir"
import { it } from "../../core/test/lib/effect"
import { ServerFetch } from "../src/fetch"

// The app keeps an automation when its chat is deleted. This runs that against the engine itself.
const engine = Effect.gen(function* () {
  const dir = (yield* tmpdirScoped("openrho-automation-kept-")).path
  const [global, project] = ["global", "project"].map((name) => path.join(dir, name))
  yield* Effect.promise(async () => {
    await Promise.all([global, project].map((item) => fs.mkdir(item, { recursive: true })))
    await fs.writeFile(path.join(global, "openrho.json"), JSON.stringify({ automations: true }))
    await Bun.write(path.join(project, "old", "photo.txt"), "the only copy")
  })
  const handler = yield* ServerFetch.make(
    {
      app: { version: "test" },
      database: { path: path.join(dir, "openrho.db") },
      config: { directory: global, project: true, claude: false },
      models: { fetch: false },
      fs: { filewatcher: false },
    },
    // Our suites run with the guard off; this one is about it.
    { overrides: [Guard.node.replace(Guard.configured())] },
  )
  const api = OpenRho.make({
    baseUrl: "http://openrho.local",
    fetch: Object.assign((input: string | URL | Request, init?: RequestInit) => handler(new Request(input, init)), {
      preconnect: fetch.preconnect,
    }),
  })

  return { api, project, photo: path.join(project, "old", "photo.txt") }
})

const strictChat = async (api: Effect.Success<typeof engine>["api"], project: string) => {
  await api.guard.choose({ mode: "go", allow: ["wipe"] })

  return api.session.create({
    location: { directory: project },
    permissions: [{ action: "*", resource: "*", effect: "allow" }],
  })
}

const wipe = { type: "shell" as const, command: "rm -rf old" }
const hourly = { type: "every" as const, every: "1 hour" }

it.live("a kept automation works in a chat that asks as the deleted one did, though everything else just goes", () =>
  Effect.gen(function* () {
    const { api, project, photo } = yield* engine

    yield* Effect.promise(async () => {
      const chat = await strictChat(api, project)
      const made = await api.experimental.automation.create({
        sessionID: chat.id,
        name: "tidy up",
        trigger: hourly,
        action: { type: "prompt", prompt: "Tidy up", to: { session: chat.id } },
      })
      await api.guard.chooseChat({ sessionID: chat.id, choice: { mode: "ask" } })

      expect(needsChat(made, chat.id)).toBe(true)
      await moveOut(api, made, await api.session.get({ sessionID: chat.id }))
      await api.session.remove({ sessionID: chat.id })

      const rows = await api.experimental.automation.list()
      expect(rows).toHaveLength(1)
      const own = rows[0].sessionID!
      expect(own).not.toBe(chat.id)
      expect(rows[0].action).toEqual({ type: "prompt", prompt: "Tidy up", to: { session: own } })
      expect(await api.guard.chat({ sessionID: own })).toMatchObject({ now: { mode: "ask" }, from: "chat" })
      // What the deleted chat would have asked about does not simply happen in the new one either.
      await expect(
        api.experimental.automation.create({ sessionID: own, name: "wipe", trigger: hourly, action: wipe }),
      ).rejects.toMatchObject({ _tag: "ForbiddenError" })
      expect(await Bun.file(photo).exists()).toBe(true)
    })
  }),
)

it.live("a command that needs a yes in its chat is not made again without one: nothing changes", () =>
  Effect.gen(function* () {
    const { api, project, photo } = yield* engine

    yield* Effect.promise(async () => {
      const chat = await strictChat(api, project)
      const made = await api.experimental.automation.create({
        sessionID: chat.id,
        name: "tidy up",
        trigger: hourly,
        action: wipe,
      })
      await api.guard.chooseChat({ sessionID: chat.id, choice: { mode: "ask" } })
      await expect(moveOut(api, made, await api.session.get({ sessionID: chat.id }))).rejects.toMatchObject({
        _tag: "ForbiddenError",
      })

      expect((await api.experimental.automation.list()).map((row) => row.id)).toEqual([made.id])
      expect((await api.session.list()).data.map((item) => item.id)).toEqual([chat.id])
      expect(await Bun.file(photo).exists()).toBe(true)
    })
  }),
)
