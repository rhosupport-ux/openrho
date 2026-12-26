import { expect, test } from "bun:test"
import { createRoot, createSignal } from "solid-js"
import type { Cleanup, VoiceListening } from "@openrho/plugin/gui"
import { createVoiceHost, type AppVoiceBox } from "./voice"

function setup() {
  const host = createVoiceHost()
  const calls: string[] = []
  const [playing, setPlaying] = createSignal<string>()

  const box = (name: string, visible = () => true): AppVoiceBox => ({
    visible,
    listen: () => void calls.push(`${name} listens`),
    drop: () => void calls.push(`${name} drops`),
    finish: () => void calls.push(`${name} finishes`),
    listening: () => false,
    waiting: () => undefined,
    trouble: () => false,
    level: () => 0.5,
    text: () => name,
    canSend: () => true,
    send: () => void calls.push(`${name} sends`),
    working: () => false,
    follow: () => ({ working: () => false, reply: () => undefined }),
  })

  const reader = {
    playing,
    sounding: () => !!playing(),
    level: () => 0.25,
    read: async (key: string) => {
      setPlaying(key)

      return true
    },
    stop() {
      calls.push(`stops ${playing()}`)
      setPlaying(undefined)
    },
  }

  /** One plugin's voice, and what the host runs when that plugin goes away. */
  const plugin = (id: string) => {
    const cleanups: Cleanup[] = []

    const voice = host.forPlugin(id, (fn) => {
      cleanups.push(fn)

      return fn
    })

    return { voice, remove: () => cleanups.forEach((fn) => void fn()) }
  }

  return { host, calls, box, reader, setPlaying, plugin }
}

const listening: VoiceListening = { firstWordMs: 10, pauseMs: 10, done: () => {} }

test("a plugin talks to the question box on screen, and to none when no box is", () =>
  createRoot((dispose) => {
    const run = setup()
    const { voice } = run.plugin("rho-orb")
    const [shown, show] = createSignal(true)
    expect(voice.box()).toBeUndefined()
    run.host.show(run.box("chat"))
    const hide = run.host.show(run.box("new page", shown))
    expect(voice.box()?.text()).toBe("new page")
    expect(voice.box()).toBe(voice.box())
    show(false)
    expect(voice.box()?.text()).toBe("chat")
    show(true)
    hide()
    expect(voice.box()?.text()).toBe("chat")
    dispose()
  }))

test("a plugin that goes away lets go of the microphone and stops reading, and can start neither again", async () => {
  const run = setup()
  const { voice, remove } = run.plugin("rho-orb")
  run.host.show(run.box("chat"))
  run.host.connect(run.reader)
  const box = voice.box()!
  box.listen(listening)
  await voice.read("1", "Hello.")
  run.calls.length = 0
  remove()
  expect(run.calls).toEqual(["chat drops", "stops rho-orb:1"])
  box.listen(listening)
  expect(await voice.read("2", "Again.")).toBe(false)
  expect(run.calls).toEqual(["chat drops", "stops rho-orb:1"])
})

test("a plugin sees and stops only its own readings", async () => {
  const run = setup()
  const { voice, remove } = run.plugin("rho-orb")
  run.host.connect(run.reader)
  run.setPlaying("a reply the person started")
  expect([voice.reading(), voice.sounding(), voice.level()]).toEqual([undefined, false, 0])
  voice.stop()
  remove()
  expect(run.calls).toEqual([])
  const other = run.plugin("rho-orb").voice
  expect(await other.read("7", "Hello.")).toBe(true)
  expect([other.reading(), other.sounding(), other.level()]).toEqual(["7", true, 0.25])
})

test("only the one who started listening is cancelled", () => {
  const run = setup()
  const { voice } = run.plugin("rho-orb")
  run.host.show(run.box("chat"))
  voice.box()!.cancel()
  expect(run.calls).toEqual([])
  voice.box()!.listen(listening)
  voice.box()!.cancel()
  expect(run.calls).toEqual(["chat listens", "chat drops"])
})

test("nothing is read before the app has its voice", async () => {
  const { voice } = setup().plugin("rho-orb")
  expect(await voice.read("1", "Hello.")).toBe(false)
})
