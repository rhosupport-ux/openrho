export * as ForYouTool from "./for-you.js"

import { ToolFailure } from "@openrho/ai/effect"
import type { Context } from "@openrho/plugin/effect/plugin"
import { ForYou } from "@openrho/schema/for-you"
import { Clock, Effect, Schema } from "effect"
import { toolFailure } from "../runtime.js"
import { FileAccess } from "../../file-access.js"
import { Mime } from "../../mime.js"
import { Permission } from "../../permission.js"
import { Session } from "../../session.js"
import { SessionLetter } from "../../session/letter.js"

export const name = "for_you"

export const description = [
  "Puts one card in the user's For You feed, on their phone and computer. They look there instead of reading every chat, so a card is how you reach them when they are away.",
  "Use it when something is worth their time: a result they asked for is finished and they can look at it, or you need a decision to go on. Don't use it for progress, for small steps, or to say that you are done with something they are watching.",
  "Write it for someone who hasn't followed the work: what it is and why it matters to them, in plain words, without file names, commit hashes or your own shorthand.",
  "Show the thing itself when there is one: pass the picture, film or recording in files, or the finished web page in page.",
  "Set asks when you wait for an answer, and give two to four choices when they fit, the one you recommend first. The user can always answer in their own words. Their answer comes back as a message in this chat, so after a card that asks, finish what doesn't depend on it and end your turn.",
  "A chat has one card at a time: a new one replaces the last, and the user's next message here takes it down.",
].join("\n")

export const Input = Schema.Struct({
  title: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(90)).annotate({
    description: "The one thing to know, or the question itself. At most 90 characters.",
  }),
  text: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(400))).annotate({
    description: "One to three short sentences under the title. At most 400 characters.",
  }),
  asks: Schema.optionalKey(Schema.Boolean).annotate({
    description: "True when you need the user's answer. Leave it out for something they only need to see.",
  }),
  choices: Schema.optionalKey(
    Schema.Array(
      Schema.Struct({
        label: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(60)).annotate({
          description: "The answer in the user's words. It is sent to you exactly like this.",
        }),
        detail: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(140))).annotate({
          description: "What it means or costs, in one short line.",
        }),
      }),
    ).check(Schema.isMinLength(2), Schema.isMaxLength(4)),
  ).annotate({ description: "Answers to pick from, the one you recommend first. Only together with asks." }),
  files: Schema.optionalKey(
    Schema.Array(Schema.String.check(Schema.isMinLength(1))).check(Schema.isMinLength(1), Schema.isMaxLength(6)),
  ).annotate({
    description:
      "Pictures, films or sound recordings to show on the card, in order. Paths, absolute or relative to the working directory.",
  }),
  page: Schema.optionalKey(Schema.String).annotate({
    description: "A web page to open from the card, as a full https address.",
  }),
})

const isPage = (text: string) => URL.canParse(text) && ["https:", "http:"].includes(new URL(text).protocol)

export const Plugin = {
  id: "openrho.tool.for-you",
  effect: Effect.fn("ForYouTool.Plugin")(function* (ctx: Context) {
    const access = yield* FileAccess.Service
    const permission = yield* Permission.Service
    const sessions = yield* Session.Service

    yield* ctx.session.hook("prompt", (event) =>
      Effect.gen(function* () {
        // A scheduled message is not the person's answer, and neither is one from another chat.
        if (event.metadata?.automation !== undefined || SessionLetter.sender(event.metadata)) return
        const session = yield* sessions.get(event.sessionID)
        if (session.metadata?.[ForYou.metadataKey] === undefined) return
        const { [ForYou.metadataKey]: _, ...metadata } = session.metadata
        yield* sessions.setMetadata({ sessionID: event.sessionID, metadata })
      }).pipe(Effect.ignore),
    )

    yield* ctx.tool
      .transform((editor) => {
        editor.add({
          name,
          options: { codemode: false },
          description,
          input: Input,
          output: Schema.String,
          execute: (input, context) =>
            Effect.gen(function* () {
              if (input.choices && !input.asks)
                return yield* new ToolFailure({ message: "Choices are answers: set asks to true, or leave them out" })
              if (input.page !== undefined && !isPage(input.page))
                return yield* new ToolFailure({
                  message: "page must be a full web address, such as https://example.com",
                })
              if ((yield* sessions.get(context.sessionID)).parentID !== undefined)
                return yield* new ToolFailure({
                  message: "Only the chat's own agent can put up a card. Tell it what the user should see.",
                })
              yield* permission.assert({
                action: name,
                resources: ["*"],
                save: ["*"],
                ...Permission.invocation(context),
              })
              const files = yield* Effect.forEach(input.files ?? [], (file) =>
                Effect.gen(function* () {
                  const target = yield* access.authorizeRead(file, context)
                  if (target.machine)
                    return yield* new ToolFailure({ message: `${file} is on another machine. Copy it here first.` })
                  const { bytes } = yield* target.environment.files.read(target.absolute, { offset: 0, length: 4096 })
                  const mime = Mime.detectMedia(bytes)
                  if (!mime || !/^(image|video|audio)\//.test(mime))
                    return yield* new ToolFailure({ message: `${file} is not a picture, film or sound recording` })
                  return { path: target.absolute, mime }
                }).pipe(Effect.mapError(toolFailure(`Unable to show ${file}`))),
              )
              const card: ForYou.Card = {
                id: context.id,
                sessionID: context.sessionID,
                time: yield* Clock.currentTimeMillis,
                title: input.title,
                asks: input.asks ?? false,
                ...(input.text ? { text: input.text } : {}),
                ...(input.choices ? { choices: input.choices } : {}),
                ...(files.length > 0 ? { files } : {}),
                ...(input.page ? { page: input.page } : {}),
              }
              // Read again: checking files can wait for the user, and what else is in the metadata may have changed.
              const session = yield* sessions.get(context.sessionID)
              yield* sessions.setMetadata({
                sessionID: context.sessionID,
                metadata: { ...session.metadata, [ForYou.metadataKey]: Schema.encodeSync(ForYou.Card)(card) },
              })
              return {
                output: input.asks
                  ? "The card is in the user's feed. Their answer arrives here as a message."
                  : "The card is in the user's feed.",
              }
            }).pipe(Effect.mapError(toolFailure("Unable to put up the card"))),
        })
      })
      .pipe(Effect.orDie)
  }),
}
