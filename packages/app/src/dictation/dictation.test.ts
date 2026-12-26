import { afterEach, expect, test } from "bun:test"
import { createRoot } from "solid-js"
import type {
  DictationEvent,
  DictationPlatform,
  DictationState,
  DictationTurnSettings,
} from "@/runtime/platform/dictation"
import { createDictation } from "./dictation"

const disposers: (() => void)[] = []

afterEach(() => disposers.splice(0).forEach((dispose) => dispose()))

const READY: DictationState = {
  source: "local",
  hostedReady: false,
  credit: "",
  local: { state: "ready" },
  turn: { credit: "", local: { state: "ready" } },
}

function setup(
  options: {
    state?: DictationState
    microphone?: boolean
    allowed?: boolean
    quietMs?: number
    visible?: () => boolean
    takes?: () => void
  } = {},
) {
  const calls: string[] = []
  const events: DictationEvent[] = []
  const waiting: ((event: DictationEvent | undefined) => void)[] = []

  let settings: DictationTurnSettings | undefined
  const speech: boolean[] = []

  const world = {
    state: options.state ?? READY,
    open: false,
    text: "",
    attached: 0,
    finished: 0,
    downloaded: Promise.withResolvers<void>(),
    get settings() {
      return settings
    },
    speech,
  }

  let sound: (samples: Uint8Array<ArrayBuffer>, level: number) => void = () => {}

  const platform: DictationPlatform = {
    state: async () => world.state,
    choose: async (source) => {
      calls.push(`choose ${source}`)
      world.state = { ...world.state, source }

      return world.state
    },
    download: () => {
      calls.push("download")

      return world.downloaded.promise
    },
    cancelDownload: async () => void calls.push("cancelDownload"),
    start: async (next) => {
      settings = next
      calls.push("start")

      return 7
    },
    hear: async (_, samples) => void calls.push(`hear ${samples.length}`),
    finish: async () => void calls.push("finish"),
    cancel: async () => void calls.push("cancel"),
    next: () => {
      const event = events.shift()

      return event ? Promise.resolve(event) : new Promise((resolve) => waiting.push(resolve))
    },
  }

  const dictation = createRoot((dispose) => {
    disposers.push(dispose)

    return createDictation({
      platform,
      allowed: async () => options.allowed ?? true,
      quietMs: options.quietMs,
      visible: options.visible,
      takes: options.takes,
      open: async (onSound) => {
        if (options.microphone === false) throw new Error("denied")
        world.open = true
        sound = onSound
        onSound(new Uint8Array(2), 0.5)

        return { stop: () => void (world.open = false) }
      },
      box: () => ({
        text: () => world.text,
        cursor: () => world.text.length,
        attached: () => world.attached,
        replace: (start, end, content) =>
          void (world.text = world.text.slice(0, start) + content + world.text.slice(end)),
      }),
      onSpeech: (speaking) => world.speech.push(speaking),
      onFinished: () => world.finished++,
    })
  })

  return {
    dictation,
    calls,
    world,
    sound: () => sound(new Uint8Array(4), 0.5),
    say(event: DictationEvent) {
      const next = waiting.shift()

      if (next) return next(event)
      events.push(event)
    },
  }
}

const settle = (ms = 5) => Bun.sleep(ms)

test("speaks into the box, and letting go gives the final words and the keyboard back", async () => {
  const run = setup()
  run.dictation.start()
  await settle()
  expect(run.dictation.phase()).toEqual({ type: "listening", source: "local" })
  run.sound()
  run.say({ type: "words", settled: "", live: "hello" })
  await settle()
  expect(run.world.text).toBe("hello")
  run.dictation.release()
  expect(run.dictation.phase().type).toBe("finishing")
  await settle(300)
  expect(run.world.open).toBe(false)
  expect(run.calls).toEqual(["start", "hear 2", "hear 4", "finish"])
  run.say({ type: "done", text: "Hello." })
  await settle()
  expect([run.world.text, run.world.finished, run.dictation.phase().type]).toEqual(["Hello.", 1, "idle"])
})

test("the first press fetches the model with its progress, and never opens the microphone by itself after", async () => {
  const run = setup({ state: { ...READY, hostedReady: true, local: { state: "downloading", done: 5, total: 10 } } })
  run.dictation.start()
  await settle()
  expect(run.dictation.phase()).toEqual({ type: "downloading", done: 5, total: 10, hostedReady: true })
  run.world.state = READY
  run.world.downloaded.resolve()
  await settle()
  expect(run.dictation.phase()).toEqual({ type: "downloaded" })
  expect([run.world.open, run.calls]).toEqual([false, ["download"]])
})

test("a refused microphone is said, and nothing is started", async () => {
  const denied = setup({ microphone: false })
  denied.dictation.start()
  const system = setup({ allowed: false })
  system.dictation.start()
  await settle()
  expect(denied.dictation.phase()).toMatchObject({ type: "failed", reason: "microphone" })
  expect(system.dictation.phase()).toMatchObject({ type: "failed", reason: "microphone" })
  expect([denied.calls, system.calls]).toEqual([[], []])
})

test("the other windows are told before the microphone opens, and not while there is no model", async () => {
  const taken: boolean[] = []
  const ready = setup({ takes: () => taken.push(ready.world.open) })
  ready.dictation.start()
  await settle()
  expect(taken).toEqual([false])
  expect(ready.world.open).toBe(true)

  const none = setup({
    state: { ...READY, local: { state: "needs_download", bytes: 1 } },
    takes: () => taken.push(true),
  })

  none.dictation.start()
  await settle()
  expect(taken).toEqual([false])
})

test("letting go before it started leaves no microphone open", async () => {
  const run = setup()
  run.dictation.start()
  run.dictation.release()
  await settle()
  expect([run.world.open, run.dictation.phase().type]).toEqual([false, "idle"])
})

test("sending the question ends the dictation, and a failure keeps the words", async () => {
  const sent = setup()
  sent.dictation.start()
  await settle()
  sent.say({ type: "words", settled: "", live: "go" })
  await settle()
  sent.world.text = ""
  sent.say({ type: "words", settled: "Go.", live: "" })
  await settle()
  expect([sent.world.text, sent.world.open, sent.dictation.phase().type]).toEqual(["", false, "idle"])

  const lost = setup({ state: { ...READY, source: "rhobear" } })
  lost.dictation.start()
  await settle()
  lost.say({ type: "words", settled: "Keep", live: "" })
  lost.say({ type: "error", message: "no credit" })
  await settle()
  expect(lost.world.text).toBe("Keep")
  expect(lost.world.open).toBe(false)
  expect(lost.dictation.phase()).toMatchObject({ type: "failed", message: "no credit", other: "local" })
})

test("a download cancelled in another window ends here too", async () => {
  const run = setup({ state: { ...READY, local: { state: "downloading", done: 5, total: 10 } } })
  run.dictation.start()
  await settle()
  run.world.state = { ...READY, local: { state: "needs_download", bytes: 10 } }
  run.world.downloaded.resolve()
  await settle()
  expect(run.dictation.phase()).toEqual({ type: "idle" })
})

test("a forgotten microphone closes itself, and words keep it open", async () => {
  const run = setup({ quietMs: 60 })
  run.dictation.start()
  await settle(40)
  run.say({ type: "words", settled: "", live: "still here" })
  await settle(40)
  expect(run.dictation.phase().type).toBe("listening")
  await settle(330)
  expect([run.world.open, run.calls.at(-1), run.world.text]).toEqual([false, "finish", "still here"])
})

test("the person's own button takes the words over from the orb: they stay in the box, unsent", async () => {
  const run = setup()
  const sent: true[] = []
  const orb = { firstWordMs: 10_000, pauseMs: 2_000, done: () => void sent.push(true) }
  run.dictation.start(orb)
  await settle()
  run.dictation.finish()
  await settle(300)
  run.say({ type: "done", text: "Hello." })
  await settle()
  expect([run.world.text, run.world.finished, sent]).toEqual(["Hello.", 1, []])
})

test("the orb's own ending says when the words are in the box", async () => {
  const run = setup()
  const sent: true[] = []
  run.dictation.start({ firstWordMs: 10_000, pauseMs: 20, done: () => void sent.push(true) })
  await settle()
  run.say({ type: "words", settled: "", live: "hello" })
  // It ends at the pause.
  await settle(350)
  run.say({ type: "done", text: "Hello." })
  await settle()
  expect([run.world.text, run.world.finished, sent]).toEqual(["Hello.", 0, [true]])
})

test("Silero passes its settings, cuts in at speech start, and ends at its pause", async () => {
  const run = setup()
  const sent: boolean[] = []
  run.dictation.start({
    firstWordMs: 10_000,
    pauseMs: 900,
    threshold: 0.65,
    interruptMs: 180,
    done: (touched) => void sent.push(touched),
  })
  await settle()
  expect(run.world.settings).toEqual({ threshold: 0.65, pauseMs: 900, interruptMs: 180 })

  run.say({ type: "speech", speaking: true })
  await settle()
  expect([run.world.speech, run.world.open]).toEqual([[true], true])
  run.say({ type: "speech", speaking: false })
  await settle()
  expect([run.world.speech, run.world.open, run.dictation.phase().type]).toEqual([[true, false], false, "finishing"])
  expect(run.calls).not.toContain("finish")

  run.say({ type: "done", text: "Hello." })
  await settle()
  expect([run.world.text, sent, run.dictation.phase().type]).toEqual(["Hello.", [false], "idle"])
})

test("a long sentence is not cut while it is still heard, and a minute of nobody is no question", async () => {
  const run = setup()
  const sent: boolean[] = []
  run.dictation.start({ firstWordMs: 10_000, pauseMs: 20, done: (touched) => void sent.push(touched) })
  await settle()
  run.say({ type: "speech", speaking: true })
  run.say({ type: "words", settled: "", live: "I would" })
  await new Promise((resolve) => setTimeout(resolve, 60))
  expect([run.world.open, sent]).toEqual([true, []])
  run.dictation.cancel()

  const quiet = setup()
  quiet.dictation.start({ firstWordMs: 20, pauseMs: 900, done: (touched) => void sent.push(touched) })
  await new Promise((resolve) => setTimeout(resolve, 60))
  expect([quiet.world.open, sent, quiet.dictation.phase().type]).toEqual([false, [false], "idle"])
  expect(quiet.calls).not.toContain("finish")
})

test("a talk waits for a word for as long as it takes", async () => {
  const run = setup({ quietMs: 20 })
  let over = false
  run.dictation.start({ pauseMs: 20, done: () => (over = true) })
  await Bun.sleep(80)
  expect(over).toBe(false)
  expect(run.dictation.phase().type).toBe("listening")
})

test("the orb is told when the person typed or attached something while it listened", async () => {
  const listen = async (meanwhile: { opening?: string; typed?: string; picture?: true; words?: string }) => {
    const run = setup()
    const touched: boolean[] = []
    run.dictation.start({ firstWordMs: 10_000, pauseMs: 2_000, done: (value) => void touched.push(value) })
    run.world.text += meanwhile.opening ?? ""
    await settle()

    if (meanwhile.words) run.say({ type: "words", settled: "", live: meanwhile.words })
    await settle()
    run.world.text += meanwhile.typed ?? ""

    if (meanwhile.picture) run.world.attached++
    run.dictation.complete()
    run.say({ type: "done", text: meanwhile.words ?? "" })
    await settle()

    return [touched, run.world.finished, run.world.text]
  }

  expect(await listen({ words: "What time is it?" })).toEqual([[false], 0, "What time is it?"])
  // Nobody spoke: what is in the box was typed.
  expect(await listen({ typed: "A private note" })).toEqual([[true], 0, "A private note"])
  expect(await listen({ opening: "A private note" })).toEqual([[true], 0, "A private note"])
  expect(await listen({ words: "Hello", typed: " and a private note" })).toEqual([
    [true],
    0,
    "Hello and a private note",
  ])
  expect(await listen({ words: "Hello", picture: true })).toEqual([[true], 0, "Hello"])
})

test("turning the orb off stops its own listening, not words the person has taken over", async () => {
  const orb = { firstWordMs: 10_000, pauseMs: 2_000, done: () => {} }
  const its = setup()
  its.dictation.start(orb)
  await settle()
  its.dictation.drop(orb)
  expect([its.world.open, its.dictation.phase().type]).toEqual([false, "idle"])

  const taken = setup()
  taken.dictation.start(orb)
  await settle()
  taken.dictation.finish()
  taken.dictation.drop(orb)
  await settle(300)
  taken.say({ type: "done", text: "Hello." })
  await settle()
  expect([taken.world.text, taken.world.finished]).toEqual(["Hello.", 1])
})

const FETCHING: DictationState = { ...READY, local: { state: "downloading", done: 5, total: 10 } }

const orb = { firstWordMs: 10_000, pauseMs: 2_000, done: () => {} }

test("pressed before the model is there, the orb's listening starts by itself once it is", async () => {
  const run = setup({ state: FETCHING })
  run.dictation.start(orb)
  await settle()
  expect([run.dictation.phase().type, run.world.open]).toEqual(["downloading", false])
  run.world.state = READY
  run.world.downloaded.resolve()
  await settle()
  expect([run.dictation.phase().type, run.world.open]).toEqual(["listening", true])
})

test("the microphone stays shut when the orb was turned off, or the box went away, while the model came", async () => {
  const off = setup({ state: FETCHING })
  off.dictation.start(orb)
  await settle()
  off.dictation.drop(orb)
  off.world.state = READY
  off.world.downloaded.resolve()
  await settle()
  expect([off.dictation.phase().type, off.world.open]).toEqual(["idle", false])

  const away = setup({ state: FETCHING, visible: () => false })
  away.dictation.start(orb)
  await settle()
  away.world.state = READY
  away.world.downloaded.resolve()
  await settle()
  expect([away.dictation.phase().type, away.world.open]).toEqual(["downloaded", false])
})

test("the microphone stays shut when the box goes away while the orb's listening is starting", async () => {
  const state = { shown: true }
  const run = setup({ visible: () => state.shown })
  run.dictation.start(orb)
  state.shown = false
  await settle()
  expect([run.dictation.phase().type, run.world.open]).toEqual(["idle", false])
})
