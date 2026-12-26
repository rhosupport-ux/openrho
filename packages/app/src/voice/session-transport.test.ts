import { expect, test } from "bun:test"
import type { OpenRhoEvent, SessionInfo } from "@openrho/client/promise"
import type { ServerCtx } from "@/runtime/server/runtime"
import { SessionTransport, spokenLead } from "./session-transport"
import { VoiceTools } from "./tools"
import type { VoiceEvent } from "./protocol"

const model = { providerID: "rho-card", id: "qwen3.5-9b" }

// SAFETY: the fixtures supply every session field the transport and voice tools read.
const main = {
  id: "ses_main",
  title: "Main",
  model,
  location: { directory: "/scratch" },
  time: { created: 1, updated: 1 },
} as SessionInfo

// SAFETY: a full fork retains the model and history reference in this fixture.
const side = {
  ...main,
  id: "ses_side",
  fork: { sessionID: main.id },
} as SessionInfo

type Prompt = {
  sessionID: string
  id: string
  text: string
  delivery?: "steer" | "queue"
  files?: { uri: string; name?: string }[]
}

type Catalog = {
  providerID: string
  id: string
  capabilities: { input: string[] }
  variants?: { id: string }[]
}

const seeing: Catalog[] = [{ providerID: "rho-card", id: "qwen3.5-9b", capabilities: { input: ["text", "image"] } }]

function setup(working = false, catalog: Catalog[] = seeing) {
  /** The chat whose ring was just answered, and what already stands in a chat when the talk opens. */
  const ring = { answered: "" }
  const written: unknown[] = []
  const prompts: Prompt[] = []
  const events: VoiceEvent[] = []
  const spoken: Array<{ key: string; text: string; follow?: boolean }> = []
  const soon: Array<{ type: string; now?: number }> = []
  // What the talk heard and said, in one line, so the order is visible.
  const order: string[] = []
  const interrupted: string[] = []
  const updates: Array<{ sessionID: string; permissions?: unknown[] }> = []
  const listeners = new Map<string, Set<(event: OpenRhoEvent) => void>>()
  let status = working ? "running" : "idle"
  let chosen: SessionInfo["model"]

  // SAFETY: the test double covers the exact API surface exercised below.
  // oxlint-disable-next-line anti-slop/no-chained-type-assertions
  const ctx = {
    sdk: {
      api: {
        session: {
          get: async ({ sessionID }: { sessionID: string }) => ({
            ...(sessionID === side.id ? side : main),
            ...(chosen ? { model: chosen } : {}),
          }),
          switchModel: async (input: { sessionID: string; model: SessionInfo["model"] }) => {
            chosen = input.model
            order.push(`think:${input.model?.variant ?? "own"} after ${prompts.length}`)
          },
          fork: async () => side,
          update: async (input: { sessionID: string; permissions?: unknown[] }) => {
            updates.push(input)
          },
          background: async () => undefined,
          interrupt: async ({ sessionID }: { sessionID: string }) => {
            interrupted.push(sessionID)
          },
          inbox: { list: async () => [] },
        },
        message: { list: async () => ({ data: [], cursor: {} }) },
        experimental: {
          session: {
            instructions: {
              entry: {
                put: async () => undefined,
              },
            },
          },
        },
      },
      event: {
        on: (type: string, listen: (event: OpenRhoEvent) => void) => {
          const all = listeners.get(type) ?? new Set<(event: OpenRhoEvent) => void>()
          all.add(listen)
          listeners.set(type, all)

          return () => all.delete(listen)
        },
      },
    },
    data: {
      session: {
        status: () => status,
        get: (id: string) => (id === side.id ? side : id === main.id ? main : undefined),
        remember: () => {},
        root: (id: string) => id,
        message: { list: () => written },
        input: { has: () => false },
        permission: { list: () => [] },
        form: { list: () => [] },
        prompt: async (input: Prompt) => {
          prompts.push(input)
        },
      },
      location: { model: { list: () => catalog }, agent: { list: () => [] } },
    },
  } as unknown as ServerCtx

  const tools = new VoiceTools(ctx, { open: async () => {}, tabs: () => [], allow: async () => true })

  const another = () =>
    new SessionTransport({
      ctx,
      tools,
      event: (event) => events.push(event),
      levels: () => {},
      dropped: () => {},
      speak: (key, text, follow) => {
        spoken.push({ key, text, ...(follow ? { follow } : {}) })
        order.push(`say:${key}`)
      },
      soon: (event) => {
        soon.push(event)
        order.push(event.type)
      },
      words: (line) => line,
      beside: () => {},
      lowered: () => {},
      called: (sessionID) => {
        if (ring.answered !== sessionID) return false
        ring.answered = ""

        return true
      },
    })

  const transport = another()

  const emit = (type: string, data: OpenRhoEvent["data"]) => {
    if (type.startsWith("session.execution.")) status = "idle"

    // SAFETY: each test supplies the exact data shape for the event type it emits.
    const event = { type, data } as OpenRhoEvent
    listeners.get(type)?.forEach((listen) => listen(event))
  }

  return {
    another,
    ctx,
    emit,
    events,
    interrupted,
    order,
    prompts,
    ring,
    soon,
    spoken,
    tools,
    transport,
    written,
  }
}

async function until<T>(read: () => T | false | undefined) {
  for (let pass = 0; pass < 50; pass++) {
    const value = read()

    if (value) return value
    await Promise.resolve()
  }
}

test("a talk asks the chat's model for the least thinking, and gives the chat its own level back", async () => {
  const run = setup(false, [{ ...seeing[0]!, variants: [{ id: "low" }, { id: "high" }] }])

  await run.transport.join(main, "")
  run.transport.say("How many lines are there?")
  await until(() => run.prompts.length === 1)
  expect(run.order).toContain("think:low after 0")

  run.emit("session.execution.succeeded", { sessionID: main.id } as OpenRhoEvent["data"])
  expect(await until(() => run.order.includes("think:own after 1"))).toBe(true)
})

test("an idle call sends the spoken words to the same thread unchanged", async () => {
  const run = setup()
  await run.transport.join({ id: main.id, title: main.title }, "")
  run.transport.say("  Explain this failure.  ")
  await until(() => run.prompts.length === 1)

  expect(run.prompts).toEqual([
    { sessionID: main.id, id: run.prompts[0]!.id, text: "Explain this failure.", delivery: "queue" },
  ])
  expect(run.tools.replies.pending(main.id)).toEqual([run.prompts[0]!.id])
  expect(run.events[0]).toEqual({ type: "session.input_transcript.delta", delta: "Explain this failure." })
})

test("the full reply stays visible but only its lead is spoken", () => {
  const run = setup()
  const text = "The build failed in the parser. The input is missing a closing brace. Details follow in the chat."

  run.transport.answer({
    sessionID: main.id,
    promptID: "msg_prompt",
    messageID: "msg_answer",
    title: "Main",
    instruction: "Explain this failure.",
    text,
  })

  expect(run.events[0]).toEqual({ type: "session.output_transcript.delta", delta: text })
  expect(run.spoken).toEqual([
    { key: "msg_answer", text: "The build failed in the parser. The input is missing a closing brace." },
  ])
})

test("closing drops late prompts, notes and sends", async () => {
  const run = setup(true)
  await run.transport.join({ id: main.id, title: main.title }, "")
  await run.transport.close()
  run.transport.say("Do not send this")
  run.emit("session.execution.failed", { sessionID: main.id, error: {} })
  await until(() => false)

  expect(run.prompts).toEqual([])
  expect(run.transport.canSend).toBe(false)
  expect(run.spoken).toEqual([])
})

test("spoken lead removes code and bounds long answers", () => {
  expect(spokenLead("```ts\ndeleteEverything()\n```\nDone. Nothing was changed.")).toBe("Done. Nothing was changed.")

  const lead = spokenLead(`${"plain words ".repeat(100)}.`)
  expect(lead.length).toBeLessThanOrEqual(360)
  expect(lead.endsWith("…")).toBe(true)
})

const retry = (attempt: number, sessionID = main.id) => ({
  sessionID,
  assistantMessageID: "msg_answer",
  attempt,
  at: 1,
  error: {},
})

test("a model that does not answer a talk is told and let go after one more try", async () => {
  const run = setup()
  await run.transport.join({ id: main.id, title: main.title }, "")
  run.transport.say("Are you there?")
  await Bun.sleep(1)
  run.emit("session.retry.scheduled", retry(2))
  expect(run.interrupted).toEqual([])
  run.emit("session.retry.scheduled", retry(3))
  run.emit("session.retry.scheduled", retry(4))
  await Bun.sleep(1)
  expect(run.interrupted).toEqual([main.id])
  run.emit("session.execution.interrupted", { sessionID: main.id, reason: "user" })
  expect(run.spoken.map((line) => line.text)).toEqual([
    "The model does not answer right now. Say it again, or pick another model.",
  ])
})

test("an old silent run's interruption after the next answer began is not 'the chat was interrupted'", async () => {
  const run = setup()
  await run.transport.join({ id: main.id, title: main.title }, "")
  run.transport.say("Hello")
  await Bun.sleep(1)

  // The model is silent: the talk gives up on the run and interrupts it.
  run.emit("session.retry.scheduled", retry(3))
  await Bun.sleep(1)
  expect(run.interrupted).toEqual([main.id])

  // The person asks again; the new answer begins before the old interruption lands.
  run.transport.say("Again")
  await Bun.sleep(1)
  run.emit("session.step.started", { sessionID: main.id, assistantMessageID: "msg_b" })
  run.emit("session.execution.interrupted", { sessionID: main.id, reason: "user" })

  expect(run.spoken.map((line) => line.text)).toEqual([
    "The model does not answer right now. Say it again, or pick another model.",
  ])
})

test("work the talk did not ask for goes on trying", async () => {
  const run = setup()
  await run.transport.join({ id: main.id, title: main.title }, "")
  run.emit("session.retry.scheduled", retry(5))
  run.transport.say("Hello")
  await Bun.sleep(1)
  run.emit("session.text.delta", { sessionID: main.id, assistantMessageID: "msg_a", ordinal: 0, delta: "Hi" })
  run.emit("session.execution.succeeded", { sessionID: main.id })
  run.emit("session.retry.scheduled", retry(5))
  await Bun.sleep(1)
  expect(run.interrupted).toEqual([])
  expect(run.spoken).toEqual([])
})

test("a question tells the talk it may say something while it thinks, and the answer ends that", async () => {
  const run = setup()
  await run.transport.join({ id: main.id, title: main.title }, "")
  run.transport.say("Explain this failure.")
  await until(() => run.prompts.length === 1)

  expect(run.soon).toEqual([{ type: "asked", now: expect.any(Number) }])

  run.transport.answer({
    sessionID: main.id,
    promptID: "msg_prompt",
    messageID: "msg_answer",
    title: "Main",
    instruction: "Explain this failure.",
    text: "The build failed in the parser.",
  })

  expect(run.order).toEqual(["asked", "answered", "say:msg_answer"])
})

test("a model that does not answer ends the waiting before it says why", async () => {
  const run = setup()
  await run.transport.join({ id: main.id, title: main.title }, "")
  run.transport.say("Are you there?")
  await Bun.sleep(1)
  run.emit("session.retry.scheduled", retry(3))
  await Bun.sleep(1)

  expect(run.order.at(-2)).toBe("answered")
  expect(run.order.at(-1)?.startsWith("say:model-silent-")).toBe(true)
})

test("a talk that cannot send asks for nothing, and closing ends the waiting", async () => {
  const run = setup()
  await run.transport.join({ id: main.id, title: main.title }, "")
  await run.transport.close()
  run.transport.say("Do not send this")

  expect(run.soon.filter((event) => event.type === "asked")).toEqual([])
  expect(run.soon.at(-1)).toEqual({ type: "closed" })
})

test("the talk speaks for the chats it already speaks for, so they are not announced twice", async () => {
  const idle = setup()
  await idle.transport.join({ id: main.id, title: main.title }, "")
  expect(idle.transport.speaksFor()).toEqual([main.id])
  await idle.transport.close()
  expect(idle.transport.speaksFor()).toEqual([])
})

test("a number or a file name with a dot does not cut the start off an answer", () => {
  expect(spokenLead("It needs 3.5 GB of memory. The file README.md says so. More.")).toBe(
    "It needs 3.5 GB of memory. The file README.md says so.",
  )
  expect(spokenLead("**Yes**, it works.\n\n- one\n- two")).toBe("Yes, it works. one")
})

const words = (delta: string, assistantMessageID = "msg_answer", sessionID = main.id) => ({
  sessionID,
  assistantMessageID,
  ordinal: 0,
  delta,
})

const answered = (text: string, messageID = "msg_answer") => ({
  sessionID: main.id,
  promptID: "msg_prompt",
  messageID,
  title: "Main",
  instruction: "Hello",
  text,
})

async function asked() {
  const run = setup()
  await run.transport.join({ id: main.id, title: main.title }, "")
  run.transport.say("Hello")
  await until(() => run.prompts.length === 1)

  return run
}

test("an answer is read from its first sentence on, not when all of it is there", async () => {
  const run = await asked()
  run.emit("session.text.delta", words("It takes 3."))
  run.emit("session.text.delta", words("5 GB of memory."))
  expect(run.spoken).toEqual([])
  run.emit("session.text.delta", words(" The file `README.md"))
  expect(run.spoken.map((line) => line.text)).toEqual(["It takes 3.5 GB of memory."])
  run.emit("session.text.delta", words("` says so."))
  run.emit("session.text.delta", words(" And there is more. Much more."))
  const all = "It takes 3.5 GB of memory. The file `README.md` says so. And there is more. Much more."
  run.transport.answer(answered(all))
  expect(run.spoken).toEqual([
    { key: "msg_answer", text: "It takes 3.5 GB of memory.", follow: true },
    { key: "msg_answer:1", text: "The file README.md says so.", follow: true },
  ])
  expect(
    run.events.flatMap((event) => (event.type === "session.output_transcript.delta" ? [event.delta] : [])).join(""),
  ).toBe(all)
})

test.each([
  ["**Yes.** That is right.", "Yes."],
  ["The file `README.md` says so. More.", "The file README.md says so."],
  ["Run `npm test` now. Then look.", "Run npm test now."],
  ["__Done.__ Look. **Not yet", "Done. Look."],
  ["See [the page](http://x.test/a) first. Then go.", "See the page first."],
])("closed marks do not hold back a finished sentence: %s", async (written, first) => {
  const run = await asked()
  run.emit("session.text.delta", words(written))
  expect(run.spoken[0]?.text).toBe(first)
})

test.each(["**Not yet. Wait", "Read `a. b", "```sh\nrm. x", "See [the. page](http://x"])(
  "a mark still open holds back what stands in it: %s",
  async (written) => {
    const run = await asked()
    run.emit("session.text.delta", words(written))
    expect(run.spoken).toEqual([])
  },
)

test("a new question after a silent model is not told the chat was interrupted by the old run", async () => {
  const run = await asked()
  run.emit("session.retry.scheduled", retry(3))
  run.transport.say("Again")
  await Bun.sleep(1)
  run.emit("session.execution.interrupted", { sessionID: main.id, reason: "user" })
  expect(run.spoken.map((line) => line.text)).toEqual([
    "The model does not answer right now. Say it again, or pick another model.",
  ])
})

test("a short answer without a full stop is read when it has ended", async () => {
  const run = await asked()
  run.emit("session.text.delta", words("Yes"))
  run.emit("session.text.ended", { sessionID: main.id, assistantMessageID: "msg_answer", ordinal: 0, text: "Yes" })
  run.transport.answer(answered("Yes"))
  expect(run.spoken.map((line) => line.text)).toEqual(["Yes"])
})

test("the first words before its work are read, then the answer; what it says between is not", async () => {
  const run = await asked()
  run.emit("session.text.ended", { ...words(""), text: "Let me look at that." })
  run.emit("session.text.delta", words("Now I read the second file. ", "msg_two"))
  run.emit("session.text.delta", words("It is fixed. Go on.", "msg_three"))
  run.transport.answer(answered("It is fixed. Go on.", "msg_three"))
  expect(run.spoken.map((line) => line.text)).toEqual(["Let me look at that.", "It is fixed. Go on."])
})

test("somebody who cuts in hears nothing more of that answer", async () => {
  const run = await asked()
  run.emit("session.text.delta", words("First sentence. Second"))
  run.transport.cut()
  run.emit("session.text.delta", words(" sentence. Third."))
  run.transport.answer(answered("First sentence. Second sentence. Third."))
  expect(run.spoken.map((line) => line.text)).toEqual(["First sentence."])
})

test("after a second question, the rest of the first answer is not read as its answer", async () => {
  const run = await asked()
  run.emit("session.text.delta", words("The first answer. Still writing"))
  run.transport.cut()
  run.transport.say("Another question")
  await until(() => run.prompts.length === 2)
  run.emit("session.text.delta", words(" the first one. And more of it."))
  run.emit("session.text.ended", {
    ...words(""),
    text: "The first answer. Still writing the first one. And more of it.",
  })
  run.emit("session.text.delta", words("The second answer. Done", "msg_two"))

  expect(run.spoken.map((line) => line.text)).toEqual(["The first answer.", "The second answer."])
})

test("an answer that had begun but said nothing yet is not read for the next question", async () => {
  const run = await asked()
  run.emit("session.step.started", { sessionID: main.id, assistantMessageID: "msg_answer" })
  run.transport.say("Another question")
  await until(() => run.prompts.length === 2)
  run.emit("session.text.delta", words("About the first question. More."))
  run.emit("session.text.delta", words("The second answer. Done", "msg_two"))

  expect(run.spoken.map((line) => line.text)).toEqual(["The second answer."])
})

test("words of a chat the talk asked nothing are not read as they come", async () => {
  const run = await asked()
  run.emit("session.text.delta", words("Another chat speaks. More.", "msg_other", "ses_other"))
  expect(run.spoken).toEqual([])
})

test("a picture the person showed rides with the message, as the composer sends one", async () => {
  const run = setup()
  await run.transport.join({ id: main.id, title: main.title }, "")
  run.transport.say("What is this?", { data: "cGhvdG8=", mime: "image/png", name: "photo.png" })
  await until(() => run.prompts.length === 1)

  expect(run.prompts[0]?.text).toBe("What is this?")
  expect(run.prompts[0]?.files).toEqual([{ uri: "data:image/png;base64,cGhvdG8=", name: "photo.png" }])
})

test("a picture goes into a chat once: the chat keeps it, and every copy would take its room", async () => {
  const run = setup()
  const photo = { data: "cGhvdG8=", mime: "image/png" as const, name: "photo.png" }
  await run.transport.join({ id: main.id, title: main.title }, "")
  run.transport.say("What is this?", photo)
  await until(() => run.prompts.length === 1)
  run.transport.say("And the colour?", photo)
  await until(() => run.prompts.length === 2)
  run.transport.say("Pasted again?", { ...photo })
  await until(() => run.prompts.length === 3)
  run.transport.say("Now this one?", { ...photo, data: "b3RoZXI=", name: "other.png" })
  await until(() => run.prompts.length === 4)

  expect(run.prompts.map((prompt) => prompt.files?.map((file) => file.name))).toEqual([
    ["photo.png"],
    undefined,
    undefined,
    ["other.png"],
  ])
})

test("after a rejoin the chat is not given the picture it already holds", async () => {
  const run = setup()
  const photo = { data: "cGhvdG8=", mime: "image/png" as const, name: "photo.png" }
  await run.transport.join({ id: main.id, title: main.title }, "")
  run.transport.say("What is this?", photo)
  await until(() => run.prompts.length === 1)
  await run.transport.close()
  const again = run.another()
  await again.join({ id: main.id, title: main.title }, "")
  again.say("Still this one?", photo)
  await until(() => run.prompts.length === 2)

  expect(run.prompts.map((prompt) => prompt.files?.length ?? 0)).toEqual([1, 0])
})

test("a chat whose model cannot see pictures says so before one is put into its prompt", async () => {
  const blind = setup(false, [{ providerID: "rho-card", id: "qwen3.5-9b", capabilities: { input: ["text"] } }])
  await blind.transport.join({ id: main.id, title: main.title }, "")

  expect(blind.transport.canSee()).toBe(false)
})

test("a chat whose model reads pictures takes one", async () => {
  const run = setup()
  await run.transport.join({ id: main.id, title: main.title }, "")

  expect(run.transport.canSee()).toBe(true)
})

// SAFETY: each caller gives the fields its event's listener reads.
// oxlint-disable-next-line anti-slop/no-chained-type-assertions
const data = (fields: Record<string, string | number>) => fields as unknown as OpenRhoEvent["data"]

const says = (run: ReturnType<typeof setup>, id: string, text: string) => {
  const said = { sessionID: main.id, assistantMessageID: id }
  run.emit("session.step.started", data(said))
  run.emit("session.text.delta", data({ ...said, ordinal: 0, delta: text }))
  run.emit("session.text.ended", data({ ...said, ordinal: 0, text }))
}

test("after Answer the caller is heard once, and the person's words reach it, not a side chat", async () => {
  const run = setup(true, [{ ...seeing[0]!, variants: [{ id: "low" }] }])
  run.ring.answered = main.id
  await run.transport.join(main, "")

  says(run, "msg_why", "The build is broken. Shall I fix it?")
  expect(run.spoken.map((line) => line.text)).toEqual(["The build is broken.", "Shall I fix it?"])
  run.transport.say("Yes, fix it.")
  await until(() => run.prompts.length === 1)
  run.emit("session.execution.succeeded", data({ sessionID: main.id }))

  expect(run.prompts.map((prompt) => [prompt.sessionID, prompt.text])).toEqual([[main.id, "Yes, fix it."]])
  // The caller's own run is not slowed or sped, and its end is not told as news.
  expect(run.order.filter((step) => step.startsWith("think:"))).toEqual([])
  expect(run.spoken).toHaveLength(2)
})

// The caller can be faster than the microphone: its words then stand in the chat before the talk listens.
test("what the caller wrote before the talk opened is read, not what it wrote before it rang", async () => {
  const run = setup(true)
  run.ring.answered = main.id

  const wrote = (id: string, text: string, ...more: object[]) => ({
    id,
    type: "assistant",
    time: { created: 1, completed: 2 },
    content: [{ type: "text", text }, ...more],
  })

  run.written.push(wrote("msg_call", "Let me ring you.", { type: "tool", name: "call" }))
  run.written.push(wrote("msg_why", "The build is broken."))

  await run.transport.join(main, "")

  expect(run.spoken.map((line) => line.text)).toEqual(["The build is broken."])
})

test("nothing from before the ring is read when the caller has not written yet", async () => {
  const run = setup(true)
  run.ring.answered = main.id
  run.written.push({
    id: "msg_call",
    type: "assistant",
    time: { created: 1 },
    content: [
      { type: "text", text: "Let me ring you." },
      { type: "tool", name: "call" },
    ],
  })

  await run.transport.join(main, "")

  expect(run.spoken).toEqual([])
})

test("a talk already open goes with an answered ring to the caller", async () => {
  const run = setup(true)
  await run.transport.join(main, "")
  run.ring.answered = side.id

  run.transport.follow({ id: side.id })
  run.transport.say("I am here.")
  await until(() => run.prompts.length === 1)

  expect(run.prompts.map((prompt) => prompt.sessionID)).toEqual([side.id])
})

test("when the caller has taken the answer, the next words find it at work and stand beside it", async () => {
  const run = setup(true)
  run.ring.answered = main.id
  await run.transport.join(main, "")
  run.transport.say("Yes, fix it.")
  await until(() => run.prompts.length === 1)

  // It works on in the same busy period: no end of a run comes between.
  run.emit("session.inbox.delivered", data({ sessionID: main.id, inboxID: run.prompts[0]!.id! }))
  run.transport.say("How is it going?")
  await until(() => run.prompts.length === 2)

  expect(run.prompts.map((prompt) => prompt.sessionID)).toEqual([main.id, side.id])
})

test("a talk already open in the caller's own chat takes the answered ring", async () => {
  const run = setup(true)
  await run.transport.join(main, "")
  run.ring.answered = main.id

  run.emit("form.replied", data({ sessionID: main.id, id: "frm_ring" }))
  run.transport.say("Yes.")
  await until(() => run.prompts.length === 1)

  expect(run.prompts.map((prompt) => prompt.sessionID)).toEqual([main.id])
})
