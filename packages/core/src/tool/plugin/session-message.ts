export * as SessionMessageTool from "./session-message.js"

import { ToolFailure } from "@openrho/ai/effect"
import type { Context } from "@openrho/plugin/effect/plugin"
import { Agent } from "@openrho/schema/agent"
import { AbsolutePath } from "@openrho/schema/schema"
import { Effect, Option, Schema } from "effect"
import { FileAccess } from "../../file-access.js"
import { Guard } from "../../guard.js"
import { Location } from "../../location.js"
import { Permission } from "../../permission.js"
import { Session } from "../../session.js"
import { SessionLetter } from "../../session/letter.js"
import { toolFailure } from "../runtime.js"

export const SendInput = Schema.Struct({
  sessionID: Session.ID.annotate({ description: "The chat to write to, from tools.openrho.session.search." }),
  text: Schema.String.check(Schema.isMinLength(1)).annotate({
    description:
      "What to tell it. It knows nothing of this chat, so say what it needs. To get an answer, ask it to write back to this chat with tools.openrho.session.send.",
  }),
  after: Schema.optionalKey(Schema.Boolean).annotate({
    description: "While it works: true waits for the end of its turn, false (default) joins the turn it is in.",
  }),
})

export const StartInput = Schema.Struct({
  text: Schema.String.check(Schema.isMinLength(1)).annotate({
    description: "The first message. The new chat knows nothing of this one, so say all it needs.",
  }),
  title: Schema.optionalKey(Schema.String).annotate({ description: "A short name for the chat list." }),
  directory: Schema.optionalKey(Schema.String).annotate({
    description: "The folder it works in, absolute or relative to this chat's. Omit for the same folder.",
  }),
  agent: Schema.optionalKey(Schema.String).annotate({ description: "Omit for this chat's agent." }),
})

const Sent = Schema.Struct({
  sessionID: Session.ID,
  messageID: Schema.String,
  working: Schema.Boolean.annotate({ description: "Whether the chat was working when the message came." }),
})
const Started = Schema.Struct({ sessionID: Session.ID })

export const Plugin = {
  id: "openrho.tool.session-message",
  effect: Effect.fn("SessionMessageTool.Plugin")(function* (ctx: Context) {
    const sessions = yield* Session.Service
    const permission = yield* Permission.Service
    const guard = yield* Guard.Service
    const access = yield* FileAccess.Service

    // Only a person's next word ends what another chat's words began: a timer may have been set by those very words.
    yield* ctx.session.hook("prompt", (event) =>
      Effect.gen(function* () {
        if (event.metadata?.[SessionLetter.fromKey] !== undefined || event.metadata?.automation !== undefined) return
        yield* SessionLetter.personSpoke(sessions, event.sessionID)
      }).pipe(Effect.ignore),
    )

    const allowed = Effect.fnUntraced(function* (
      context: Parameters<typeof Permission.invocation>[0],
      resource: string,
      message: string,
    ) {
      const target = resource === "new" ? undefined : yield* sessions.get(Session.ID.make(resource)).pipe(Effect.option)
      const chat = target && Option.isSome(target) ? (target.value.title ?? resource) : resource
      yield* SessionLetter.allowed(permission, Permission.invocation(context), resource, { chat, message })
      return { sessionID: context.sessionID, state: yield* guard.state(context.sessionID) }
    })

    yield* ctx.tool
      .transform((editor) => {
        editor.add({
          name: "send",
          description:
            "Write to another of the user's chats, also while it works, to steer it or to hand something over. Returns at once; an answer comes later as a message in this chat, if you asked for one. The other chat sees that the message comes from this chat and not from the user, and it can't be used to give permission. For help with your own task use a subagent instead.",
          input: SendInput,
          output: Sent,
          options: { namespace: "openrho.session", codemode: true },
          execute: (input, context) =>
            Effect.gen(function* () {
              const from = yield* allowed(context, input.sessionID, input.text)
              const sent = yield* SessionLetter.send(sessions, {
                from,
                to: input.sessionID,
                text: input.text,
                after: input.after,
              })
              return {
                output: { sessionID: input.sessionID, messageID: sent.messageID, working: sent.working },
                metadata: { chat: { sessionID: input.sessionID, title: sent.title ?? "", kind: "sent" } },
              }
            }).pipe(Effect.mapError(toolFailure(`Unable to write to ${input.sessionID}`))),
        })
        editor.add({
          name: "start",
          description:
            "Open a new chat of its own and give it its first message. It stands in the user's list under this chat, works on its own and goes on when this one stops. Use it when the user wants separate chats side by side; for help with your own task use a subagent instead.",
          input: StartInput,
          output: Started,
          options: { namespace: "openrho.session", codemode: true },
          execute: (input, context) =>
            Effect.gen(function* () {
              const from = yield* allowed(context, "new", input.text)
              const own = (yield* sessions.get(context.sessionID)).agent
              // An agent of its own choosing may do more than this one: the same rules as for a helper.
              if (input.agent !== undefined && input.agent !== own)
                yield* permission.assert({
                  action: "subagent",
                  resources: [input.agent],
                  save: [input.agent],
                  ...Permission.invocation(context),
                })
              const directory =
                input.directory === undefined ? undefined : yield* access.authorizeRead(input.directory, context)
              if (directory?.machine)
                return yield* new ToolFailure({ message: "A chat on another machine has to be opened by the user." })
              const created = yield* SessionLetter.start(sessions, {
                from,
                text: input.text,
                title: input.title,
                location: directory && Location.Ref.make({ directory: AbsolutePath.make(directory.absolute) }),
                agent: input.agent === undefined ? undefined : Agent.ID.make(input.agent),
              })
              return {
                output: { sessionID: created.id },
                metadata: { chat: { sessionID: created.id, title: input.title ?? "", kind: "started" } },
              }
            }).pipe(Effect.mapError(toolFailure("Unable to open a new chat"))),
        })
      })
      .pipe(Effect.orDie)
  }),
}
