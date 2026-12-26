import { describe, expect } from "bun:test"
import fs from "fs/promises"
import path from "path"
import { Location } from "@openrho/core/location"
import { Plugin } from "@openrho/core/plugin"
import { PluginHooks } from "@openrho/core/plugin/hooks"
import { PluginHost } from "@openrho/core/plugin/host"
import { Session } from "@openrho/core/session"
import { SessionLetter } from "@openrho/core/session/letter"
import { SessionMessage } from "@openrho/core/session/message"
import { Tool } from "@openrho/core/tool"
import { ForYouTool } from "@openrho/core/tool/plugin/for-you"
import { ForYou } from "@openrho/schema/for-you"
import { Effect } from "effect"
import { testEffect } from "./lib/effect"
import { permissionLayer } from "./lib/permission"
import { executeTool, toolIdentity } from "./lib/tool"
import { makePluginTestLayer } from "./plugin/fixture"

const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="

const it = testEffect(makePluginTestLayer(permissionLayer({ assert: () => Effect.void })))

const setup = Effect.gen(function* () {
  const sessions = yield* Session.Service
  const { directory } = yield* Location.Service
  yield* ForYouTool.Plugin.effect(yield* PluginHost.make(yield* Plugin.Service, "test"))
  const registry = yield* Tool.Service
  const session = yield* sessions.create({
    location: Location.Ref.make({ directory }),
    metadata: { notification: { always: true } },
  })
  const show = (input: Record<string, unknown>, sessionID = session.id) =>
    executeTool(registry, {
      sessionID,
      ...toolIdentity,
      call: { type: "tool-call", id: `call-${String(input.title)}`, name: ForYouTool.name, input },
    })
  const metadata = sessions.get(session.id).pipe(Effect.map((info) => info.metadata))
  return { sessions, session, directory, show, metadata }
})

describe("for_you", () => {
  it.live("puts the card on the chat and leaves the rest of its metadata alone", () =>
    Effect.gen(function* () {
      const { session, directory, show, metadata } = yield* setup
      yield* Effect.promise(() => fs.writeFile(path.join(directory, "door.png"), Buffer.from(PNG, "base64")))
      const result = yield* show({
        title: "Which door?",
        text: "Both fit the wall.",
        asks: true,
        choices: [{ label: "The red one", detail: "Costs nothing." }, { label: "The blue one" }],
        files: ["door.png"],
        page: "https://example.com/doors",
      })
      expect(result.status).toBe("completed")
      expect(yield* metadata).toEqual({
        notification: { always: true },
        forYou: {
          id: "call-Which door?",
          sessionID: session.id,
          time: expect.any(Number),
          title: "Which door?",
          text: "Both fit the wall.",
          asks: true,
          choices: [{ label: "The red one", detail: "Costs nothing." }, { label: "The blue one" }],
          files: [{ path: path.join(directory, "door.png"), mime: "image/png" }],
          page: "https://example.com/doors",
        },
      })
    }),
  )

  it.live("keeps one card for each chat: a new one replaces the last", () =>
    Effect.gen(function* () {
      const { show, metadata } = yield* setup
      yield* show({ title: "First", asks: true })
      yield* show({ title: "Second" })
      expect((yield* metadata)?.[ForYou.metadataKey]).toMatchObject({ title: "Second", asks: false })
    }),
  )

  it.live("the person's next message takes the card down, an automation's does not", () =>
    Effect.gen(function* () {
      const { session, show, metadata } = yield* setup
      yield* show({ title: "Go on?", asks: true })
      const hooks = yield* PluginHooks.Service
      const prompt = (metadata?: Record<string, unknown>) =>
        hooks.trigger("session", "prompt", {
          sessionID: session.id,
          messageID: SessionMessage.ID.make("msg_answer"),
          prompt: { text: "Yes" },
          metadata,
          delivery: "steer",
        })
      yield* prompt({ automation: { id: "aut_1", name: "Every morning" } })
      yield* prompt({ [SessionLetter.fromKey]: { sessionID: "ses_other", title: "Trinity" } })
      expect((yield* metadata)?.[ForYou.metadataKey]).toMatchObject({ title: "Go on?" })
      yield* prompt()
      expect(yield* metadata).toEqual({ notification: { always: true } })
    }),
  )

  it.live("a subagent can't put up a card", () =>
    Effect.gen(function* () {
      const { sessions, session, show, metadata } = yield* setup
      const child = yield* sessions.create({ parentID: session.id })
      const result = yield* show({ title: "Look at me" }, child.id)
      expect(result.error?.message).toContain("Only the chat's own agent")
      expect(yield* metadata).toEqual({ notification: { always: true } })
    }),
  )

  it.live("refuses what a card can't show", () =>
    Effect.gen(function* () {
      const { directory, show, metadata } = yield* setup
      yield* Effect.promise(() => fs.writeFile(path.join(directory, "notes.txt"), "Just words"))
      const message = (input: Record<string, unknown>) =>
        show({ title: "Look", ...input }).pipe(Effect.map((result) => result.error?.message))
      expect(yield* message({ files: ["notes.txt"] })).toContain("not a picture, film or sound recording")
      expect(yield* message({ files: ["nothing.png"] })).toContain("Unable to show nothing.png")
      expect(yield* message({ page: "javascript:alert(1)" })).toContain("full web address")
      expect(yield* message({ choices: [{ label: "Yes" }, { label: "No" }] })).toContain("set asks to true")
      expect(yield* message({ title: "x".repeat(91) })).toBeDefined()
      expect(yield* metadata).toEqual({ notification: { always: true } })
    }),
  )
})
