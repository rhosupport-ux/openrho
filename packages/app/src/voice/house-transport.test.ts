import { expect, test } from "bun:test"
import type { SessionInfo } from "@openrho/client/promise"
import { Model } from "@openrho/schema/model"
import type { Platform } from "@/runtime/platform/platform"
import type { ServerCtx } from "@/runtime/server/runtime"
import type { ServerConnection } from "@/runtime/server/registry"
import { createVoiceCall } from "./call"
import { asking, lookAtWindow, stopLooking } from "./looking"
import { createVoiceCallState, transitionVoiceCall, type VoiceCallEffect, type VoiceCallEvent } from "./call-machine"
import type { ShownPicture } from "./shown"

const model = Model.Ref.parse("rho-card/qwen3.5-9b")

const server = "local" as ServerConnection.Key

const seeing = [{ providerID: "rho-card", id: "qwen3.5-9b", capabilities: { input: ["text", "image"] } }]

function setup(
  answers: string[],
  tools: "full" | "small" | "none" = "full",
  capture = false,
  catalog = seeing,
  folders: string[] = [],
  look?: Parameters<typeof createVoiceCall>[0]["window"],
) {
  const prompts: string[] = []
  const pictures: number[] = []
  const images: Array<Array<{ name?: string; data: string; mime: string }>> = []
  let during: (() => void) | undefined
  const spoken: string[] = []
  const opened: string[] = []
  let state = createVoiceCallState<ServerCtx>()

  const sessions = [
    { id: "ses_here", title: "Here", location: { directory: "/scratch" }, time: { created: 1, updated: 1 } },
    { id: "ses_shop", title: "Shop", location: { directory: "/scratch" }, time: { created: 1, updated: 1 } },
  ] as SessionInfo[]

  const ctx = {
    sdk: {
      api: {
        experimental: {
          generate: {
            text: async (input: { prompt: string; images?: Array<{ name?: string; data: string; mime: string }> }) => {
              prompts.push(input.prompt)
              pictures.push(input.images?.length ?? 0)
              images.push(input.images ?? [])
              // What the person does while the model is thinking.
              during?.()
              during = undefined

              return { text: answers.shift() ?? '{"say":"Done.","tools":[]}' }
            },
          },
        },
        session: {
          get: async ({ sessionID }: { sessionID: string }) => sessions.find((session) => session.id === sessionID),
          list: async () => ({ data: sessions, cursor: {} }),
        },
        message: { list: async () => ({ data: [], cursor: {} }) },
        model: { list: async () => ({ data: [] }) },
      },
      event: { on: () => () => {} },
    },
    data: {
      session: { get: (id: string) => sessions.find((session) => session.id === id) },
      location: { model: { list: () => catalog } },
    },
  } as unknown as ServerCtx

  let driver: ReturnType<typeof createVoiceCall>

  const dispatch = (event: VoiceCallEvent<ServerCtx>) => {
    const next = transitionVoiceCall(state, event)
    state = next.state
    next.effects.forEach(perform)
  }

  const perform = (effect: VoiceCallEffect<ServerCtx>) => {
    if (effect.type === "connect")
      return void driver.connect(effect.attempt, effect.viewing, effect.muted).then(() => undefined)

    if (effect.type === "activate") return driver.activate(effect.attempt, effect.sync)

    if (effect.type === "instructions") return driver.instructions(effect.attempt, effect.viewing)

    if (effect.type === "disconnect") return void driver.disconnect(effect.attempt)

    if (effect.type === "mute") return driver.mute(effect.attempt, effect.muted)

    if (effect.type === "teardown") return void driver.dispose()
  }

  driver = createVoiceCall({
    ctx,
    platform: {} as Platform,
    transport: { type: "house", model, tools },
    page: () => "/server/local/session/ses_here",
    capture: capture ? async () => ({ data: "b3BlbnJobw==", mime: "image/png" }) : undefined,
    window: look,
    open: async (session) => {
      opened.push(session.id)
      dispatch({ type: "session.viewed", server, session: { id: session.id, title: session.title } })
    },
    tabs: () => [],
    folders: () => folders,
    call: () => state,
    dispatch,
    speak: (_key, text) => spoken.push(text),
    words: {
      cannotSee: "This AI cannot see pictures. Pick another one in Settings, Voice.",
      beside: (line) => line,
    },
  })
  dispatch({
    type: "start",
    server,
    ctx,
    session: { id: "ses_here", title: "Here" },
    transport: { type: "house", model, tools },
  })

  const say = async (text: string) => {
    await until(() => state.status === "connected")

    if (state.status === "connected") driver.say(state.attempt, text)
  }

  const show = async (picture: ShownPicture) => {
    await until(() => state.status === "connected")

    if (state.status === "connected") driver.show(state.attempt, picture)
  }

  const answer = async () => {
    const caption = await until(
      () =>
        state.status !== "idle" &&
        state.status !== "ending" &&
        state.captions.find((line) => line.speaker === "assistant"),
    )

    await Bun.sleep(1)

    return caption?.text
  }

  /** Waits until this many requests reached the model, so a second utterance is not read too early. */
  const sent = async (count: number) => {
    await until(() => pictures.length >= count)
    await Bun.sleep(1)
  }

  /** Waits until the talk said this, so a caption that is still on its way is not read too early. */
  const said = async (text: string) => {
    const found = await until(() => {
      if (state.status === "idle" || state.status === "ending") return false

      return state.captions.find((line) => line.speaker === "assistant" && line.text === text)
    })

    await Bun.sleep(1)

    return found?.text
  }

  const removeWhileThinking = () => {
    during = () => {
      if (state.status === "connected") driver.removePicture()
    }
  }

  return {
    answer,
    images,
    opened,
    pictures,
    prompts,
    removeWhileThinking,
    said,
    say,
    sent,
    show,
    spoken,
    state: () => state,
  }
}

async function until<T>(read: () => T | false | undefined): Promise<T | undefined> {
  for (let pass = 0; pass < 200; pass++) {
    const value = read()

    if (value) return value
    await Promise.resolve()
  }
}

test("offers the folder tools only once a folder was chosen", async () => {
  const none = setup([JSON.stringify({ say: "Nothing yet.", tools: [] })])
  await none.say("What is in my notes?")

  expect(none.prompts[0]).not.toContain("find_in_folders")
  expect(none.prompts[0]).not.toContain("read_file")

  const chosen = setup([JSON.stringify({ say: "Nothing yet.", tools: [] })], "full", false, seeing, [
    "/home/alex/notes",
  ])

  await chosen.say("What is in my notes?")

  expect(chosen.prompts[0]).toContain("find_in_folders")
  expect(chosen.prompts[0]).toContain("read_file")
})

test("a house request runs its tools and speaks only the answer after their results", async () => {
  const run = setup([
    JSON.stringify({
      say: "I opened it.",
      tools: [{ name: "open_session", arguments: { session_id: "ses_shop" } }],
    }),
    JSON.stringify({ say: "The shop chat is open.", tools: [] }),
  ])

  await run.say("Open the shop chat")

  expect(await run.answer()).toBe("The shop chat is open.")
  expect(run.opened).toEqual(["ses_shop"])
  expect(run.prompts).toHaveLength(2)
  expect(run.prompts[0]).toContain("open_session")
  expect(run.prompts[1]).toContain("tool_output")
  expect(run.prompts[1]).toContain("Shop")
})

test("look attaches one OpenRho window image without putting its bytes in the prompt", async () => {
  const run = setup(
    [
      JSON.stringify({ say: "", tools: [{ name: "look", arguments: { picture: true } }] }),
      JSON.stringify({ say: "The shop chat is on screen.", tools: [] }),
    ],
    "full",
    true,
  )

  await run.say("What am I looking at?")

  expect(await run.answer()).toBe("The shop chat is on screen.")
  expect(run.pictures).toEqual([0, 1])
  expect(run.prompts[1]).toContain("One picture of the OpenRho window")
  expect(run.prompts[1]).not.toContain("b3BlbnJobw==")
})

test("a small brain is offered only look, read, message and stop", async () => {
  const run = setup([JSON.stringify({ say: "I can help.", tools: [] })], "small")

  await run.say("Hello")

  expect(run.prompts[0]).toContain('"name":"look"')
  expect(run.prompts[0]).toContain('"name":"read_session"')
  expect(run.prompts[0]).toContain('"name":"send_message"')
  expect(run.prompts[0]).toContain('"name":"interrupt_session"')
  expect(run.prompts[0]).not.toContain('"name":"create_session"')
})

test("a model without tools can still talk", async () => {
  const run = setup([JSON.stringify({ say: "I can talk this through.", tools: [] })], "none")

  await run.say("Help me think")

  expect(await run.answer()).toBe("I can talk this through.")
  expect(run.prompts[0]).not.toContain("Available tools")
})

test("malformed action claims are never spoken", async () => {
  const run = setup(["I opened the shop chat.", "I opened it, really."])

  await run.say("Open the shop chat")

  expect(await run.answer()).toContain("Nothing was done")
  expect(run.opened).toEqual([])
})

test("a model that answered in plain words is asked once more", async () => {
  const run = setup(["Sure thing!", 'Here it is: {"say":"Two chats wait for you.","tools":[]}'])

  await run.say("What waits for me?")

  expect(await run.answer()).toBe("Two chats wait for you.")
  expect(run.prompts).toHaveLength(2)
})

test("without tools plain words are an answer", async () => {
  const run = setup(["You sold seven mugs."], "none")

  await run.say("How was the day?")

  expect(await run.answer()).toBe("You sold seven mugs.")
})

test("an unoffered tool is checked before anything is done", async () => {
  const run = setup(
    [JSON.stringify({ say: "Opened.", tools: [{ name: "open_session", arguments: { session_id: "ses_shop" } }] })],
    "small",
  )

  await run.say("Open the shop chat")

  expect(await run.answer()).toContain("couldn’t verify")
  expect(run.opened).toEqual([])
})

const photo: ShownPicture = { data: "cGhvdG8=", mime: "image/png", name: "photo.png" }

test("a picture the person showed rides with their words and again with a follow-up", async () => {
  const run = setup([
    JSON.stringify({ say: "I see a photo.", tools: [] }),
    JSON.stringify({ say: "Still the same photo.", tools: [] }),
  ])

  await run.show(photo)
  await run.say("What do you see?")
  expect(await run.answer()).toBe("I see a photo.")

  await run.say("And now?")
  expect(await run.said("Still the same photo.")).toBe("Still the same photo.")

  expect(run.pictures).toEqual([1, 1])
  expect(run.images[0]?.map((image) => image.name)).toEqual(["person-picture.png"])
  expect(run.prompts[0]).toContain("The person showed you a picture")
  expect(run.prompts[0]).not.toContain("cGhvdG8=")
})

test("a picture taken away is not sent with the rest of that turn", async () => {
  const run = setup([
    JSON.stringify({ say: "", tools: [{ name: "open_session", arguments: { session_id: "ses_shop" } }] }),
    JSON.stringify({ say: "Done.", tools: [] }),
  ])

  await run.show(photo)
  run.removeWhileThinking()
  await run.say("Open the shop chat")

  expect(await run.answer()).toBe("Done.")
  expect(run.pictures).toEqual([1, 0])
})

test("the person's picture and the window's are told apart by name", async () => {
  const run = setup(
    [
      JSON.stringify({ say: "", tools: [{ name: "look", arguments: { picture: true } }] }),
      JSON.stringify({ say: "Both are here.", tools: [] }),
    ],
    "full",
    true,
  )

  await run.show({ data: "cGVyc29u", mime: "image/jpeg", name: "photo.jpg" })
  await run.say("What am I looking at?")

  expect(await run.answer()).toBe("Both are here.")
  expect(run.pictures).toEqual([1, 2])
  expect(run.images[1]?.map((image) => image.name)).toEqual(["person-picture.jpg", "openrho-window.png"])
  expect(run.prompts[1]).toContain("The person showed you a picture")
  expect(run.prompts[1]).not.toContain("cGVyc29u")
})

test("a model that cannot see is told once, keeps the picture, and is sent none", async () => {
  const blind = [{ providerID: "rho-card", id: "qwen3.5-9b", capabilities: { input: ["text"] } }]
  const run = setup(
    [JSON.stringify({ say: "I can hear you.", tools: [] }), JSON.stringify({ say: "Still listening.", tools: [] })],
    "full",
    false,
    blind,
  )

  await run.show(photo)
  expect(run.spoken).toEqual(["This AI cannot see pictures. Pick another one in Settings, Voice."])

  await run.say("What is this?")
  expect(await run.said("I can hear you.")).toBe("I can hear you.")
  await run.say("And now?")
  expect(await run.said("Still listening.")).toBe("Still listening.")

  expect(run.pictures).toEqual([0, 0])
  expect(run.prompts[0]).not.toContain("The person showed you a picture")
  expect(run.spoken.filter((line) => line.startsWith("This AI cannot see"))).toHaveLength(1)
})

// The picture is taken, and a tool round later it leaves: Stop in between takes it back.
test("a window picture does not leave once the looking was stopped", async () => {
  const picked = { id: "window:7", name: "Roof quote", thumbnail: new Uint8Array([1]) }
  const source = {
    list: async () => ({ allowed: true, windows: [picked] }),
    capture: async () => ({ data: new Uint8Array([2]), mime: "image/jpeg" as const, name: picked.name }),
  }
  const answers = [
    JSON.stringify({ say: "", tools: [{ name: "look_at_window", arguments: {} }] }),
    JSON.stringify({ say: "Done.", tools: [] }),
  ]
  const run = setup(answers, "full", false, seeing, [], async (signal) => {
    const found = await lookAtWindow(source, signal)
    stopLooking()

    return typeof found === "string" ? found : { ...found, data: "Kg==" }
  })
  await run.say("Look at this")
  for (let pass = 0; pass < 500 && !asking(); pass++) await Bun.sleep(2)
  asking()!.answer(picked)

  expect(await run.answer()).toBe("Done.")
  expect(run.pictures).toEqual([0, 0])
  expect(run.prompts[1]).toContain("stopped the looking")
  expect(run.prompts[1]).not.toContain("Kg==")
})
