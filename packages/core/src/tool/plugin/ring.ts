export * as RingTool from "./ring.js"

import { ToolFailure } from "@openrho/ai/effect"
import type { Context as PluginContext } from "@openrho/plugin/effect/plugin"
import { ForYou } from "@openrho/schema/for-you"
import { Ring } from "@openrho/schema/ring"
import { Clock, Context, Duration, Effect, Option, Schema, Semaphore } from "effect"
import { toolFailure } from "../runtime.js"
import { Form } from "../../form.js"
import { NoticeRules } from "../../notice-rules.js"
import { Permission } from "../../permission.js"
import { Session } from "../../session.js"

export const name = "call"

/** How long one ring lasts before it counts as missed. */
export const RingsFor = Context.Reference<Duration.Duration>("@openrho/Ring/RingsFor", {
  defaultValue: () => Duration.seconds(45),
})

/** After "not now" or a missed ring the same agent may not ring again for this long. */
export const HeldFor = Context.Reference<Duration.Duration>("@openrho/Ring/HeldFor", {
  defaultValue: () => Duration.minutes(10),
})

/** Until when each agent stays silent, for every chat in this engine. */
export const Held = Context.Reference<Map<string, number>>("@openrho/Ring/Held", { defaultValue: () => new Map() })

const NOT_RUNG =
  "Not rung: they did not take your last ring, and that holds for a while. Put it on a card (for_you) and go on."

const NOT_WANTED =
  "Not rung: they want neither calls nor notes from you now. Say it in this chat and go on without them."

// One voice at a time, for every chat in this engine.
const line = Semaphore.makeUnsafe(1)

export const description = [
  "Rings the user, like a phone call, and waits for their answer. Use it only when you cannot go on without them now.",
  "Anything that can wait goes on a card (for_you) instead. Never ring to report progress or to say you are done.",
  "Say why in one plain sentence: it is what they see and hear before they answer.",
  "Never use a call to get a yes for something dangerous or costly: ask for that with the usual permission card.",
  "The result says what happened: their words, not now, or missed. After not now or missed, do not ring again about the same thing for 10 minutes.",
].join("\n")

export const Input = Schema.Struct({
  why: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(90)).annotate({
    description: "Why you are ringing, in one plain sentence. At most 90 characters.",
  }),
})

export const Plugin = {
  id: "openrho.tool.ring",
  effect: Effect.fn("RingTool.Plugin")(function* (ctx: PluginContext) {
    const forms = yield* Form.Service
    const rules = yield* NoticeRules.Service
    const permission = yield* Permission.Service
    const sessions = yield* Session.Service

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
              if ((yield* sessions.get(context.sessionID)).parentID !== undefined)
                return yield* new ToolFailure({ message: "Only the chat's own agent can ring the user." })
              const leave = Effect.fnUntraced(function* (text: string) {
                const session = yield* sessions.get(context.sessionID)
                const before = session.metadata?.[ForYou.metadataKey]
                // A chat holds one card. One that still asks stays, and hears of the call.
                const asking = ForYou.waits(session.metadata, context.sessionID)
                  ? Schema.decodeUnknownSync(ForYou.Card)(before)
                  : undefined
                const missed: ForYou.Card = {
                  id: context.id,
                  sessionID: context.sessionID,
                  time: yield* Clock.currentTimeMillis,
                  title: input.why,
                  text,
                  asks: true,
                }
                const card = asking
                  ? { ...asking, text: [asking.text, `You also missed a call: ${input.why}`].filter(Boolean).join("\n\n") }
                  : missed
                yield* sessions.setMetadata({
                  sessionID: context.sessionID,
                  metadata: { ...session.metadata, [ForYou.metadataKey]: Schema.encodeSync(ForYou.Card)(card) },
                })
              })
              // What the person chose, in Settings or on the orb, with the quiet hours counted in.
              const instead = Effect.fnUntraced(function* (may: "notes" | "off") {
                if (may === "off") return { output: NOT_WANTED }
                yield* leave("It wanted to call. You take no calls from it now.")
                return { output: "Not rung: they take no calls from you now. A card with your words waits in their For You feed. Go on without them." }
              })
              const may = yield* rules.may(context.agent)
              if (may === "off" || may === "notes") return yield* instead(may)
              const held = yield* Held
              const quiet = Effect.map(
                Clock.currentTimeMillis,
                (now) => (held.get(context.agent) ?? 0) > now,
              )
              if (yield* quiet) return { output: NOT_RUNG }
              // Who may ring is the user's own rule, one for each agent.
              yield* permission.assert({
                action: name,
                resources: [context.agent],
                save: [context.agent],
                metadata: { why: input.why },
                ...Permission.invocation(context),
              })
              const rings = yield* RingsFor
              const holds = yield* HeldFor
              const hold = Effect.map(Clock.currentTimeMillis, (now) =>
                held.set(context.agent, now + Duration.toMillis(holds)),
              )
              const state = yield* line.withPermits(1)(
                Effect.gen(function* () {
                  // Asked again here, after the permission card and the wait for its turn: the person may have chosen
                  // otherwise meanwhile, or not taken the ring before it.
                  const now = yield* rules.may(context.agent)
                  if (now === "off" || now === "notes") return now
                  if (yield* quiet) return "quiet" as const
                  const result = yield* forms
                    .ask({
                    sessionID: context.sessionID,
                    title: input.why,
                    metadata: { kind: Ring.kind, who: context.agent, why: input.why },
                    fields: [
                      {
                        key: "answer",
                        type: "string",
                        title: input.why,
                        // What a client shows as it is, as the terminal does: none of these promises a voice. The
                        // desktop card, which has one, sends its own answer.
                        options: [Ring.OPENED, Ring.LATER].map((value) => ({ value, label: value })),
                        custom: true,
                      },
                    ],
                  })
                    // Running out of time interrupts the ask, which takes the ring down.
                    .pipe(Effect.timeoutOption(rings))
                  const taken =
                    Option.isSome(result) &&
                    result.value.status !== "cancelled" &&
                    result.value.answer.answer !== Ring.LATER
                  if (!taken) yield* hold
                  return result
                }),
              )
              if (state === "quiet") return { output: NOT_RUNG }
              if (state === "off" || state === "notes") return yield* instead(state)

              if (Option.isNone(state)) {
                if ((yield* rules.may(context.agent)) === "off")
                  return { output: "Missed: nobody answered. They want no notes, so none was left." }
                yield* leave("You missed this call.")
                return { output: "Missed: nobody answered. A card with your words waits in their For You feed." }
              }

              if (state.value.status === "cancelled")
                return { output: state.value.message ?? "They declined the call." }
              const said = String(state.value.answer.answer ?? "")
              if (said === Ring.ANSWERED)
                return { output: "They picked up. Say what you need in this chat now, in a few plain sentences: it is read aloud to them, and what they say comes back as messages." }
              if (said === Ring.LATER) return { output: "Not now. They ask to be called again in 10 minutes." }
              return { output: said ? `They answered: ${said}` : "They answered without saying anything." }
            }).pipe(Effect.mapError(toolFailure("Unable to ring"))),
        })
      })
      .pipe(Effect.orDie)
  }),
}
