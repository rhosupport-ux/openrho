export * as QuestionListTool from "./question-list.js"

import { ToolFailure } from "@openrho/ai/effect"
import type { Context } from "@openrho/plugin/effect/plugin"
import { QuestionList as Question } from "@openrho/schema/question-list"
import { Effect, Schema } from "effect"
import { Permission } from "../../permission.js"
import { QuestionList } from "../../question-list.js"
import { Session } from "../../session.js"
import { toolFailure } from "../runtime.js"

export const name = "question_list"

export const description = [
  "The user keeps a list of their own questions to you and the other agents. This reads it, and writes your answers beside them.",
  "Read it when the user says they left, saved or wrote down questions, or asks you to go through them or check them again. Without answers it only reads.",
  "Then look into each one properly and give its answer by id: the answer itself first, in plain words, short enough to read on a phone. Leave a question open when you can't answer it, and tell the user in the chat what is missing.",
  "It also shows what this chat has asked the user and is still open. Don't ask those again, and never answer them yourself: only the user can.",
].join("\n")

export const Input = Schema.Struct({
  answers: Schema.optionalKey(
    Schema.Array(
      Schema.Struct({
        id: Schema.String.annotate({ description: "The id of one of the user's questions, as this tool showed it" }),
        answer: Schema.String.check(Schema.isMinLength(1)).annotate({ description: "What the user reads beside it" }),
      }),
    ).check(Schema.isMinLength(1)),
  ).annotate({ description: "Your answers to the user's questions. Leave it out to read the list." }),
})

const line = (row: Question.Row) => `- ${row.id}: ${row.words.replace(/\s+/g, " ")}`

export const Plugin = {
  id: "openrho.tool.question-list",
  effect: Effect.fn("QuestionListTool.Plugin")(function* (ctx: Context) {
    const permission = yield* Permission.Service
    const questions = yield* QuestionList.Service
    const sessions = yield* Session.Service

    const topLevel = Effect.fnUntraced(function* (sessionID: Session.ID) {
      let session = yield* sessions.get(sessionID)
      while (session.parentID) session = yield* sessions.get(session.parentID)
      return session
    })

    const read = Effect.fnUntraced(function* (sessionID: Session.ID) {
      const own = yield* questions.list({ by: "person" })
      const asked = (yield* questions.list({ sessionID })).filter((row) => row.state === "open")
      return [
        own.length === 0
          ? "The user has no open questions."
          : ["The user's open questions:", ...own.map(line)].join("\n"),
        ...(asked.length === 0
          ? []
          : [["This chat asked, and the user has not answered yet:", ...asked.map(line)].join("\n")]),
      ].join("\n\n")
    })

    yield* ctx.tool
      .transform((editor) =>
        editor.add({
          name,
          options: { codemode: false },
          description,
          input: Input,
          output: Schema.String,
          execute: (input, context) =>
            Effect.gen(function* () {
              yield* permission.assert({
                action: name,
                resources: ["*"],
                save: ["*"],
                ...Permission.invocation(context),
              })
              const chat = yield* topLevel(context.sessionID)
              if (!input.answers) return { output: yield* read(chat.id) }
              const open = new Map((yield* questions.list({ by: "person" })).map((row) => [row.id as string, row]))
              // All or none: a wrong id must not leave half of them written.
              const wrong = input.answers.filter(({ id }) => !open.has(id))
              if (wrong.length > 0)
                return yield* new ToolFailure({
                  message: `Not an open question of the user's: ${wrong.map(({ id }) => id).join(", ")}. Nothing was written. Only the user answers what a chat asked.`,
                })
              for (const { id, answer } of input.answers)
                yield* questions.done([Question.ID.make(id)], { answer: [answer], by: chat.id })
              return { output: `Written beside the user's questions.\n\n${yield* read(chat.id)}` }
            }).pipe(Effect.mapError(toolFailure("Unable to use the list of questions"))),
        }),
      )
      .pipe(Effect.orDie)
  }),
}
