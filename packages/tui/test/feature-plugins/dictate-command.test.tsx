import { expect, test } from "bun:test"
import { TuiKeybind } from "../../src/config/keybind"
import { setupDictate } from "../../src/feature-plugins/prompt/dictate"

// A WAV as the recorder writes it: 44 bytes of header, then 16 bit samples.
const wav = (...samples: number[]) =>
  new Uint8Array([...new Uint8Array(44), ...new Uint8Array(new Int16Array(samples).buffer)])

const spoken = wav(0, 9_000, -12_000)

function fake(
  options: {
    ready?: boolean
    microphone?: boolean
    heard?: string
    typed?: string
    sound?: Uint8Array<ArrayBuffer>
    signedIn?: boolean
    pick?: string | null
    makers?: { id: string; name: string; ready?: boolean; hears?: boolean; problem?: string }[]
    hold?: Promise<void>
    holdAccount?: Promise<void>
    holdListen?: Promise<void>
    holdMakers?: Promise<void>
    makersFail?: boolean
    noBox?: boolean
    picks?: string[]
  } = {},
) {
  const offered: string[][] = []
  const footers: string[][] = []
  // How many microphones were open each time the person was asked to pick.
  const openWhenAsked: number[] = []
  const said: string[] = []
  const alerts: string[] = []
  const asked: Record<string, unknown>[] = []
  const signals: (AbortSignal | undefined)[] = []
  const recordings: { stopped: number }[] = []
  const saved: Record<string, unknown> = {}
  const transcribed = Promise.withResolvers<void>()
  const listening = Promise.withResolvers<void>()
  const prompt = { text: options.typed ?? "", files: [], agents: [], pasted: [] }
  let commands: { id?: string; bind?: unknown; run: (input?: string) => unknown }[] = []
  let onLimit: (() => unknown) | undefined
  const picks = [...(options.picks ?? [])]

  const context = {
    storage: {
      store: () => [
        saved,
        async (mutation: (draft: Record<string, unknown>) => void) => void mutation(saved),
      ],
    },
    ui: {
      toast: { show: (input: { message: string }) => said.push(input.message) },
      dialog: {
        alert: async (input: { message: string }) => void alerts.push(input.message),
        select: async (input: { options: { title: string; value: unknown; footer?: unknown }[] }) => {
          offered.push(input.options.map((option) => option.title))
          footers.push(input.options.map((option) => String(option.footer ?? "")))
          openWhenAsked.push(recordings.filter((recording) => !recording.stopped).length)
          if (options.pick === null) return
          return picks.shift() ?? options.pick ?? input.options[0]!.value
        },
      },
      slot: (claim: { render: () => unknown }) => claim.render(),
    },
    keymap: {
      layer: (read: () => { commands: typeof commands }) => (commands = read().commands),
      shortcuts: () => ["ctrl+x v"],
    },
    client: {
      experimental: {
        rhobear: {
          account: async () => {
            if (options.holdAccount) await options.holdAccount
            return options.signedIn ? { email: "someone@example.test" } : null
          },
        },
        voice: {
          makers: async () => {
            if (options.holdMakers) await options.holdMakers
            if (options.makersFail) throw new Error("the makers list is unavailable")

            return {
              makers: options.makers ?? [{ id: "openai", name: "OpenAI", ready: options.ready ?? true, hears: true }],
            }
          },
          maker: { models: async () => ({ transcription: [{ id: "hear-1", name: "Hear" }] }) },
          transcription: async (input: Record<string, unknown>, request?: { signal?: AbortSignal }) => {
            asked.push(input)
            signals.push(request?.signal)
            transcribed.resolve()
            if (options.hold) await options.hold
            if (request?.signal?.aborted) throw new DOMException("The operation was aborted.", "AbortError")

            return { text: options.heard ?? "fix the door" }
          },
        },
      },
    },
  }

  const box: { current?: unknown } = {
    current: options.noBox
      ? undefined
      : {
          current: prompt,
          set: (next: typeof prompt) => void Object.assign(prompt, next),
        },
  }
  const cleanup = setupDictate(
    context as never,
    async (input?: { onLimit?: () => unknown }) => {
      onLimit = input?.onLimit
      listening.resolve()
      if (options.holdListen) await options.holdListen
      if (options.microphone === false) return
      const recording = { stopped: 0 }
      recordings.push(recording)

      return async () => {
        recording.stopped += 1

        return options.sound ?? spoken
      }
    },
    () => box as never,
  )

  const run = (input?: string) => commands.find((command) => command.id === "session.dictate")!.run(input)

  return {
    said,
    alerts,
    asked,
    signals,
    offered,
    footers,
    openWhenAsked,
    recordings,
    saved,
    prompt,
    box,
    run,
    cleanup,
    limit: () => onLimit?.(),
    transcribed: transcribed.promise,
    listening: listening.promise,
    commands: () => commands,
  }
}

test("the first press records, the second writes the words after what was typed", async () => {
  const app = fake({ typed: "Please" })
  app.saved.ears = { maker: "openai", model: "hear-1" }
  await app.run("")
  expect(app.said.at(-1)).toContain("Listening. Press ctrl+x v")
  expect(app.asked).toEqual([])

  await app.run("")
  expect(app.recordings).toEqual([{ stopped: 1 }])
  expect(app.asked).toMatchObject([{ maker: "openai", model: "hear-1", payload: spoken }])
  expect(app.prompt.text).toBe("Please fix the door")
})

test("a recording that reaches its limit is written by itself", async () => {
  const app = fake({ signedIn: true })
  await app.run("")
  await app.limit!()
  expect(app.asked).toMatchObject([{ maker: "rhobear", model: "rhobear-asr-fast", payload: spoken }])
  expect(app.prompt.text).toBe("fix the door")
})

test("cancel stops the microphone and nothing is sent or typed", async () => {
  const app = fake()
  app.saved.ears = { maker: "openai", model: "hear-1" }
  await app.run("")
  await app.run("cancel")
  expect(app.recordings).toEqual([{ stopped: 1 }])
  expect(app.asked).toEqual([])
  expect(app.prompt.text).toBe("")
})

test("with no key it says where to add one and closes the microphone again", async () => {
  const app = fake({ ready: false })
  await app.run("")
  expect(app.alerts[0]).toContain("/connect")
  expect(app.alerts[0]).toContain("OpenAI")
  // The microphone opens before the account check, and is closed as soon as there is nothing to write with.
  expect(app.recordings).toEqual([{ stopped: 1 }])
  expect(app.asked).toEqual([])
})

test("a terminal with no microphone is told so, and nothing heard leaves the box alone", async () => {
  const none = fake({ microphone: false })
  await none.run("")
  expect(none.said.at(-1)).toContain("microphone")

  const quiet = fake({ heard: "  ", typed: "Keep" })
  await quiet.run("")
  await quiet.run("")
  expect(quiet.prompt.text).toBe("Keep")
  expect(quiet.said.at(-1)).toContain("Nothing")
})

test("a silent recording is never sent, so nobody pays for words that were not said", async () => {
  // Speech-to-text models answer silence with words of their own, such as "Thank you.".
  const app = fake({ sound: wav(0, 3, -40, 0), heard: "Thank you." })
  await app.run("")
  await app.run("")
  expect(app.asked).toEqual([])
  expect(app.prompt.text).toBe("")
  expect(app.said.at(-1)).toContain("Nothing was heard")
})

test("has a key of its own, so it works with words already in the box", () => {
  // The key comes from the keybind definition, not a literal, so it can be changed or set to none.
  expect(fake().commands().find((command) => command.id === "session.dictate")?.bind).toBeUndefined()
  expect(TuiKeybind.Definitions["session.dictate"].default).toBe("<leader>v")
})

test("signed in, RHOBEAR listens without a question, and says it does", async () => {
  const app = fake({ signedIn: true })
  await app.run("")
  expect(app.offered).toEqual([])
  expect(app.said.at(-1)).toContain("RHOBEAR")

  await app.run("")
  expect(app.asked).toMatchObject([{ maker: "rhobear", model: "rhobear-asr-fast" }])
})

test("another company hears only when the person chose it", async () => {
  const chosen = fake({ signedIn: true, pick: "openai" })
  chosen.saved.ears = { maker: "openai", model: "hear-1" }
  await chosen.run("")
  await chosen.run("")
  expect(chosen.asked).toMatchObject([{ maker: "openai", model: "hear-1" }])

  // Signed out, the one key on the computer is offered, not taken; the microphone it opened is closed again.
  const declined = fake({ pick: null })
  await declined.run("")
  expect(declined.offered).toEqual([["OpenAI"]])
  expect(declined.recordings).toEqual([{ stopped: 1 }])
  expect(declined.asked).toEqual([])
})

test("/dictate voice offers RHOBEAR first to a signed-in person", async () => {
  const app = fake({ signedIn: true })
  await app.run("voice")
  expect(app.offered).toEqual([["RHOBEAR", "OpenAI"]])
  expect(app.saved.ears).toEqual({ maker: "rhobear", model: "rhobear-asr-fast" })
})

test("/dictate voice says who pays for RHOBEAR", async () => {
  const app = fake({ signedIn: true })
  await app.run("voice")
  expect(app.footers[0]?.[0]).toMatch(/credit|plan/i)
})

test("quitting stops a recording that is still open", async () => {
  const app = fake()
  app.saved.ears = { maker: "openai", model: "hear-1" }
  await app.run("")
  expect(app.recordings).toEqual([{ stopped: 0 }])

  await app.cleanup!()
  expect(app.recordings).toEqual([{ stopped: 1 }])
  expect(app.asked).toEqual([])

  // A later press opens a new microphone instead of writing down the recording that was dropped.
  await app.run("")
  expect(app.recordings).toHaveLength(2)
  expect(app.asked).toEqual([])
})

test("quitting while the microphone is still opening closes it", async () => {
  const opened = Promise.withResolvers<void>()
  const app = fake({ holdListen: opened.promise })
  const starting = app.run("")
  await app.listening
  const closing = app.cleanup!()
  opened.resolve()
  await Promise.all([starting, closing])

  expect(app.recordings).toEqual([{ stopped: 1 }])
  expect(app.asked).toEqual([])
})

test("signed out, a saved RHOBEAR choice is not used without asking", async () => {
  const app = fake({ pick: null })
  app.saved.ears = { maker: "rhobear", model: "rhobear-asr-fast" }
  await app.run("")
  expect(app.offered).toEqual([["OpenAI"]])
  // It opened the microphone before the account check; nothing is kept when the person does not choose.
  expect(app.recordings).toEqual([{ stopped: 1 }])
  expect(app.asked).toEqual([])
})

test("a saved maker whose key is gone hears nothing, and nobody else does without a yes", async () => {
  const app = fake({ ready: false, signedIn: true, pick: null })
  app.saved.ears = { maker: "openai", model: "hear-1" }
  await app.run("")
  await app.run("")

  expect(app.said.join(" ")).toContain("no longer works")
  expect(app.offered).toEqual([["RHOBEAR"]])
  expect(app.said.at(-1)).toBe("Nothing was sent.")
  expect(app.recordings).toEqual([{ stopped: 1 }])
  expect(app.asked).toEqual([])
})

test("a saved maker whose key is gone: the recording goes to the one the person then picks", async () => {
  const app = fake({ ready: false, signedIn: true })
  app.saved.ears = { maker: "openai", model: "hear-1" }
  await app.run("")
  await app.run("")

  expect(app.offered).toEqual([["RHOBEAR"]])
  expect(app.asked).toMatchObject([{ maker: "rhobear" }])
})

test("a saved own voice does not wait for the makers list before the microphone opens", async () => {
  const list = Promise.withResolvers<void>()
  const app = fake({ holdMakers: list.promise })
  app.saved.ears = { maker: "openai", model: "hear-1" }
  try {
    const starting = app.run("")
    await Bun.sleep(0)
    expect(app.recordings).toHaveLength(1)
    await starting
    expect(app.said.at(-1)).toContain("Listening")
  } finally {
    list.resolve()
  }
})

test("a saved own voice is still used when the makers list cannot be read", async () => {
  const app = fake({ makersFail: true })
  app.saved.ears = { maker: "openai", model: "hear-1" }
  await app.run("")
  await app.run("")

  expect(app.asked).toMatchObject([{ maker: "openai", model: "hear-1" }])
})

test("/dictate cancel is honoured while the microphone is opening", async () => {
  const open = Promise.withResolvers<void>()
  const app = fake({ holdListen: open.promise })
  const starting = app.run("")
  await app.listening
  await app.run("cancel")
  open.resolve()
  await starting

  expect(app.said.at(-1)).toBe("Dictation cancelled.")
  expect(app.recordings).toEqual([{ stopped: 1 }])
  expect(app.asked).toEqual([])
})

test("a press while the last one is still working says so", async () => {
  const open = Promise.withResolvers<void>()
  const app = fake({ holdListen: open.promise })
  app.saved.ears = { maker: "openai", model: "hear-1" }
  const starting = app.run("")
  await app.listening
  await app.run("")
  expect(app.said.at(-1)).toContain("Still on the last press")
  open.resolve()
  await starting
  expect(app.recordings).toHaveLength(1)
})

test("with no box to write in, nothing is recorded or sent", async () => {
  const app = fake({ noBox: true })
  await app.run("")

  expect(app.said.at(-1)).toContain("No box")
  expect(app.recordings).toEqual([])
  expect(app.asked).toEqual([])
})

test("/dictate voice during a recording changes who writes that recording", async () => {
  const app = fake({ signedIn: true, picks: ["openai", "hear-1"] })
  await app.run("")
  await app.run("voice")
  await app.run("")

  expect(app.asked).toMatchObject([{ maker: "openai", model: "hear-1" }])
})

test("signed out with no keys, the first /dictate says where to go", async () => {
  const app = fake({ makers: [] })
  await app.run("")
  expect(app.alerts).toHaveLength(1)
  expect(app.alerts[0]).toContain("/connect")
  expect(app.alerts[0]).toContain("voice key there.")
  expect(app.alerts[0]).not.toContain(": .")
  expect(app.recordings).toEqual([{ stopped: 1 }])
})

test("/dictate cancel is honoured while the words are being written", async () => {
  const holding = Promise.withResolvers<void>()
  const app = fake({ hold: holding.promise })
  try {
    await app.run("")
    const writing = app.run("")
    await app.transcribed
    expect(app.said.at(-1)).toContain("Writing it down")

    await app.run("cancel")
    expect(app.said.at(-1)).toBe("Dictation cancelled.")
    expect(app.signals[0]?.aborted).toBe(true)

    holding.resolve()
    await writing
    expect(app.said.at(-1)).toBe("Dictation cancelled.")
    expect(app.prompt.text).toBe("")
  } finally {
    holding.resolve()
  }
})

test("a saved own voice is used when its maker's list is only down for now", async () => {
  const app = fake({
    makers: [{ id: "openai", name: "OpenAI", ready: true, hears: true, problem: "maker_down" }],
  })
  app.saved.ears = { maker: "openai", model: "hear-1" }
  await app.run("")
  await app.run("")

  expect(app.asked).toMatchObject([{ maker: "openai", model: "hear-1" }])
  expect(app.said.join(" ")).not.toContain("no longer works")
  expect(app.alerts).toEqual([])
})

test("/dictate voice offers a maker whose list is only down for now", async () => {
  const app = fake({
    pick: null,
    makers: [{ id: "openai", name: "OpenAI", ready: true, hears: true, problem: "maker_down" }],
  })
  await app.run("voice")

  expect(app.offered).toEqual([["OpenAI"]])
  expect(app.alerts).toEqual([])
})

test("a recording that is open is stopped even when the box has gone", async () => {
  const app = fake()
  app.saved.ears = { maker: "openai", model: "hear-1" }
  await app.run("")
  expect(app.recordings).toEqual([{ stopped: 0 }])

  // The person left the session: the microphone must close even though there is nowhere to write.
  app.box.current = undefined
  await app.run("")
  expect(app.recordings).toEqual([{ stopped: 1 }])
  expect(app.asked).toHaveLength(1)
})

test("cancel during the saved voice's list frees the plugin for the next press", async () => {
  const list = Promise.withResolvers<void>()
  const app = fake({ holdMakers: list.promise })
  app.saved.ears = { maker: "openai", model: "hear-1" }
  try {
    await app.run("")
    const writing = app.run("")
    await Bun.sleep(0)
    await app.run("cancel")
    expect(app.said.at(-1)).toBe("Dictation cancelled.")

    await app.run("")
    expect(app.said.at(-1)).toContain("Listening")
    expect(app.recordings).toHaveLength(2)

    list.resolve()
    await writing
  } finally {
    list.resolve()
  }
})

test("cancel during the account check closes the microphone", async () => {
  const account = Promise.withResolvers<void>()
  const app = fake({ signedIn: true, holdAccount: account.promise })
  try {
    const starting = app.run("")
    await Bun.sleep(0)
    expect(app.recordings).toHaveLength(1)

    await app.run("cancel")
    expect(app.recordings).toEqual([{ stopped: 1 }])
    expect(app.said.at(-1)).toBe("Dictation cancelled.")

    account.resolve()
    await starting
  } finally {
    account.resolve()
  }
})

test("the microphone opens before the account check", async () => {
  const account = Promise.withResolvers<void>()
  const app = fake({ signedIn: true, holdAccount: account.promise })
  try {
    const starting = app.run("")
    await Bun.sleep(0)
    expect(app.recordings).toHaveLength(1)

    account.resolve()
    await starting
    expect(app.said.at(-1)).toContain("Listening")
  } finally {
    account.resolve()
  }
})

test("nothing is recorded while the person picks who hears them", async () => {
  const app = fake({ pick: "openai" })
  await app.run("")
  // Asked twice (the maker, then its model), with nothing open either time.
  expect(app.openWhenAsked).toEqual([0, 0])
  // Once picked, a fresh microphone is open: what it hears is what the chosen maker gets.
  expect(app.recordings).toEqual([{ stopped: 1 }, { stopped: 0 }])
  expect(app.said.at(-1)).toContain("Listening")

  await app.run("")
  expect(app.recordings).toEqual([{ stopped: 1 }, { stopped: 1 }])
  expect(app.asked).toMatchObject([{ maker: "openai" }])
})

test("a signed-in person is told the first time that it is paid from their credit", async () => {
  const app = fake({ signedIn: true })
  await app.run()
  await app.run()
  expect([...app.said, ...app.alerts, ...app.offered.flat()].join(" ")).toMatch(/credit|plan|cost|\$/i)
})
