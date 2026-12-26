import { expect, jest, mock, test } from "bun:test"
import { createClientConnection } from "@openrho/client/solid"
import type { ServerEntry } from "@openrho/plugin/gui"
import { createRoot } from "solid-js"

// This suite has no JSX transform, and setup draws nothing: the row and the cover are only built when the app shows them.
mock.module("solid-js/jsx-dev-runtime", () => ({ jsxDEV: () => undefined, Fragment: undefined }))

const { default: setup } = await import("./renderer")

// The app's server list holds this plugin's own entries. A source that reads the list to build them reads itself, and
// the desktop window loops at its first start and never answers again.
test("the computers source never reads the app's server list", () => {
  createRoot((dispose) => {
    let reads = 0
    let source: (() => object) | undefined

    const local = {
      builtin: true,
      url: "http://127.0.0.1:1",
      data: { location: { info: () => undefined, default: () => ({}), integration: { list: () => [] } } },
    }

    // SAFETY: setup reads only these members of the plugin context until a row or a cover is drawn.
    setup({
      app: { platform: "desktop" },
      stores: { known: { value: { computers: [] }, set: () => undefined } },
      t: (key: string) => key,
      servers: { list: () => (reads++, ["local"]), get: () => local },
      add: (_: symbol, contribution: () => object) => (source = contribution),
    } as never)

    reads = 0
    source?.()

    expect(source).toBeDefined()
    expect(reads).toBe(0)
    dispose()
  })
})

// What an idle window asks of the cloud: each read of the engine's computer list is one GET /v1/machines.
const IDS = ["a", "b", "c"]

async function pass(ms: number) {
  for (let t = 0; t < ms; t += 500) {
    jest.advanceTimersByTime(500)

    for (let i = 0; i < 50; i++) await Promise.resolve()
  }
}

/** The plugin in a window of its own, with the app's real reconnect loop on every computer it lists. */
function idleWindow() {
  jest.useFakeTimers()
  const cloud = { online: new Set<string>(), asked: 0, hidden: false, focused: true, down: false }
  const cuts = new Set<() => void>()
  const realFetch = globalThis.fetch
  // SAFETY: the plugin's one call here is the list read, which uses only `ok` and `json` of the answer.
  globalThis.fetch = (async () => {
    cloud.asked++
    const computers = IDS.map((id) => ({ id, name: id, online: cloud.online.has(id) }))

    return { ok: !cloud.down, status: cloud.down ? 502 : 200, json: async () => ({ computers }) }
  }) as never
  Object.defineProperty(document, "hidden", { configurable: true, get: () => cloud.hidden })
  document.hasFocus = () => cloud.focused

  let source: (() => { entries: ServerEntry[] }) | undefined
  const connected = new Set<string>()

  const dispose = createRoot((dispose) => {
    const local = {
      builtin: true,
      url: "http://127.0.0.1:1",
      data: { location: { info: () => undefined, default: () => ({}), integration: { list: () => [] } } },
    }

    // SAFETY: setup reads only these members of the plugin context until a row or a cover is drawn.
    setup({
      app: { platform: "desktop" },
      stores: { known: { value: { computers: [] }, set: () => undefined } },
      t: (key: string) => key,
      servers: { list: () => ["local"], get: () => local },
      add: (_: symbol, contribution: never) => (source = contribution),
    } as never)

    return dispose
  })

  const streams: (() => void)[] = []

  // SAFETY: the connection calls only the event stream and, when quiet, the server's info.
  const api = (id: string): never =>
    ({
      event: {
        subscribe: async function* ({ signal }: { signal: AbortSignal }) {
          if (cloud.down || !cloud.online.has(id)) throw new Error("unreachable")
          connected.add(id)
          yield { type: "server.connected" }
          await new Promise<void>((resolve) => {
            cuts.add(resolve)
            signal.addEventListener("abort", () => resolve())
          })
          connected.delete(id)
        },
      },
      server: { info: async () => ({}) },
    }) as never

  return {
    cloud,
    connected,
    /** The network goes away for a while: every open stream drops and the list cannot be read. */
    async cut(ms: number) {
      cloud.down = true
      cuts.forEach((drop) => drop())
      cuts.clear()
      await pass(ms)
      cloud.down = false
    },
    /** The app makes one connection per listed computer as soon as the list names it. */
    async open() {
      await pass(1_000)

      for (const entry of source!().entries)
        streams.push(
          createRoot((dispose) => {
            createClientConnection(api(entry.id), {
              flushInterval: 16,
              idleTimeout: 1e9,
              probeAfter: 1e9,
              reconnect: (signal) => entry.reconnect!(signal).then(() => api(entry.id)),
              onEvent: () => undefined,
            })

            return dispose
          }),
        )
    },
    async perMinute(minutes = 5) {
      const before = cloud.asked
      await pass(minutes * 60_000)

      return (cloud.asked - before) / minutes
    },
    close() {
      streams.forEach((stop) => stop())
      dispose()
      globalThis.fetch = realFetch
      jest.useRealTimers()
    },
  }
}

test("an idle window with computers that are off hardly asks the cloud", async () => {
  const app = idleWindow()
  await app.open()
  await pass(120_000)

  const front = await app.perMinute()
  app.cloud.focused = false
  await pass(300_000)
  const behind = await app.perMinute(10)
  app.cloud.hidden = true
  await pass(300_000)
  const hidden = await app.perMinute(10)
  console.log("GET /v1/machines a minute, 3 off:", { front, behind, hidden })
  app.close()

  expect(front).toBeLessThanOrEqual(1.5)
  expect(behind).toBeLessThanOrEqual(0.4)
  expect(hidden).toBeLessThanOrEqual(0.4)
})

// A minimized window's streams carry the other computers' notices: a finished job, a question to allow.
for (const [name, on, within] of [
  ["every computer on", ["a", "b", "c"], 120_000],
  ["others off for long", ["a"], 330_000],
] as const)
  test(`a minimized window reconnects a computer after a network cut, ${name}`, async () => {
    const app = idleWindow()
    on.forEach((id) => app.cloud.online.add(id))
    await app.open()
    await pass(600_000)
    app.cloud.focused = false
    app.cloud.hidden = true
    await pass(600_000)
    expect([...app.connected].sort()).toEqual([...on])

    await app.cut(30_000)
    expect([...app.connected]).toEqual([])
    await pass(within)
    expect([...app.connected].sort()).toEqual([...on])
    app.close()
  })

test("a computer that comes online is connected within a minute, and at once on focus", async () => {
  const app = idleWindow()
  await app.open()
  await pass(600_000)

  app.cloud.online.add("a")
  await pass(60_000)
  expect([...app.connected]).toEqual(["a"])
  const one = await app.perMinute()
  console.log("GET /v1/machines a minute, 1 on and 2 off:", one)
  expect(one).toBeLessThanOrEqual(1.5)

  app.cloud.focused = false
  await pass(600_000)
  app.cloud.online.add("b")
  app.cloud.focused = true
  window.dispatchEvent(new Event("focus"))
  await pass(2_000)
  expect(app.connected.has("b")).toBe(true)
  app.close()
})
