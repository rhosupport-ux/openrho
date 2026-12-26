import { describe, expect, test } from "bun:test"
import { createComputed, createRoot } from "solid-js"
import type { VoiceChunk, VoicePlatform } from "@/runtime/platform/voice"
import { createAudioPlayer } from "../../vendor/rhobear-design/parts/listen-bar/audio-player.js"
import type { Player, PlayerState } from "./player"
import { createReader, NO_SOUND, NO_SPEAKER, STOPPED, VOICE_STUCK } from "./reader"

/** The Listen bar's player as its README describes it, without sound: the test moves the time. `mute`: no speaker. */
function fakePlayer(mute = false) {
  const listeners = new Set<(state: PlayerState) => void>()
  const calls: string[] = []
  const rates: number[] = []
  let now: PlayerState = {
    status: "loading",
    position: 0,
    made: 0,
    length: null,
    rate: 1,
    waitingFor: null,
    error: null,
  }
  const say = (change: Partial<PlayerState>) => {
    now = { ...now, ...change }
    listeners.forEach((listener) => listener(now))
  }
  const player: Player = {
    add({ samples, sampleRate }) {
      rates.push(sampleRate)
      const made = now.made + samples.byteLength / 2 / sampleRate
      const reached = now.waitingFor !== null && made >= now.waitingFor
      // As the bar's own player: loading while the place asked for is not made yet.
      const waiting = now.waitingFor !== null && !reached
      say({
        made,
        status: waiting ? "loading" : now.status === "loading" && !mute ? "playing" : now.status,
        ...(reached && { position: now.waitingFor!, waitingFor: null }),
      })
    },
    end: () => say({ length: now.made }),
    fail: (error) => say({ status: "error", error }),
    play: () => void calls.push("play"),
    pause: () => say({ status: "paused" }),
    seek(seconds) {
      const to = Math.max(0, now.position + seconds)
      // As the bar's own player: a place not made yet is loading until it is.
      say(to > now.made ? { waitingFor: to, status: "loading" } : { position: to })
    },
    rate: (rate) => say({ rate }),
    level: () => 0.5,
    on(listener) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    state: () => now,
    destroy() {
      calls.push("destroy")
      say({ status: "closed" })
      listeners.clear()
    },
  }

  return { player, say, calls, rates, state: () => now }
}

/** The player the bar really uses, over a fake element: its `waitingFor` is the vendor's own, not a test's guess. */
function realPlayer() {
  const listeners = new Map<string, Set<() => void>>()
  let source = ""
  const audio = {
    currentTime: 0,
    playbackRate: 1,
    defaultPlaybackRate: 1,
    preservesPitch: true,
    volume: 1,
    error: null,
    get src() {
      return source
    },
    set src(value: string) {
      source = value
    },
    addEventListener(type: string, fn: () => void) {
      if (!listeners.has(type)) listeners.set(type, new Set())
      listeners.get(type)!.add(fn)
    },
    removeEventListener(type: string, fn: () => void) {
      listeners.get(type)?.delete(fn)
    },
    play: () => Promise.resolve(),
    pause: () => {},
    load: () => {},
    getAttribute: (name: string) => (name === "src" ? source : null),
    removeAttribute: (name: string) => {
      if (name === "src") source = ""
    },
    fire(type: string) {
      for (const fn of [...(listeners.get(type) ?? [])]) fn()
    },
  }

  return { player: createAudioPlayer({ audio: audio as unknown as HTMLAudioElement }), audio }
}

const TEN_SECONDS = { done: false, sampleRate: 1000, samples: new Uint8Array(20_000) }
const settle = () => new Promise((resolve) => setTimeout(resolve, 50))
// For what the reader's own short clocks bring about: a busy machine runs them late, so wait for it, not a fixed time.
const until = async (done: () => unknown) => {
  for (let pass = 0; pass < 400 && !done(); pass++) await new Promise((resolve) => setTimeout(resolve, 5))
}

function setup(input: {
  next?: () => Promise<VoiceChunk | undefined>
  start?: () => Promise<number>
  state?: () => Promise<unknown>
  mute?: boolean
  onPlaying?: (key: string | undefined) => void
  createPlayer?: () => Player
  times?: { quiet: number; patience: number; speaker: number; look: number }
}) {
  const players: ReturnType<typeof fakePlayer>[] = []
  const errors: string[] = []
  const offers: ({ output: string; use: () => void } | undefined)[] = []
  const chosen: unknown[] = []
  const asked: { text: string; selection?: unknown }[] = []
  const texts: string[] = []
  const selections: unknown[] = []
  const count = { pulls: 0, stops: 0, starts: 0 }
  const voice = {
    speakStart: async (text: string, selection?: unknown) => {
      asked.push({ text, selection })
      texts.push(text)
      selections.push(selection)
      count.starts++

      return input.start ? input.start() : 1
    },
    speakNext: async () => (count.pulls++, input.next ? input.next() : TEN_SECONDS),
    stop: async () => void count.stops++,
    choose: async (change: unknown) => (chosen.push(change), {}),
    state: input.state ?? (async () => ({})),
  } as unknown as VoicePlatform
  const reader = createReader(
    voice,
    (message, other) => void (errors.push(message), offers.push(other)),
    input.createPlayer ??
      (() => {
        const made = fakePlayer(input.mute)
        players.push(made)

        return made.player
      }),
    () => 1.5,
    input.times ?? { quiet: 15, patience: 60, speaker: 20, look: 5 },
    input.onPlaying,
  )

  return { reader, players, errors, offers, chosen, asked, texts, selections, count }
}

const never = () => new Promise<never>(() => {})
const local =
  (status: unknown, hostedReady = false) =>
  async () => ({ state: { output: "local", status, hostedReady } })

/** 16-bit mono sound of a shape a test asks for, as the voice host hands it over. */
const piece = (samples: Float32Array, rate = 8000): VoiceChunk => {
  const pcm = new Int16Array(samples.length)

  for (let at = 0; at < samples.length; at++)
    pcm[at] = Math.max(-32768, Math.min(32767, Math.round(samples[at]! * 32767)))

  return { done: false, sampleRate: rate, samples: new Uint8Array(pcm.buffer) }
}

/** Speech-like: a voice's harmonics, moving from syllable to syllable. */
const speech = (seconds: number, rate = 8000) => {
  const out = new Float32Array(Math.round(seconds * rate))
  let phase = 0

  for (let at = 0; at < out.length; at++) {
    const time = at / rate
    const syllable = Math.max(0, Math.sin(2 * Math.PI * 3.1 * time + Math.sin(time * 0.7)))
    const pitch = 150 + 60 * Math.sin(2 * Math.PI * 0.37 * time) + 30 * Math.sin(2 * Math.PI * 1.7 * time)

    phase += (2 * Math.PI * pitch) / rate
    out[at] = 0.25 * syllable * (Math.sin(phase) + 0.5 * Math.sin(2 * phase) + 0.25 * Math.sin(3 * phase))
  }

  return out
}

/** Speech-like sound cut into the pieces a voice hands over, each a different part of the same sentence. */
const speechPieces = (seconds: number, size = 0.3) => {
  const sound = speech(seconds)
  const step = Math.round(size * 8000)

  return Array.from({ length: Math.ceil(sound.length / step) }, (_, index) =>
    piece(sound.slice(index * step, (index + 1) * step)),
  )
}

/** The same half second again and again: a voice stuck on one stretch of sound. */
const stuck = (rate = 8000) => {
  const out = new Float32Array(rate / 2)

  for (let at = 0; at < out.length; at++) {
    const time = at / rate
    const envelope = Math.min(1, time / 0.02) * Math.exp(-2.4 * time)

    out[at] = 0.3 * envelope * (Math.sin(2 * Math.PI * 180 * time) + 0.6 * Math.sin(2 * Math.PI * 360 * time))
  }

  return out
}

/** A voice whose readings are given one after another, and a reader over it. */
function wildSetup(readings: VoiceChunk[][], rate = () => 1) {
  const players: ReturnType<typeof fakePlayer>[] = []
  const errors: string[] = []
  const texts: string[] = []
  const count = { stops: 0, starts: 0 }
  let queue: VoiceChunk[] = []

  const voice = {
    speakStart: async (text: string) => {
      count.starts++
      texts.push(text)
      queue = [...(readings[count.starts - 1] ?? [])]

      return count.starts
    },
    speakNext: async () => queue.shift() ?? { done: true },
    stop: async () => void count.stops++,
    choose: async () => ({}),
    state: async () => ({}),
  } as unknown as VoicePlatform
  const reader = createReader(
    voice,
    (message) => void errors.push(message),
    () => {
      const made = fakePlayer()
      players.push(made)

      return made.player
    },
    rate,
    { quiet: 15, patience: 60, speaker: 20, look: 5 },
  )

  return { reader, players, errors, texts, count }
}

const TEXT = "This is a normal sentence that a person would say out loud without any trouble at all."

describe("read aloud", () => {
  test("a reading opened in its bar is never, even for a moment, playing without its bar", () =>
    createRoot(async (dispose) => {
      const { reader } = setup({})
      const bare: string[] = []
      // The chat swaps the Listen bar for a stop button whenever a reply plays and no bar is open for it.
      createComputed(() => {
        if (reader.playing() === "a" && reader.opened() !== "a") bare.push("a")
      })

      reader.open("a", "hello")
      await settle()

      expect(bare).toEqual([])
      expect(reader.playing()).toBe("a")
      expect(reader.opened()).toBe("a")
      reader.stop()
      dispose()
    }))

  test("gives the player at once, fills it and is over when the last was heard", async () => {
    const chunks = [TEN_SECONDS, TEN_SECONDS, { done: true }]
    const { reader, players } = setup({ next: async () => chunks.shift() })
    const player = reader.open("a", "hello")
    expect([reader.playing(), reader.sounding(), players[0]!.calls]).toEqual(["a", false, ["play"]])
    await settle()
    expect(player.state()).toBe(players[0]!.state())
    expect([players[0]!.state().length, players[0]!.rates, reader.sounding()]).toEqual([20, [1000, 1000], true])
    players[0]!.say({ status: "ended" })
    expect([reader.playing(), reader.sounding()]).toEqual([undefined, false])
  })

  test("the ear is told a reading sounds until its last piece was played, not until the voice stopped making it", async () => {
    const sound: (string | undefined)[] = []
    const chunks = [TEN_SECONDS, { done: true }]
    const { reader, players } = setup({ next: async () => chunks.shift(), onPlaying: (key) => sound.push(key) })
    const reading = reader.read("a", "hello")

    // The voice has made all of it; the speaker still has seconds of it to play.
    await settle()
    expect([reader.playing(), sound]).toEqual(["a", ["a"]])

    players[0]!.say({ status: "ended" })
    expect(await reading).toBe(true)
    expect(sound).toEqual(["a", undefined])
  })

  test("a reading is over only when its last sound was heard, and then it says which it was", async () => {
    const chunks = [TEN_SECONDS, { done: true }]
    const { reader, players } = setup({ next: async () => chunks.shift() })
    let settled = false
    const reading = reader.read("a", "hello").then(() => (settled = true))
    await settle()
    expect([settled, reader.heard(), players[0]!.state().rate]).toEqual([false, undefined, 1.5])
    players[0]!.say({ status: "ended" })
    await reading
    expect(reader.heard()).toBe("a")
    reader.stop()
    expect(reader.heard()).toBeUndefined()
  })

  test("says which reading has its bar open, until it is closed or another is read", async () => {
    const { reader, players } = setup({})
    reader.open("a", "hello")
    expect(reader.opened()).toBe("a")
    void reader.read("b", "by itself")
    expect([reader.playing(), reader.opened()]).toEqual(["b", undefined])
    reader.open("c", "hello")
    players[2]!.player.destroy()
    expect(reader.opened()).toBeUndefined()
  })

  test("after the end, back 15 seconds plays it again from what was kept", async () => {
    const chunks = [TEN_SECONDS, { done: true }]
    const { reader, players, count } = setup({ next: async () => chunks.shift() })
    reader.open("a", "hello")
    await settle()
    players[0]!.say({ status: "ended", position: 10 })
    players[0]!.say({ status: "playing", position: 0 })
    expect([reader.playing(), reader.sounding(), count.starts]).toEqual(["a", true, 1])
  })

  test("makes about 30 seconds ahead, no more, and goes on as the person listens or goes forward", async () => {
    const { reader, players } = setup({})
    reader.open("a", "a long answer")
    await settle()
    expect(players[0]!.state().made).toBe(30)
    players[0]!.player.pause()
    await settle()
    expect(players[0]!.state().made).toBe(30)
    players[0]!.player.seek(15)
    await settle()
    expect(players[0]!.state().made).toBe(50)
    players[0]!.say({ waitingFor: 60 })
    await settle()
    expect(players[0]!.state().made).toBe(90)
  })

  test("closing the bar stops the making", async () => {
    let finish = (_: VoiceChunk) => {}
    const { reader, players, count } = setup({ next: () => new Promise((resolve) => (finish = resolve)) })
    const player = reader.open("a", "hello")
    await settle()
    const before = count.stops
    player.destroy()
    finish(TEN_SECONDS)
    await settle()
    expect([players[0]!.state().made, count.pulls, count.stops - before]).toEqual([0, 1, 1])
    expect(reader.playing()).toBeUndefined()
  })

  test("closing it while it waits 30 seconds ahead ends the reading too", async () => {
    const { reader, players, count } = setup({})
    const heard = reader.read("a", "a long answer")
    await settle()
    players[0]!.player.destroy()
    expect(await heard).toBe(true)
    expect(count.pulls).toBe(3)
  })

  test("another reading closes the one before it", async () => {
    const { reader, players } = setup({})
    reader.open("a", "one")
    reader.open("b", "two")
    await settle()
    expect(players[0]!.calls).toEqual(["play", "destroy"])
    expect([reader.playing(), players[0]!.state().made, players[1]!.state().made]).toEqual(["b", 0, 30])
  })

  test("a failure shows on the bar, and the window says it too", async () => {
    const start = async () => Promise.reject(new Error("no voice"))
    const bar = setup({ start })
    bar.reader.open("a", "hello")
    await settle()
    expect([bar.players[0]!.state().error, bar.errors, bar.reader.playing()]).toEqual([
      "no voice",
      ["no voice"],
      undefined,
    ])
    const orb = setup({ next: async () => ({ done: true, error: "no more" }) })
    expect(await orb.reader.read("a", "hello")).toBe(false)
    expect([orb.errors, orb.reader.playing()]).toEqual([["no more"], undefined])
  })

  test("one press reads: while the free voice is fetched it says how far it is, however long that takes", async () => {
    let done = 0
    let finish = (_: VoiceChunk) => {}
    const { reader, players, errors } = setup({
      state: async () => ({
        state: { output: "local", status: { state: "downloading", done: (done += 1e6), total: 201e6 } },
      }),
      next: () => new Promise((resolve) => (finish = resolve)),
    })
    reader.open("a", "hello")
    await settle()
    expect(reader.waiting()).toMatchObject({ state: "downloading", total: 201e6 })
    await settle()
    await settle()
    expect([errors, reader.playing()]).toEqual([[], "a"])
    finish(TEN_SECONDS)
    await settle()
    expect([reader.sounding(), players[0]!.state().made]).toEqual([true, 10])
  })

  test("a voice that never answers says it is getting ready, then ends and offers the voice that can read", async () => {
    const { reader, players, errors, offers, chosen, count } = setup({
      state: local({ state: "speaking" }, true),
      next: never,
    })
    reader.open("a", "hello")
    await until(() => reader.waiting())
    expect(reader.waiting()).toEqual({ state: "preparing" })
    await until(() => errors.length && offers.length)
    expect([errors, players[0]!.state().status, reader.playing(), reader.waiting()]).toEqual([
      [NO_SOUND],
      "error",
      undefined,
      undefined,
    ])
    offers[0]!.use()
    await settle()
    expect([chosen, count.starts]).toEqual([[{ output: "rhobear" }], 2])
  })

  test("waiting ahead of the made sound is not a voice that stays silent", async () => {
    let pulls = 0
    // The voice is behind the person and still making sound, each piece sooner than the patience clock.
    const { reader, players, errors } = setup({
      next: async () => {
        await new Promise((resolve) => setTimeout(resolve, 30))
        return pulls++ < 6 ? { done: false, sampleRate: 1000, samples: new Uint8Array(5000) } : never()
      },
      times: { quiet: 15, patience: 150, speaker: 40, look: 5 },
    })
    reader.open("a", TEXT)
    await until(() => players[0]?.state().made)
    players[0]!.player.seek(15)
    players[0]!.say({ status: "loading" })
    await until(() => players[0]!.state().waitingFor === null)
    expect([errors, players[0]!.state().position, reader.playing()]).toEqual([[], 15, "a"])
    reader.stop()
  })

  test("a voice that dies while the person waits ahead still ends", async () => {
    const chunks = [{ ...TEN_SECONDS, samples: new Uint8Array(2000) }]
    const { reader, players, errors } = setup({ next: async () => chunks.shift() ?? never() })
    reader.open("a", "hello")
    await until(() => players[0]?.state().made)
    players[0]!.player.seek(15)
    players[0]!.say({ status: "loading" })
    await until(() => errors.length)
    expect([errors, players[0]!.state().status, reader.playing()]).toEqual([[STOPPED], "error", undefined])
  })

  test("a voice that stops halfway says so instead of loading for ever", async () => {
    const chunks = [TEN_SECONDS]
    const { reader, players, errors } = setup({ next: async () => chunks.shift() ?? never() })
    reader.open("a", "hello")
    await until(() => players[0]?.state().made)
    // Heard to the end of what is made, with nothing more coming.
    players[0]!.say({ status: "loading", position: 10 })
    await until(() => errors.length)
    expect([errors, players[0]!.state().status, reader.playing()]).toEqual([[STOPPED], "error", undefined])
  })

  test("a voice that never answers ends with the player the bar really uses", async () => {
    const { reader, errors } = setup({ next: never, createPlayer: () => realPlayer().player })
    void reader.read("a", "hello")
    await until(() => errors.length)
    expect(errors).toEqual([NO_SOUND])
  })

  test("a download that stands still ends with the player the bar really uses", async () => {
    const { reader, errors } = setup({
      start: never,
      next: never,
      state: local({ state: "downloading", done: 5, total: 9 }),
      createPlayer: () => realPlayer().player,
    })
    void reader.read("a", "hello")
    await until(() => errors.length)
    expect(errors).toEqual([NO_SOUND])
  })

  test("a voice that stops halfway says so with the player the bar really uses", async () => {
    const audios: ReturnType<typeof realPlayer>["audio"][] = []
    let pulls = 0
    const { reader, errors } = setup({
      next: () =>
        pulls++ === 0 ? Promise.resolve({ done: false, sampleRate: 1000, samples: new Uint8Array(4000) }) : never(),
      createPlayer: () => {
        const made = realPlayer()
        audios.push(made.audio)

        return made.player
      },
      times: { quiet: 15, patience: 200, speaker: 40, look: 5 },
    })
    const player = reader.open("a", "hello")
    await until(() => player.state().made > 0)
    // The real player ends at the stretch it cut; the loose rest is made but never plays.
    const audio = audios[0]!
    audio.currentTime = 100
    audio.fire("timeupdate")
    audio.fire("ended")
    await until(() => errors.length)
    expect([errors, player.state().status]).toEqual([[STOPPED], "error"])
  })

  test("the offer to read with another voice drops the chat's own voice", async () => {
    const { reader, offers, selections } = setup({ state: local({ state: "speaking" }, true), next: never })
    void reader.read("a", "hello", { engine: "pocket", name: "michael" })
    await until(() => offers.length)
    offers[0]!.use()
    await until(() => selections.length > 1)
    expect(selections).toEqual([{ engine: "pocket", name: "michael" }, undefined])
    reader.stop()
  })

  test("a download that stands still ends too, and nothing is offered that cannot read", async () => {
    const { reader, errors, offers } = setup({
      state: local({ state: "downloading", done: 5, total: 9 }),
      start: never,
    })
    expect(await reader.read("a", "hello")).toBe(false)
    expect([errors, offers]).toEqual([[NO_SOUND], [undefined]])
  })

  test("a computer that plays nothing says so, also when the whole text was made at once", async () => {
    const chunks = [TEN_SECONDS]
    const { reader, players, errors, offers } = setup({
      state: local({ state: "speaking" }, true),
      next: async () => chunks.shift() ?? { done: true },
      mute: true,
    })
    reader.open("a", "hello")
    await until(() => reader.waiting())
    expect(reader.waiting()).toEqual({ state: "preparing" })
    await until(() => errors.length && offers.length)
    await settle()
    expect([errors, offers, players[0]!.state().status, reader.waiting()]).toEqual([
      [NO_SPEAKER],
      [undefined],
      "error",
      undefined,
    ])
  })

  test("a slow next piece is no silence while the last one still plays", async () => {
    const chunks = [Promise.resolve(TEN_SECONDS)]
    const { reader, errors } = setup({ next: () => chunks.shift() ?? never() })
    reader.open("a", "hello")
    await settle()
    await settle()
    await settle()
    expect([errors, reader.sounding(), reader.waiting()]).toEqual([[], true, undefined])
  })

  test("closing it while the voice never answers ends the reading", async () => {
    const { reader, players, errors } = setup({ next: never })
    const heard = reader.read("a", "hello")
    await new Promise((resolve) => setTimeout(resolve, 10))
    players[0]!.player.destroy()
    expect([await heard, errors]).toEqual([true, []])
  })

  test("the orb hears how loud it is, and nothing while paused", async () => {
    const { reader, players } = setup({})
    reader.open("a", "hello")
    await settle()
    expect(reader.level()).toBe(0.5)
    players[0]!.player.pause()
    expect([reader.level(), reader.playing()]).toEqual([0, "a"])
  })

  test("a reading heard to its end starts again at the beginning, not where it once waited", () =>
    createRoot(async (dispose) => {
      const { reader, players } = setup({ next: async () => TEN_SECONDS })
      reader.open("a", "a long answer")
      await settle()
      players[0]!.say({ position: 4 })
      reader.hold()
      // Play on the bar goes to the player itself; then it is heard to its end.
      players[0]!.say({ status: "playing" })
      players[0]!.say({ status: "ended" })
      reader.open("b", "another answer")
      await settle()
      const player = reader.open("a", "a long answer")
      await settle()

      expect(player.state().position).toBe(0)
      expect(player.state().waitingFor).toBe(null)
      reader.stop()
      dispose()
    }))

  test("a player that fails ends its reading and says why", () =>
    createRoot(async (dispose) => {
      const chunks = [Promise.resolve(TEN_SECONDS)]
      // It has sound before it fails, so the clock for a silent voice is not running.
      const { reader, players, errors } = setup({ next: () => chunks.shift() ?? never() })
      let ended: boolean | undefined
      void reader.read("a", "hello").then((ok) => (ended = ok))
      await settle()
      players[0]!.say({ status: "error", error: "the speaker went away" })
      await until(() => ended !== undefined)

      expect([ended, errors]).toEqual([false, ["the speaker went away"]])
      reader.stop()
      dispose()
    }))

  test("dictating after a reply was heard to its end leaves its bar open", () =>
    createRoot(async (dispose) => {
      const { reader, players } = setup({ next: async () => TEN_SECONDS })
      reader.open("a", "hello")
      await settle()
      players[0]!.say({ status: "ended" })
      reader.hold()

      expect([reader.opened(), players[0]!.calls.includes("destroy")]).toEqual(["a", false])
      reader.stop()
      dispose()
    }))

  test("a short word that could not be played does not hold up the answer", () =>
    createRoot(async (dispose) => {
      const { reader, players } = setup({})
      void reader.ready("talk:soon:mmhm", [{ samples: new Uint8Array(400), sampleRate: 1000 }])
      await settle()
      players[0]!.say({ status: "error", error: "no speaker" })
      void reader.read("answer", "the answer")
      await settle()

      expect(players[1]!.calls).toEqual(["play"])
      reader.stop()
      dispose()
    }))

  test("sound made ahead plays at once, with no voice call", async () => {
    const { reader, players, count } = setup({})
    void reader.ready("talk:soon:mmhm", [{ samples: new Uint8Array(2000), sampleRate: 1000 }])
    await settle()

    expect([count.starts, players[0]!.state().length, players[0]!.rates, reader.playing()]).toEqual([
      0,
      1,
      [1000],
      "talk:soon:mmhm",
    ])
  })

  test("an answer lets a word that is nearly done finish, and stops one that is not", async () => {
    const { reader, players } = setup({})
    void reader.ready("talk:soon:mmhm", [{ samples: new Uint8Array(2000), sampleRate: 1000 }])
    await settle()
    players[0]!.say({ position: 0.8 })

    void reader.read("answer", "the answer")
    expect([players[0]!.calls, reader.playing()]).toEqual([["play"], "answer"])

    // The word ends on its own and lets go; the answer's own signals stay as they were.
    players[0]!.say({ status: "ended" })
    expect([players[0]!.calls, reader.playing()]).toEqual([["play", "destroy"], "answer"])

    const next = setup({})
    void next.reader.ready("talk:soon:second", [{ samples: new Uint8Array(2000), sampleRate: 1000 }])
    await settle()
    void next.reader.read("answer", "the answer")
    expect([next.players[0]!.calls, next.reader.playing()]).toEqual([["play", "destroy"], "answer"])
  })

  const WORD = [{ samples: new Uint8Array(2000), sampleRate: 1000 }]

  test("the answer does not sound over a word that is still ending", async () => {
    const { reader, players } = setup({})
    void reader.ready("talk:soon:mmhm", WORD)
    await settle()
    players[0]!.say({ position: 0.8 })
    void reader.read("answer", "the answer")
    await settle()
    expect(players[1]!.calls).toEqual([])
    players[0]!.say({ status: "ended" })
    await settle()
    expect(players[1]!.calls).toEqual(["play"])
  })

  test("stopping also stops the word that was let finish", async () => {
    const { reader, players } = setup({})
    void reader.ready("talk:soon:mmhm", WORD)
    await settle()
    players[0]!.say({ position: 0.8 })
    void reader.read("answer", "the answer")
    reader.stop()
    await settle()
    expect([players[0]!.calls, players[1]!.calls]).toEqual([["play", "destroy"], ["destroy"]])
  })

  test("a word that was let finish is not watched any more once it is over", async () => {
    const { reader, players } = setup({})
    void reader.ready("talk:soon:mmhm", WORD)
    await settle()
    players[0]!.say({ position: 0.8 })
    let looks = 0
    const state = players[0]!.player.state
    players[0]!.player.state = () => (looks++, state())
    void reader.read("answer", "the answer")
    players[0]!.say({ status: "ended" })
    await settle()
    const after = looks
    await settle()
    expect(looks).toBe(after)
  })

  test("when the person begins to speak the reading waits, and its Listen button goes on with it", async () => {
    const { reader, players, count } = setup({})
    void reader.read("answer", "the answer")
    await settle()
    players[0]!.say({ position: 4 })
    reader.hold()
    expect([players[0]!.state().status, players.length]).toEqual(["paused", 1])

    expect(reader.open("answer", "the answer").state()).toBe(players[0]!.state())
    expect([count.starts, reader.opened()]).toEqual([1, "answer"])
  })

  test("a reading paused by dictation reports the pause, so its reply shows the Listen bar and goes on", async () => {
    let pulls = 0
    const { reader, players, count } = setup({ next: async () => (++pulls === 1 ? TEN_SECONDS : { done: true }) })
    const done = reader.read("answer", "One. Two.")
    await settle()
    players[0]!.say({ position: 1 })
    reader.hold()

    // The reply's own button is the stop button only while a reading it did not open is playing; a paused one is
    // the Listen bar's to go on with.
    expect(reader.paused()).toBe(true)

    // The bar goes on with the same sound, with no second voice call.
    reader.open("answer", "One. Two.")
    expect(count.starts).toBe(1)
    players[0]!.say({ status: "playing" })
    expect(reader.paused()).toBe(false)
    players[0]!.say({ status: "ended" })
    await settle()

    // What the automatic reading's queue asks: the group was heard to its end, so the next group follows.
    expect([await done, reader.heard()]).toEqual([true, "answer"])
  })

  test("a held reading that another one replaced is made again from the place it had", async () => {
    const { reader, players } = setup({})
    void reader.read("answer", "the answer")
    await settle()
    players[0]!.say({ position: 4 })
    reader.hold()
    void reader.read("talk:1", "what the talk says")
    reader.stop()
    reader.open("answer", "the answer")
    await settle()

    expect(players[2]!.state().position).toBe(4)
    reader.open("other", "another")
    await settle()
    expect(players[3]!.state().position).toBe(0)
  })

  test("a held reading the person closed begins at the start the next time", async () => {
    const { reader, players } = setup({})
    reader.open("answer", "the answer")
    await settle()
    players[0]!.say({ position: 4 })
    reader.hold()
    players[0]!.player.destroy()
    reader.open("answer", "the answer")
    await settle()

    expect(players[1]!.state().position).toBe(0)
  })

  test("a talk's own sentence has no Listen button to go on with: it stops", async () => {
    const { reader, players } = setup({})
    void reader.read("talk:1", "what the talk says")
    await settle()
    reader.hold()

    expect([players[0]!.calls.at(-1), reader.playing()]).toEqual(["destroy", undefined])
  })

  test("a filler word is not held: it stops", async () => {
    const { reader, players } = setup({})
    void reader.ready("talk:soon:mmhm", [{ samples: new Uint8Array(2000), sampleRate: 1000 }])
    await settle()
    reader.hold()

    expect([players[0]!.calls, reader.playing()]).toEqual([["play", "destroy"], undefined])
  })

  test("a word made ahead that cannot play says nothing about it", async () => {
    const { reader, errors, players } = setup({ mute: true })
    void reader.ready("talk:soon:mmhm", [{ samples: new Uint8Array(2000), sampleRate: 1000 }])
    await settle()
    await settle()

    expect([errors, players[0]!.state().status, reader.playing()]).toEqual([[], "error", undefined])
  })

  test("a reading paused in a sentence group goes on with the text its place was measured in", async () => {
    const { reader, players, asked } = setup({})
    void reader.read("answer", "One.")
    await settle()
    void reader.read("answer", "Two. Three.")
    await settle()
    players[1]!.say({ position: 1 })
    reader.hold()
    reader.stop()

    // The reply's bar has the whole reply; the place was measured in the group that was being read.
    reader.open("answer", "One. Two. Three.")
    await settle()

    expect(asked.at(-1)).toEqual({ text: "Two. Three.", selection: undefined })
  })

  test("a reading paused in a sentence group goes on with the rest of the reply after that group", async () => {
    const { reader, players, asked } = setup({})
    void reader.read("answer", "One.")
    await settle()
    void reader.read("answer", "Two.")
    await settle()
    players[1]!.say({ position: 1 })
    reader.hold()
    reader.stop()

    // The reply's bar has the whole reply; the place was measured in the second group of it.
    reader.open("answer", "One. Two. Three.")
    await settle()

    expect(asked.at(-1)).toEqual({ text: "Two. Three.", selection: undefined })
  })

  test("a reading paused in a group joined across a line break goes on with the rest of the reply", async () => {
    const { reader, players, asked } = setup({})
    void reader.read("answer", "Yes. Here is the answer.")
    await settle()
    players[0]!.say({ position: 1 })
    reader.hold()
    reader.stop()

    // The group was joined with spaces across the line break the reply has between its sentences.
    reader.open("answer", "Yes.\n\nHere is the answer. And more.")
    await settle()

    expect(asked.at(-1)?.text).toBe("Yes. Here is the answer. And more.")
  })

  test("a reading paused while read in the chat's voice goes on in that voice", async () => {
    const { reader, players, asked } = setup({})
    void reader.read("answer", "One.", "june")
    await settle()
    players[0]!.say({ position: 1 })
    reader.hold()
    reader.stop()

    reader.open("answer", "One.")
    await settle()

    expect(asked.at(-1)).toEqual({ text: "One.", selection: "june" })
  })

  test("a forward seek the voice is still making is not 'no sound'", async () => {
    const { reader, players, errors } = setup({
      // One second of speech every 25 ms: the voice is working on the place, it is just not there yet.
      next: async () => {
        await new Promise((resolve) => setTimeout(resolve, 25))

        return { done: false, sampleRate: 1000, samples: new Uint8Array(2000) }
      },
    })
    const player = reader.open("a", "a long answer")
    await until(() => players[0]!.state().made > 0)
    // Forward 15, the bar's own button, twice, from the start.
    player.seek(15)
    player.seek(15)
    await settle()
    await settle()
    await settle()
    await settle()

    expect([errors, reader.playing()]).toEqual([[], "a"])
  })

  test("a reading paused deep into an answer and resumed from its place is not 'no sound'", async () => {
    const { reader, players, errors } = setup({
      next: async () => {
        await new Promise((resolve) => setTimeout(resolve, 25))

        return { done: false, sampleRate: 1000, samples: new Uint8Array(2000) }
      },
    })
    reader.open("a", "a long answer")
    await until(() => players[0]!.state().made > 0)
    // Four seconds in, the person dictates: the reading is held, then the chat stops it.
    players[0]!.say({ position: 4 })
    reader.hold()
    reader.stop()
    reader.open("a", "a long answer")
    await settle()
    await settle()
    await settle()
    await settle()

    expect([errors, reader.playing()]).toEqual([[], "a"])
  })

  test("a voice that runs wild is stopped, and this text is read once more from its beginning", async () => {
    const loop = piece(stuck())
    const first = [...Array.from({ length: 12 }, () => loop), { done: true }]
    const second = [...speechPieces(0.9), { done: true }]
    const { reader, players, errors, texts, count } = wildSetup([first, second])
    const reading = reader.read("answer", TEXT)

    await until(() => players.length === 2)
    expect(players[0]!.state().status).toBe("closed")
    expect(players[0]!.state().made).toBeLessThan(3.5)
    await until(() => players[1]!.state().length !== null)
    players[1]!.say({ status: "ended" })

    expect(await reading).toBe(true)
    expect([texts, count.starts, count.stops, errors, reader.heard()]).toEqual([[TEXT, TEXT], 2, 2, [], "answer"])
  })

  test("a voice that runs wild twice stops, says one line, and never tries a third time", async () => {
    const loop = piece(stuck())
    const reading = [...Array.from({ length: 12 }, () => loop), { done: true }]
    const { reader, players, errors, texts, count } = wildSetup([reading, reading])
    const heard = reader.read("answer", TEXT)

    await until(() => reader.heard() === "answer")

    expect(await heard).toBe(true)
    expect([count.starts, texts, errors, players.length]).toEqual([2, [TEXT, TEXT], [VOICE_STUCK], 2])
    expect(players.map((player) => player.state().status)).toEqual(["closed", "closed"])
  })

  test("a healthy voice is never cut", async () => {
    const chunks = [...speechPieces(3), { done: true }]
    const { reader, players, errors, count } = wildSetup([chunks])
    const reading = reader.read("answer", TEXT)

    await until(() => players[0]!.state().length !== null)
    players[0]!.say({ status: "ended" })

    expect(await reading).toBe(true)
    expect([count.starts, count.stops, errors, reader.heard()]).toEqual([1, 1, [], "answer"])
  })

  test("a faster reading is watched before its speed is applied", async () => {
    const loop = piece(stuck())
    const first = [...Array.from({ length: 12 }, () => loop), { done: true }]
    const second = [...speechPieces(0.9), { done: true }]
    const { reader, players, errors, count } = wildSetup([first, second], () => 2)
    const reading = reader.read("answer", TEXT)

    await until(() => players.length === 2)
    await until(() => players[1]!.state().length !== null)
    players[1]!.say({ status: "ended" })

    expect(await reading).toBe(true)
    expect([count.starts, errors, players[1]!.state().rate]).toEqual([2, [], 2])
  })
})
