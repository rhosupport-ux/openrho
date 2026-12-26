export * as SkillRepeatTool from "./skill-repeat.js"

import { ToolFailure } from "@openrho/ai/effect"
import type { Context } from "@openrho/plugin/effect/plugin"
import { Skill } from "@openrho/schema/skill"
import { FSUtil } from "@openrho/util/fs-util"
import { Global } from "@openrho/util/global"
import { DateTime, Effect, Option, Schema } from "effect"
import { Form } from "../../form.js"
import { Location } from "../../location.js"
import { isMaintenanceSession } from "../../plugin/home-memory.js"
import { Permission } from "../../permission.js"
import { QuestionLetter } from "../../question-list/letter.js"
import { SessionMemory } from "../../rho/memory.js"
import { credentialValues, redact } from "../../rho/memory/scrub.js"
import { Session } from "../../session.js"
import { SessionBeside } from "../../session/beside.js"
import { SessionLetter } from "../../session/letter.js"
import type { SessionMessage } from "../../session/message.js"
import { SessionSchema } from "../../session/schema.js"
import { SkillOwn } from "../../skill/own.js"
import { CancelledError } from "./question.js"

export const name = "skill_from_repeats"
export const YES = "Make it a skill"
export const LATER = "Not now"
export const NEVER = "Don't ask again"

const CHATS = 2
const SHORTEST = 8
const DECLINED = "declined"

const Saying = Schema.Struct({
  note: Schema.String.annotate({ description: "The chat's note from vault_search, such as openrho:ses_..." }),
  words: Schema.String.annotate({ description: "The person's own words in that chat, copied exactly" }),
})
type Saying = typeof Saying.Type
/** A no is kept with the skill's name too: the same lesson comes back in other words. */
const Declined = Schema.Struct({ ...Saying.fields, skill: Schema.optional(Schema.String) })
const decodeDeclined = Schema.decodeUnknownOption(Schema.Array(Declined))

export const description = `Offer to make a skill out of a lesson that keeps coming back. When the person corrects you, or a mistake comes back, look with vault_search whether they said the same in earlier chats. If they did in at least ${CHATS}, finish the work at hand, then call this once. The person sees their own words, the days and the whole skill, and decides; nothing is saved without their yes. Only what the person wrote counts, not what you or another agent wrote, and not the chat you are in.`

export const Plugin = {
  id: "openrho.tool.skill-repeat",
  effect: Effect.fn("SkillRepeatTool.Plugin")(function* (ctx: Context) {
    const memory = yield* SessionMemory.Service
    const location = yield* Location.Service
    const store = memory.store
    if (!store || location.workspaceID !== undefined) return
    const sessions = yield* Session.Service
    const forms = yield* Form.Service
    const permission = yield* Permission.Service
    const services = yield* Effect.context<FSUtil.Service | Global.Service>()

    /** The times a message of the person's in this chat holds the words. */
    const written = Effect.fnUntraced(function* (sessionID: SessionSchema.ID, text: string) {
      const messages = yield* sessions.messages({ sessionID }).pipe(Effect.orElseSucceed(() => []))
      const words = plain(text)
      return messages.flatMap((message) =>
        message.type === "user" &&
        byPerson(message) &&
        plain(SessionBeside.spoken(QuestionLetter.answered(message))).includes(words)
          ? [DateTime.toEpochMillis(message.time.created)]
          : [],
      )
    })

    /** When the person wrote these words in that chat. The chat itself is asked, never the model. */
    const said = Effect.fnUntraced(function* (seen: Saying, owner: string) {
      const note = noteOf(seen.note)
      const found = yield* SessionMemory.action(() => (store.owns(note, owner) ? store.entry(note) : undefined)).pipe(
        Effect.orElseSucceed(() => undefined),
      )
      if (!found || !("sessionID" in found)) return []
      const sessionID = SessionSchema.ID.make(found.sessionID)
      // What stands as the person's message in a helper's chat was written by the agent that started it, and in the
      // memory's maintenance chat by the engine, which quotes both sides of other chats.
      const session = yield* sessions.get(sessionID).pipe(Effect.option)
      if (Option.isNone(session) || session.value.parentID !== undefined) return []
      if (isMaintenanceSession(session.value.metadata)) return []
      // A branch repeats the messages of the chat it came from, with their old times. Only what was said in it after
      // it was made is its own: a saying counts once, in the chat it was said in.
      const since = session.value.fork ? DateTime.toEpochMillis(session.value.time.created) : 0
      return (yield* written(sessionID, seen.words)).filter((at) => at >= since)
    })

    /**
     * A card from a helper's or the maintenance chat, or in a turn that a clock, another chat's letter or a goal
     * started or carried on, waits for nobody.
     */
    const unattended = Effect.fnUntraced(function* (sessionID: SessionSchema.ID) {
      const session = yield* sessions.get(sessionID).pipe(Effect.option)
      if (Option.isSome(session) && session.value.parentID !== undefined) return true
      if (Option.isSome(session) && isMaintenanceSession(session.value.metadata)) return true
      const [last] = yield* sessions
        .messages({ sessionID, type: "user", limit: 1 })
        .pipe(Effect.orElseSucceed(() => []))
      if (last?.type !== "user" || !byPerson(last)) return true
      // A goal's note carries the loop on by itself, and so does a restart: nobody is there to answer the card,
      // whether or not the person's turn had ended. What the engine writes into a turn that is still running (the
      // output limit, a reset, a command that ended) changes nothing.
      const notes = yield* sessions.messages({ sessionID, type: "synthetic" }).pipe(Effect.orElseSucceed(() => []))
      const since = notes.filter(
        (note) => note.type === "synthetic" && !note.metadata?.instruction && later(note, last),
      )
      if (!since.length) return false
      if (since.some((note) => note.metadata?.goalID !== undefined || note.metadata?.notice === "restart")) return true
      // The turn's end is its idle marker, not a step's finish: a step can end with a tool call the turn carries on,
      // or with an error the engine retries. Only a note after an idle marker woke the chat; one that lands while the
      // person's turn runs belongs to it.
      const idles = yield* sessions.messages({ sessionID, type: "idle" }).pipe(Effect.orElseSucceed(() => []))
      if (idles.length) {
        const ended = idles.filter((idle) => later(idle, last))
        return since.some((note) => ended.some((idle) => later(note, idle)))
      }
      // A session from before idle markers: its answers' finish is all there is to go by.
      const answers = yield* sessions.messages({ sessionID, type: "assistant" }).pipe(Effect.orElseSucceed(() => []))
      const closed = answers.filter((answer) => later(answer, last) && isEnd(answer))
      return since.some((note) => closed.some((answer) => later(note, answer)))
    })

    yield* ctx.tool
      .transform((editor) =>
        editor.add({
          name,
          options: { codemode: false, permission: "question" },
          description,
          input: Schema.Struct({
            name: Skill.Draft.fields.name.annotate({
              description: "At most 80 characters. Agents choose the skill by it, so say when it helps",
            }),
            text: Skill.Draft.fields.text.annotate({
              description: "The skill in Markdown: what to do, step by step, and why",
            }),
            seen: Schema.Array(Saying).annotate({ description: "One entry for each earlier chat" }),
          }),
          output: Schema.String,
          execute: Effect.fnUntraced(function* (input, context) {
            if (!(yield* memory.enabled)) return yield* new ToolFailure({ message: "Memory is off." })
            if (yield* unattended(context.sessionID))
              return yield* new ToolFailure({ message: "The person is not here to be asked. Leave it." })
            const seen = input.seen.map((item) => ({ note: noteOf(item.note), words: item.words.trim() }))
            if (seen.some((item) => plain(item.words).length < SHORTEST))
              return yield* new ToolFailure({ message: "Copy a whole sentence of the person for each chat." })
            const earlier = seen.filter((item) => item.note !== noteOf(context.sessionID))
            const owner = yield* memory.owner(context.sessionID, context.agent)
            const proof = yield* Effect.forEach(earlier, (item) =>
              said(item, owner).pipe(Effect.map((at) => ({ ...item, at }))),
            )
            const wrong = proof.find((item) => item.at.length === 0)
            if (wrong)
              return yield* new ToolFailure({
                message: `The person did not write these words in ${wrong.note}. Copy them exactly from a message of theirs; for a branched chat, name the chat they were first said in.`,
              })
            // Copies with no branch mark (history brought over from before) still share their times: one saying.
            const chats = proof.reduce<typeof proof>((kept, item) => {
              if (kept.some((other) => other.note === item.note)) return kept
              const at = item.at.filter((time) => !kept.some((other) => other.at.includes(time)))
              return at.length ? [...kept, { ...item, at }] : kept
            }, [])
            if (chats.length < CHATS)
              return yield* new ToolFailure({
                message: `The person has to have said it in at least ${CHATS} earlier chats, not counting this one.`,
              })
            const draft = { name: clean(input.name), text: clean(input.text) }
            if (yield* SkillOwn.has(draft.name).pipe(Effect.provide(services)))
              return yield* new ToolFailure({ message: "That is a skill already. Nothing to ask." })
            // What is kept of a no is covered like the card: a key the person typed is not written down again.
            const covered = chats.map(({ note, words }) => ({ note, words: clean(words), skill: draft.name }))
            const declined = Option.getOrElse(decodeDeclined(yield* ctx.storage.get(DECLINED)), () => [])
            if (
              declined.some(
                (old) => plain(old.skill ?? "") === plain(draft.name) || covered.some((item) => same(old, item)),
              )
            )
              return yield* new ToolFailure({ message: "The person does not want to be asked about this again." })
            // Asked only once there is a card to show: a permission card too waits for somebody.
            yield* permission
              .assert({ action: "question", resources: ["*"], ...Permission.invocation(context) })
              .pipe(Effect.mapError((error) => new ToolFailure({ message: "Nobody can be asked here.", error })))
            const answer = yield* forms
              .ask({
                sessionID: context.sessionID,
                title: "Questions",
                metadata: { kind: "question", tool: { messageID: context.messageID, id: context.id } },
                fields: [
                  {
                    key: "q0",
                    title: "New skill",
                    description: card(draft, chats),
                    type: "string",
                    options: [
                      {
                        value: YES,
                        label: YES,
                        description: "It stands under Skills, Yours. You can change it there.",
                      },
                      { value: LATER, label: LATER, description: "Nothing is saved." },
                      {
                        value: NEVER,
                        label: NEVER,
                        description: "Nothing is saved, and this one is not offered again.",
                      },
                    ],
                    custom: true,
                  },
                ],
              })
              .pipe(Effect.orDie)
            // A closed card ends the step, as the question tool's does (see tool/AGENTS.md).
            if (answer.status === "cancelled" && answer.message !== undefined)
              return yield* new ToolFailure({ message: answer.message })
            if (answer.status === "cancelled") return yield* Effect.die(new CancelledError())
            const choice = String(answer.answer.q0 ?? LATER)
            if (choice === LATER) return { output: "Not now. Nothing was saved. Do not offer it again in this chat." }
            if (choice === NEVER) {
              yield* ctx.storage.set(DECLINED, [...declined, ...covered])
              return { output: "The person does not want this skill. Nothing was saved. Do not offer it again." }
            }
            if (choice !== YES)
              return {
                output: `Nothing was saved. The person answered: ${choice}\nChange the skill, then offer it once more.`,
              }
            const id = yield* SkillOwn.add(draft).pipe(
              Effect.provide(services),
              Effect.mapError((error) => new ToolFailure({ message: "The skill could not be saved.", error })),
            )
            return { output: `Saved as the skill "${id}". New chats have it.` }
          }),
        }),
      )
      .pipe(Effect.orDie)
  }),
}

/** Sent by the person: not by a clock, not another chat's letter, not a goal's kickoff. */
const byPerson = (message: SessionMessage.User) =>
  !message.metadata?.automation && !SessionLetter.sender(message.metadata) && message.metadata?.goalID === undefined

/** The answer that closed a turn: not one that goes on with a local tool's result or past the output limit, nor one retried. */
const isEnd = (message: SessionMessage.Info) =>
  message.type === "assistant" &&
  message.retry === undefined &&
  (message.error !== undefined ||
    (message.finish !== undefined &&
      message.finish !== "tool-calls" &&
      message.finish !== "length" &&
      !(message.finish === "stop" && message.content.some((part) => part.type === "tool" && part.executed !== true))))

const later = (a: SessionMessage.Info, b: SessionMessage.Info) =>
  DateTime.toEpochMillis(a.time.created) > DateTime.toEpochMillis(b.time.created)

const noteOf = (note: string) => (note.includes(":") ? note : `openrho:${note}`)

const plain = (text: string) =>
  text.normalize("NFKC").replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, " ").trim().toLowerCase()

/** The same lesson, whichever chats it was found in this time. */
const same = (a: Saying, b: Saying) =>
  plain(a.words).includes(plain(b.words)) || plain(b.words).includes(plain(a.words))

const clean = (text: string) => redact(text, credentialValues(text, true)).trim()

function card(draft: { name: string; text: string }, chats: readonly (Saying & { at: readonly number[] })[]) {
  const day = new Intl.DateTimeFormat("en", { month: "short", day: "numeric" })
  return [
    `You said this in ${chats.length} earlier chats:`,
    chats.map((item) => `- ${day.format(item.at[0])}: “${clean(item.words).replace(/\s+/g, " ")}”`).join("\n"),
    `Make it a skill, so every new chat knows it? This is all of it:`,
    `**${draft.name}**`,
    draft.text,
  ].join("\n\n")
}
