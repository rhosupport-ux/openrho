import { describe, expect } from "bun:test"
import { Location } from "@openrho/core/location"
import { Plugin } from "@openrho/core/plugin"
import { PluginHost } from "@openrho/core/plugin/host"
import { QuestionList } from "@openrho/core/question-list"
import { asksSecret } from "@openrho/util/asks-secret"
import { Session } from "@openrho/core/session"
import { Tool } from "@openrho/core/tool"
import { QuestionListTool } from "@openrho/core/tool/plugin/question-list"
import { Effect } from "effect"
import { testEffect } from "./lib/effect"
import { permissionLayer } from "./lib/permission"
import { executeTool, toolIdentity } from "./lib/tool"
import { makePluginTestLayer } from "./plugin/fixture"

const it = testEffect(makePluginTestLayer(permissionLayer({ assert: () => Effect.void })))

const setup = Effect.gen(function* () {
  const sessions = yield* Session.Service
  const questions = yield* QuestionList.Service
  const { directory } = yield* Location.Service
  yield* QuestionListTool.Plugin.effect(yield* PluginHost.make(yield* Plugin.Service, "test"))
  const registry = yield* Tool.Service
  const chat = yield* sessions.create({ location: Location.Ref.make({ directory }), title: "Prices" })
  const use = (input: Record<string, unknown> = {}) =>
    executeTool(registry, {
      sessionID: chat.id,
      ...toolIdentity,
      call: { type: "tool-call", id: "call-1", name: QuestionListTool.name, input },
    })
  return { questions, chat, sessions, directory, use }
})

describe("question_list", () => {
  it.live("reads the person's questions and writes answers beside them", () =>
    Effect.gen(function* () {
      const { questions, chat, use } = yield* setup
      const [cost, colour] = yield* questions.save(["What does it cost?", "Which colour?"])
      const read = JSON.stringify(yield* use())
      expect(read).toContain(cost.id)
      expect(read).toContain("Which colour?")

      const wrote = yield* use({ answers: [{ id: cost.id, answer: "Twelve dollars." }] })
      expect(wrote.status).toBe("completed")
      expect(yield* questions.get(cost.id)).toMatchObject({
        state: "done",
        answer: ["Twelve dollars."],
        answeredBy: { sessionID: chat.id, title: "Prices" },
      })
      expect((yield* questions.list()).map((row) => row.id)).toEqual([colour.id])
    }),
  )

  it.live("never answers for the person, and then writes nothing at all", () =>
    Effect.gen(function* () {
      const { questions, chat, use } = yield* setup
      const [own] = yield* questions.save(["What does it cost?"])
      yield* questions.ask({ sessionID: chat.id, source: "frm_1", questions: [{ words: "Which door?" }] })
      const [asked] = yield* questions.list({ sessionID: chat.id })
      const refused = yield* use({
        answers: [
          { id: own.id, answer: "Twelve dollars." },
          { id: asked.id, answer: "Red" },
        ],
      })
      expect(refused.status).toBe("error")
      expect((yield* questions.list()).map((row) => row.state)).toEqual(["open", "open"])
    }),
  )

  it.live("shows what this chat asked, and no other chat's words", () =>
    Effect.gen(function* () {
      const { questions, chat, sessions, directory, use } = yield* setup
      const other = yield* sessions.create({ location: Location.Ref.make({ directory }) })
      yield* questions.ask({ sessionID: chat.id, source: "frm_1", questions: [{ words: "Which door?" }] })
      yield* questions.ask({ sessionID: other.id, source: "frm_2", questions: [{ words: "Which wall?" }] })
      const read = JSON.stringify(yield* use())
      expect(read).toContain("Which door?")
      expect(read).not.toContain("Which wall?")
    }),
  )
})

describe("a question that wants a secret", () => {
  for (const words of [
    "What is the password of the shop?",
    "Please paste your API key here",
    "Can you send me the verification code?",
    "Enter your card number",
    "Paste your GitHub token",
    "What is the bot token from BotFather?",
    "Please share your OpenAI key",
    "Can I have the database password?",
    "Your password for the server?",
    "API key for Stripe?",
    "What's your Hugging Face token so I can pull the model?",
    "What\u2019s your PIN?",
    "Which password should I use for the test account?",
    "Do you have a GitHub token?",
    "The deploy is ready. Your Cloudflare token?",
  ])
    it.live(words, () => Effect.sync(() => expect(asksSecret(words)).toBe(true)))

  for (const words of [
    "Where should the API key live?",
    "Should passwords have at least ten letters?",
    "What colour should the key be?",
    "Which door?",
    "How long should your password be?",
    "What are the key risks?",
    "What should the primary key be?",
    "Which pin is the sensor on?",
    "How many tokens may an answer have?",
    "Should I rotate your API key?",
    "Do you want sign-in with a password or by email?",
  ])
    it.live(words, () => Effect.sync(() => expect(asksSecret(words)).toBe(false)))
})
