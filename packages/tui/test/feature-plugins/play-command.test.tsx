import { expect, test } from "bun:test"
import { setupPlay } from "../../src/feature-plugins/prompt/play"

const pcm = Buffer.from(new Uint8Array(Int16Array.from([1, 2, 3]).buffer)).toString("base64")

function fake(options: {
  ready: boolean
  answer?: string
  saved?: object
  hold?: boolean
  problem?: string
  silent?: boolean
  signedIn?: boolean
  /** What the account says instead of an answer; `wait` holds it back. */
  account?: { fails?: unknown; wait?: Promise<void> }
  pick?: (options: { title: string; value: unknown }[]) => unknown
}) {
  const said: string[] = []
  const asked: Record<string, unknown>[] = []
  const alerts: string[] = []
  const heard: { format?: string; sampleRate?: number; bytes: number; disposed: boolean }[] = []
  const saved: Record<string, unknown> = { ...options.saved }
  let commands: { id?: string; run: (input?: string) => unknown }[] = []

  const context = {
    storage: {
      store: () => [
        saved,
        async (mutation: (draft: Record<string, unknown>) => void) => void mutation(saved),
      ],
    },
    ui: {
      toast: { show: (input: { message: string }) => said.push(input.message) },
      router: { current: () => ({ type: "session", sessionID: "ses_1" }) },
      dialog: {
        alert: async (input: { message: string }) => void alerts.push(input.message),
        select: async (input: { options: { title: string; value: unknown }[] }) =>
          options.pick ? options.pick(input.options) : input.options[0]!.value,
      },
      slot: (claim: { render: () => unknown }) => claim.render(),
    },
    keymap: {
      layer: (read: () => { commands: typeof commands }) => (commands = read().commands),
    },
    data: {
      session: {
        message: {
          list: () =>
            options.answer ? [{ type: "assistant", content: [{ type: "text", text: options.answer }] }] : [],
        },
      },
    },
    client: {
      experimental: {
        rhobear: {
          account: async () => {
            await options.account?.wait
            if (options.account?.fails) throw options.account.fails
            return options.signedIn ? { email: "someone@example.test" } : null
          },
        },
        voice: {
          makers: async () => ({
            makers: [
              {
                id: "openai",
                name: "OpenAI",
                ready: options.ready,
                speaks: true,
                hears: true,
                problem: options.problem,
              },
            ],
          }),
          maker: {
            models: async () => ({ speech: [{ id: "tts-1", name: "TTS" }] }),
            voices: async (input: { makerID: string; model?: string }) => ({
              voices:
                input.makerID !== "rhobear"
                  ? [{ id: "alloy", name: "Alloy" }]
                  : input.model === "rhobear-tts-premium"
                    ? [{ id: "june", name: "June" }]
                    : [{ id: "alba", name: "alba" }],
            }),
          },
          speech: async function* (input: Record<string, unknown>) {
            asked.push(input)
            yield { type: "speech.start", format: "pcm", sampleRate: 24_000 }
            yield { type: "speech.audio.delta", audio: pcm }
            yield { type: "speech.audio.done" }
          },
        },
      },
    },
  }

  setupPlay(context as never, (async (source: AsyncIterable<Uint8Array>, input: Record<string, unknown>) => {
    const item = { format: input.format as string, sampleRate: input.sampleRate as number, bytes: 0, disposed: false }
    heard.push(item)
    const end = Promise.withResolvers<void>()
    for await (const bytes of source) item.bytes += bytes.byteLength
    if (!options.hold) end.resolve()
    return {
      closed: end.promise,
      on: () => {},
      dispose: () => {
        item.disposed = true
        end.resolve()
      },
    }
  }) as never, () => !options.silent)

  // /play is added by the slot's own render, which the app calls; here it is called right away.
  const play = (input?: string) => commands.find((command) => command.id === "session.play")!.run(input)
  return { said, asked, alerts, heard, saved, play }
}

test("with no key it says where to add one and speaks nothing", async () => {
  const app = fake({ ready: false, answer: "Hello." })
  await app.play("")
  expect(app.alerts[0]).toContain("/connect")
  expect(app.alerts[0]).toContain("OpenAI")
  expect(app.asked).toEqual([])
})

test("signed in, /play reads with RHOBEAR's voice, asks for no key and says once who pays", async () => {
  const app = fake({ ready: false, signedIn: true, answer: "Hello." })
  await app.play("")
  expect(app.alerts).toEqual([])
  expect(app.asked).toEqual([
    expect.objectContaining({ maker: "rhobear", model: "rhobear-tts-standard", voice: "alba", text: "Hello." }),
  ])
  expect(app.said).toEqual(["RHOBEAR reads it from your plan, then your credit. /play voice changes who reads."])
  await app.play("")
  expect(app.asked).toHaveLength(2)
  expect(app.said).toHaveLength(1)
})

test("/play voice offers RHOBEAR first, then its voices, and keeps the one chosen", async () => {
  const seen: string[][] = []
  const app = fake({
    ready: true,
    signedIn: true,
    answer: "Hello.",
    pick: (options) => {
      seen.push(options.map((option) => option.title))
      return seen.length === 1 ? options[0]!.value : options.at(-1)!.value
    },
  })
  await app.play("voice")
  expect(seen).toEqual([
    ["RHOBEAR", "OpenAI"],
    ["Alba", "June"],
  ])
  await app.play("")
  expect(app.asked[0]).toMatchObject({ maker: "rhobear", model: "rhobear-tts-premium", voice: "june" })
})

test("a signed-in person who chose another maker keeps it", async () => {
  const app = fake({ ready: true, signedIn: true, answer: "Hello.", saved: { voice: { maker: "openai", model: "tts-1" } } })
  await app.play("")
  expect(app.asked[0]).toMatchObject({ maker: "openai", model: "tts-1" })
  expect(app.said).toEqual([])
})

test("signed out, a saved RHOBEAR voice is not used without asking", async () => {
  const app = fake({
    ready: false,
    answer: "Hello.",
    saved: { voice: { maker: "rhobear", model: "rhobear-tts-standard", voice: "alba" } },
  })
  await app.play("")
  expect(app.asked).toEqual([])
  expect(app.alerts[0]).toContain("Sign in to RHOBEAR with /connect")
})

test("a saved key whose maker is out of credit is told that, not to add a key", async () => {
  const app = fake({ ready: true, problem: "no_credit", answer: "Hello." })
  await app.play("")
  expect(app.alerts[0]).toContain("your credit there is used up")
  expect(app.alerts[0]).not.toContain("/connect")
  expect(app.asked).toEqual([])
})

test("a terminal that cannot play sound never asks the paid voice", async () => {
  const app = fake({ ready: true, silent: true, answer: "Hello.", saved: { voice: { maker: "openai", model: "tts-1" } } })
  await app.play("")
  expect(app.said).toEqual(["This terminal has no way to play sound."])
  expect(app.asked).toEqual([])
})

test("the first /play asks for a voice once, then reads the last answer with it", async () => {
  const app = fake({ ready: true, answer: "Done. See `the list`." })
  await app.play("")
  expect(app.saved.voice).toEqual({ maker: "openai", model: "tts-1", voice: "alloy" })
  expect(app.asked[0]).toMatchObject({ maker: "openai", model: "tts-1", voice: "alloy", format: "pcm" })
  expect(app.asked[0]!.text).toBe("Done. See the list.")
  expect(app.heard).toEqual([{ format: "pcm", sampleRate: 24_000, bytes: 12, disposed: false }])
})

test("a second /play stops the voice", async () => {
  const app = fake({ ready: true, answer: "Hello.", saved: { voice: { maker: "openai", model: "tts-1" } }, hold: true })
  const reading = app.play("")
  await Bun.sleep(10)
  await app.play("")
  await reading
  expect(app.heard[0]!.disposed).toBe(true)
  expect(app.said).toEqual([])
})

test("stop while the voice is still being asked for keeps it silent", async () => {
  const wait = Promise.withResolvers<void>()
  const app = fake({ ready: true, answer: "Hello.", signedIn: true, account: { wait: wait.promise } })
  const reading = app.play("")
  await app.play("stop")
  wait.resolve()
  await reading
  expect(app.asked).toEqual([])
})

test("an account that does not answer is said so; a server without a password reads as signed out", async () => {
  const down = fake({ ready: true, answer: "Hello.", account: { fails: { _tag: "ServiceUnavailableError" } } })
  await down.play("")
  expect(down.said).toEqual(["RHOBEAR does not answer just now. Try again in a moment."])
  expect(down.asked).toEqual([])
  const open = fake({ ready: true, answer: "Hello.", account: { fails: { _tag: "ForbiddenError" } } })
  await open.play("")
  expect(open.asked[0]).toMatchObject({ maker: "openai" })
})

test("a speed is kept, and nonsense is answered with how to use it", async () => {
  const app = fake({ ready: true })
  await app.play("1.5")
  expect(app.saved.speed).toBe(1.5)
  await app.play("fast")
  expect(app.said.at(-1)).toContain("/play stop")
  await app.play("")
  expect(app.said.at(-1)).toBe("There is no answer to read yet.")
})
