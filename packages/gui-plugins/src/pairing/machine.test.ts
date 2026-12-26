import { describe, expect, test } from "bun:test"
import {
  CODE_TIMEOUT_MS,
  SCREEN_READ_RETRIES,
  SCREEN_TIMEOUT_MS,
  TAILSCALE_CHECK_TIMEOUT_MS,
  TAILSCALE_DOWNLOAD_URL,
  TAILSCALE_LOGIN_TIMEOUT_MS,
  TAILSCALE_RETRIES,
  TAILSCALE_RETRY_DELAY_MS,
  TAILSCALE_SERVE_TIMEOUT_MS,
  createPairingState,
  dialogUrl,
  pairingEffectFailed,
  remainingSeconds,
  transitionPairing,
  viewDialog,
  viewPairingPage,
  type PairingEffect,
  type PairingEvent,
  type PairingState,
} from "./machine"

const ADDRESS = "https://pair.example"

// Folds the events in order, keeping every effect the machine asked for.
const replay = (events: readonly PairingEvent[], state: PairingState = createPairingState()) =>
  events.reduce<{ state: PairingState; effects: readonly PairingEffect[] }>(
    (last, event) => {
      const next = transitionPairing(last.state, event)

      return { state: next.state, effects: [...last.effects, ...next.effects] }
    },
    { state, effects: [] },
  )

const step = (state: PairingState, event: PairingEvent) => transitionPairing(state, event)

// Fails every read of the display setting, and ends every wait between them, until the machine stops reading it.
const failReads = (state: PairingState) =>
  Array.from({ length: (SCREEN_READ_RETRIES + 1) * 2 }).reduce<{
    state: PairingState
    effects: readonly PairingEffect[]
  }>(
    (last) => {
      const current = last.state.screen

      if (current.status !== "loading") return last

      const attempt = current.attempt
      const next = step(
        last.state,
        current.step === "reading"
          ? { type: "screen.read.failed", attempt }
          : { type: "wait.ended", for: "screen", attempt },
      )

      return { state: next.state, effects: [...last.effects, ...next.effects] }
    },
    { state, effects: [] },
  )

const start: readonly PairingEvent[] = [
  { type: "server.changed", available: true },
  { type: "main.changed", main: { status: "active", generation: 1 } },
]

// Main generation 1 is active and the server is listed; the read of the display setting is attempt 1.
const started = replay(start).state

// The same with an address from an earlier pairing.
const remembered = replay(start, createPairingState(ADDRESS)).state

// The place is open and no address is known.
const choosing = step(started, { type: "dialog.opened" }).state

// The dialog shows a code that expires 60 s after it loaded at 1000.
const ready = replay(
  [{ type: "dialog.opened" }, { type: "code.loaded", attempt: 2, code: "abc", expiresIn: 60, now: 1_000 }],
  remembered,
).state

const setScreen = (generation: number, attempt: number, enabled: boolean): PairingEffect => ({
  type: "set-screen",
  generation,
  attempt,
  enabled,
  timeoutMs: SCREEN_TIMEOUT_MS,
})

describe("an address of the person's own", () => {
  test("without one the place waits for the person, and asks nobody for anything", () => {
    const opened = step(started, { type: "dialog.opened" })

    expect(opened.effects).toEqual([{ type: "open-dialog" }])
    expect(viewDialog(opened.state.dialog)).toEqual({ kind: "choose" })
  })

  test("one from an earlier pairing gives the code at once", () => {
    const opened = step(remembered, { type: "dialog.opened" })

    expect(opened.effects).toEqual([
      { type: "open-dialog" },
      { type: "fetch-code", attempt: 2, timeoutMs: CODE_TIMEOUT_MS },
    ])
    expect(viewDialog(opened.state.dialog)).toEqual({ kind: "loading" })
    expect(viewDialog(ready.dialog)).toEqual({
      kind: "ready",
      url: `${ADDRESS}/auth/connect/abc`,
      qr: JSON.stringify({ code: "abc", urls: [ADDRESS] }),
      refreshing: false,
    })
  })

  test("saving one stores it and gives a code through it; another ends the refresh in flight", () => {
    const saved = step(choosing, { type: "address.saved", address: ADDRESS })

    expect(saved.effects).toEqual([
      { type: "store-address", address: ADDRESS },
      { type: "fetch-code", attempt: 2, timeoutMs: CODE_TIMEOUT_MS },
    ])

    const refreshing = step(ready, { type: "code.refresh" }).state
    const other = step(refreshing, { type: "address.saved", address: "https://other.example" })

    expect(other.effects).toEqual([
      { type: "abort", attempt: 3 },
      { type: "store-address", address: "https://other.example" },
      { type: "fetch-code", attempt: 4, timeoutMs: CODE_TIMEOUT_MS },
    ])

    const loaded = step(other.state, { type: "code.loaded", attempt: 4, code: "def", expiresIn: 60, now: 2_000 })

    expect(dialogUrl(loaded.state.dialog)).toBe("https://other.example/auth/connect/def")
  })

  test("saving the one already shown does nothing; clearing it goes back to choosing", () => {
    expect(step(ready, { type: "address.saved", address: ADDRESS }).state).toBe(ready)

    const cleared = step(ready, { type: "address.saved", address: undefined })

    expect(cleared.effects).toEqual([{ type: "store-address", address: undefined }])
    expect(viewDialog(cleared.state.dialog)).toEqual({ kind: "choose" })
  })

  test("a closed dialog ignores a save, and a store that fails to write ends nothing", () => {
    expect(step(started, { type: "address.saved", address: ADDRESS }).state).toBe(started)
    expect(pairingEffectFailed({ type: "store-address", address: ADDRESS })).toBeUndefined()
  })

  test("the local server going away ends the refresh and shows unavailable; coming back gives a new code", () => {
    const refreshing = step(ready, { type: "code.refresh" }).state
    const gone = step(refreshing, { type: "server.changed", available: false })

    expect(gone.effects).toEqual([{ type: "abort", attempt: 3 }])
    expect(viewDialog(gone.state.dialog)).toEqual({ kind: "unavailable" })
    expect(viewPairingPage(gone.state)).toMatchObject({ unavailable: true, pairDisabled: true, mainActive: true })
    expect(step(gone.state, { type: "server.changed", available: true }).effects).toEqual([
      { type: "fetch-code", attempt: 4, timeoutMs: CODE_TIMEOUT_MS },
    ])
  })

  test("main restarting or going leaves the code on screen", () => {
    for (const main of [{ status: "pending" }, { status: "inactive" }, { status: "active", generation: 2 }] as const)
      expect(step(ready, { type: "main.changed", main }).state.dialog).toBe(ready.dialog)
    expect(viewPairingPage(step(ready, { type: "main.changed", main: { status: "inactive" } }).state)).toMatchObject({
      unavailable: true,
      mainActive: false,
    })
  })

  test("a refresh keeps the code on screen, and a failed one offers to try again", () => {
    const refreshing = step(ready, { type: "code.refresh" })

    expect(refreshing.effects).toEqual([{ type: "fetch-code", attempt: 3, timeoutMs: CODE_TIMEOUT_MS }])
    expect(viewDialog(refreshing.state.dialog)).toMatchObject({ kind: "ready", refreshing: true })
    expect(step(refreshing.state, { type: "code.refresh" }).state).toBe(refreshing.state)

    const failed = step(refreshing.state, { type: "code.failed", attempt: 3 })

    expect(viewDialog(failed.state.dialog)).toEqual({ kind: "code-error" })
    expect(step(failed.state, { type: "code.refresh" }).effects).toEqual([
      { type: "fetch-code", attempt: 4, timeoutMs: CODE_TIMEOUT_MS },
    ])
  })

  test("the clock replaces a code once it expires, even after the window slept past it", () => {
    expect(remainingSeconds(ready.dialog, 31_000)).toBe(30)
    expect(remainingSeconds(ready.dialog, 500)).toBe(60)
    expect(step(ready, { type: "tick", now: 60_000 }).state).toBe(ready)
    expect(step(ready, { type: "tick", now: 900_000 }).effects).toEqual([
      { type: "fetch-code", attempt: 3, timeoutMs: CODE_TIMEOUT_MS },
    ])
  })

  test("answers for another attempt change nothing", () => {
    const loading = step(remembered, { type: "dialog.opened" }).state

    expect(step(loading, { type: "code.failed", attempt: 99 }).state).toBe(loading)
    expect(step(ready, { type: "code.loaded", attempt: 2, code: "late", expiresIn: 60, now: 2_000 }).state).toBe(ready)
  })

  test("closing ends its request; disposing ends every request and ignores later answers", () => {
    const refreshing = step(ready, { type: "code.refresh" }).state

    expect(step(refreshing, { type: "dialog.closed" }).effects).toEqual([{ type: "abort", attempt: 3 }])

    const disposed = step(refreshing, { type: "disposed" })

    expect(disposed.effects).toEqual([
      { type: "abort", attempt: 1 },
      { type: "abort", attempt: 3 },
      { type: "close-dialog" },
    ])
    expect(step(disposed.state, { type: "dialog.opened" }).state).toBe(disposed.state)
  })
})

describe("the display sleep setting", () => {
  test("reads that give up offer Try again and keep the switch enabled", () => {
    const exhausted = failReads(started)

    expect(exhausted.effects.flatMap((effect) => (effect.type === "wait" ? [effect.delayMs] : []))).toEqual([
      1_000, 2_000, 4_000,
    ])
    expect(exhausted.effects.filter((effect) => effect.type === "read-screen")).toHaveLength(SCREEN_READ_RETRIES)
    expect(exhausted.state.screen).toEqual({ status: "failed", generation: 1, previous: undefined })
    // The query kept the switch disabled on its error, with "Try again" under it and no way to.
    expect(viewPairingPage(exhausted.state)).toMatchObject({
      screenError: true,
      screenDisabled: false,
      screenChecked: false,
    })

    // "Try again" reads the setting afresh, with its own retries.
    const retried = step(exhausted.state, { type: "screen.retry" })
    const read = exhausted.state.issued + 1

    expect(retried.effects).toEqual([
      { type: "read-screen", generation: 1, attempt: read, timeoutMs: SCREEN_TIMEOUT_MS },
    ])
    expect(retried.state.screen).toEqual({
      status: "loading",
      generation: 1,
      attempt: read,
      step: "reading",
      failures: 0,
    })
    expect(viewPairingPage(retried.state)).toMatchObject({ screenError: false, screenDisabled: true })
    expect(step(retried.state, { type: "screen.retry" }).state).toBe(retried.state)
    expect(step(retried.state, { type: "screen.read.succeeded", attempt: read, enabled: true }).state.screen).toEqual({
      status: "ready",
      generation: 1,
      enabled: true,
    })

    const toggled = step(exhausted.state, { type: "screen.toggled", enabled: true })
    const attempt = exhausted.state.issued + 1

    expect(toggled.effects).toEqual([setScreen(1, attempt, true)])
    expect(viewPairingPage(toggled.state)).toMatchObject({
      screenError: false,
      screenDisabled: true,
      screenChecked: true,
    })
    // A second flip while the change runs waits for it.
    expect(step(toggled.state, { type: "screen.toggled", enabled: false }).state).toBe(toggled.state)

    const on = step(toggled.state, { type: "screen.change.succeeded", attempt })

    expect(on.state.screen).toEqual({ status: "ready", generation: 1, enabled: true })
    expect(on.effects).toEqual([{ type: "abort", attempt }])
  })

  test("a change that finishes after main restarts never writes into the new generation, and errors do not carry over", () => {
    const changing = replay(
      [
        { type: "screen.read.succeeded", attempt: 1, enabled: false },
        { type: "screen.toggled", enabled: true },
      ],
      started,
    )

    expect(changing.effects).toContainEqual(setScreen(1, 2, true))

    const restarted = step(changing.state, { type: "main.changed", main: { status: "active", generation: 2 } })

    expect(restarted.effects).toContainEqual({ type: "abort", attempt: 2 })
    expect(restarted.effects).toContainEqual({
      type: "read-screen",
      generation: 2,
      attempt: 3,
      timeoutMs: SCREEN_TIMEOUT_MS,
    })

    const read = step(restarted.state, { type: "screen.read.succeeded", attempt: 3, enabled: false }).state

    expect(read.screen).toEqual({ status: "ready", generation: 2, enabled: false })
    // The old generation's change answers late; the query wrote it under generation 2's key.
    expect(step(read, { type: "screen.change.succeeded", attempt: 2 }).state).toBe(read)
    expect(step(read, { type: "screen.change.failed", attempt: 2 }).state).toBe(read)

    // A failure on generation 1 never shows under whatever main is next.
    const failed = step(changing.state, { type: "screen.change.failed", attempt: 2 }).state

    expect(viewPairingPage(failed).screenError).toBe(true)
    ;([{ status: "pending" }, { status: "inactive" }, { status: "active", generation: 2 }] as const).forEach((main) => {
      expect(viewPairingPage(step(failed, { type: "main.changed", main }).state).screenError).toBe(false)
    })
  })

  test("a failed change shows the setting it left and allows another try", () => {
    const on = replay([{ type: "screen.read.succeeded", attempt: 1, enabled: true }], started).state

    // Flipping to the value it already has changes nothing.
    expect(step(on, { type: "screen.toggled", enabled: true }).state).toBe(on)

    const toggled = step(on, { type: "screen.toggled", enabled: false }).state

    expect(viewPairingPage(toggled)).toMatchObject({ screenChecked: false, screenDisabled: true, screenError: false })

    const failed = step(toggled, { type: "screen.change.failed", attempt: 2 }).state

    expect(viewPairingPage(failed)).toMatchObject({ screenChecked: true, screenDisabled: false, screenError: true })
    expect(step(failed, { type: "screen.toggled", enabled: false }).effects).toEqual([setScreen(1, 3, false)])
  })

  test("answers for another attempt change nothing, and disposing ends the running request", () => {
    const waiting = step(started, { type: "screen.read.failed", attempt: 1 })

    expect(waiting.effects).toEqual([
      { type: "abort", attempt: 1 },
      { type: "wait", for: "screen", attempt: 2, delayMs: 1_000 },
    ])
    // Tailscale's wait never ends the display setting's wait with the same number.
    expect(step(waiting.state, { type: "wait.ended", for: "tailscale", attempt: 2 }).state).toBe(waiting.state)
    expect(step(waiting.state, { type: "screen.read.succeeded", attempt: 1, enabled: true }).state).toBe(waiting.state)
    expect(step(started, { type: "screen.read.succeeded", attempt: 0, enabled: true }).state).toBe(started)
    expect(step(started, { type: "screen.change.succeeded", attempt: 1 }).state).toBe(started)
    expect(step(started, { type: "screen.toggled", enabled: true }).state).toBe(started)

    const reading = step(waiting.state, { type: "wait.ended", for: "screen", attempt: 2 })

    expect(reading.effects).toEqual([
      { type: "abort", attempt: 2 },
      { type: "read-screen", generation: 1, attempt: 3, timeoutMs: SCREEN_TIMEOUT_MS },
    ])

    const disposed = step(reading.state, { type: "disposed" })

    expect(disposed.effects).toEqual([{ type: "abort", attempt: 3 }])
    expect(step(disposed.state, { type: "screen.read.succeeded", attempt: 3, enabled: true }).state).toBe(
      disposed.state,
    )
  })

  test("a request that throws before it answers ends its phase", () => {
    expect(pairingEffectFailed(setScreen(1, 2, true))).toEqual({ type: "screen.change.failed", attempt: 2 })
    expect(
      pairingEffectFailed({ type: "read-screen", generation: 1, attempt: 1, timeoutMs: SCREEN_TIMEOUT_MS }),
    ).toEqual({ type: "screen.read.failed", attempt: 1 })
  })
})

describe("Use Tailscale", () => {
  const LOGIN_URL = "https://login.tailscale.com/a/abc"

  const tailscaleView = (state: PairingState) =>
    state.dialog.status === "tailscale" ? viewDialog(state.dialog) : undefined

  test("pressing it in the ready dialog ends the code work and checks Tailscale", () => {
    const pressed = step(ready, { type: "tailscale.requested" })

    expect(pressed.state.dialog).toEqual({
      status: "tailscale",
      attempt: 3,
      step: "checking",
      url: undefined,
      retries: 0,
    })
    expect(pressed.effects).toEqual([{ type: "tailscale-check", attempt: 3, timeoutMs: TAILSCALE_CHECK_TIMEOUT_MS }])
  })

  test("Tailscale not installed opens the download page and offers to get it", () => {
    const { state, effects } = replay(
      [{ type: "tailscale.requested" }, { type: "tailscale.result", attempt: 2, result: { status: "not-installed" } }],
      choosing,
    )

    expect(state.dialog).toEqual({ status: "tailscale", attempt: 2, step: "install", url: undefined, retries: 0 })
    expect(effects).toEqual([
      { type: "tailscale-check", attempt: 2, timeoutMs: TAILSCALE_CHECK_TIMEOUT_MS },
      { type: "abort", attempt: 2 },
      { type: "open-external", url: TAILSCALE_DOWNLOAD_URL },
    ])

    const again = step(state, { type: "tailscale.requested" })

    expect(again.state.dialog).toEqual({
      status: "tailscale",
      attempt: 3,
      step: "checking",
      url: undefined,
      retries: 0,
    })
    expect(again.effects).toEqual([
      { type: "abort", attempt: 2 },
      { type: "tailscale-check", attempt: 3, timeoutMs: TAILSCALE_CHECK_TIMEOUT_MS },
    ])
  })

  test("logged out opens the sign-in URL once and polls while the person signs in", () => {
    const login = replay(
      [
        { type: "tailscale.requested" },
        { type: "tailscale.result", attempt: 2, result: { status: "login", url: LOGIN_URL } },
      ],
      choosing,
    )

    expect(login.state.dialog).toEqual({ status: "tailscale", attempt: 2, step: "login", url: LOGIN_URL, retries: 0 })
    expect(login.effects).toEqual([
      { type: "tailscale-check", attempt: 2, timeoutMs: TAILSCALE_CHECK_TIMEOUT_MS },
      { type: "abort", attempt: 2 },
      { type: "open-external", url: LOGIN_URL },
      { type: "wait", for: "tailscale", attempt: 2, delayMs: TAILSCALE_RETRY_DELAY_MS },
    ])

    // The same answer on the next poll never opens the browser again.
    const polled = replay(
      [
        { type: "wait.ended", for: "tailscale", attempt: 2 },
        { type: "tailscale.result", attempt: 3, result: { status: "login", url: LOGIN_URL } },
      ],
      login.state,
    )

    expect(polled.state.dialog).toEqual({ status: "tailscale", attempt: 3, step: "login", url: LOGIN_URL, retries: 1 })
    expect(polled.effects).toEqual([
      { type: "tailscale-check", attempt: 3, timeoutMs: TAILSCALE_CHECK_TIMEOUT_MS },
      { type: "abort", attempt: 3 },
      { type: "wait", for: "tailscale", attempt: 3, delayMs: TAILSCALE_RETRY_DELAY_MS },
    ])

    // A new sign-in URL, as when the last one expired, opens again.
    const renewed = step(polled.state, {
      type: "tailscale.result",
      attempt: 3,
      result: { status: "login", url: "https://login.tailscale.com/a/def" },
    })

    expect(renewed.state.dialog).toEqual({
      status: "tailscale",
      attempt: 3,
      step: "login",
      url: "https://login.tailscale.com/a/def",
      retries: 1,
    })
    expect(renewed.effects).toEqual([
      { type: "abort", attempt: 3 },
      { type: "open-external", url: "https://login.tailscale.com/a/def" },
      { type: "wait", for: "tailscale", attempt: 3, delayMs: TAILSCALE_RETRY_DELAY_MS },
    ])
  })

  test("giving up after the retries shows the failure, and trying again checks afresh", () => {
    // One poll short of the cap: the next logged-out answer fails the flow.
    const at: PairingState = {
      ...choosing,
      issued: 2,
      dialog: { status: "tailscale", attempt: 2, step: "login", url: LOGIN_URL, retries: TAILSCALE_RETRIES - 1 },
    }

    const failed = step(at, { type: "tailscale.result", attempt: 2, result: { status: "login", url: LOGIN_URL } })

    expect(failed.state.dialog).toEqual({ status: "failed" })
    expect(failed.effects).toEqual([{ type: "abort", attempt: 2 }])

    const again = step(failed.state, { type: "tailscale.requested" })

    expect(again.state.dialog).toEqual({
      status: "tailscale",
      attempt: 3,
      step: "checking",
      url: undefined,
      retries: 0,
    })
    expect(again.effects).toEqual([{ type: "tailscale-check", attempt: 3, timeoutMs: TAILSCALE_CHECK_TIMEOUT_MS }])
  })

  test("a machine that needs signing in starts the sign-in, which answers with the URL to open", () => {
    const started = replay(
      [
        { type: "tailscale.requested" },
        { type: "tailscale.result", attempt: 2, result: { status: "login-needed" } },
        { type: "tailscale.result", attempt: 3, result: { status: "login", url: LOGIN_URL } },
      ],
      choosing,
    )

    expect(started.state.dialog).toEqual({ status: "tailscale", attempt: 3, step: "login", url: LOGIN_URL, retries: 0 })
    expect(started.effects).toEqual([
      { type: "tailscale-check", attempt: 2, timeoutMs: TAILSCALE_CHECK_TIMEOUT_MS },
      { type: "abort", attempt: 2 },
      { type: "tailscale-login", attempt: 3, timeoutMs: TAILSCALE_LOGIN_TIMEOUT_MS },
      { type: "abort", attempt: 3 },
      { type: "open-external", url: LOGIN_URL },
      { type: "wait", for: "tailscale", attempt: 3, delayMs: TAILSCALE_RETRY_DELAY_MS },
    ])
  })

  test("logged in sets up Serve, and the address it finds pairs the dialog with no typing", () => {
    const serve = replay(
      [{ type: "tailscale.requested" }, { type: "tailscale.result", attempt: 2, result: { status: "ready" } }],
      choosing,
    )

    expect(serve.state.dialog).toEqual({ status: "tailscale", attempt: 3, step: "serving", url: undefined, retries: 0 })
    expect(serve.effects).toEqual([
      { type: "tailscale-check", attempt: 2, timeoutMs: TAILSCALE_CHECK_TIMEOUT_MS },
      { type: "abort", attempt: 2 },
      { type: "tailscale-serve", attempt: 3, timeoutMs: TAILSCALE_SERVE_TIMEOUT_MS },
    ])

    const address = "https://computer.example.ts.net"
    const served = step(serve.state, { type: "tailscale.result", attempt: 3, result: { status: "served", address } })

    expect(served.state.address).toBe(address)
    expect(served.state.dialog).toEqual({ status: "code", attempt: 4, address })
    expect(served.effects).toEqual([
      { type: "abort", attempt: 3 },
      { type: "store-address", address },
      { type: "fetch-code", attempt: 4, timeoutMs: CODE_TIMEOUT_MS },
    ])
  })

  test("Serve needing HTTPS shows Tailscale's own link and tries Serve again", () => {
    const { state, effects } = replay(
      [
        { type: "tailscale.requested" },
        { type: "tailscale.result", attempt: 2, result: { status: "ready" } },
        {
          type: "tailscale.result",
          attempt: 3,
          result: { status: "https-off", url: "https://login.tailscale.com/a/consent" },
        },
      ],
      choosing,
    )

    expect(state.dialog).toEqual({
      status: "tailscale",
      attempt: 3,
      step: "https-off",
      url: "https://login.tailscale.com/a/consent",
      retries: 0,
    })
    expect(effects.at(-1)).toEqual({ type: "abort", attempt: 3 })

    // Trying again runs the check from the top, so Serve runs once HTTPS is on.
    const again = step(state, { type: "tailscale.requested" })

    expect(again.state.dialog).toEqual({
      status: "tailscale",
      attempt: 4,
      step: "checking",
      url: undefined,
      retries: 0,
    })
    expect(again.effects).toEqual([
      { type: "abort", attempt: 3 },
      { type: "tailscale-check", attempt: 4, timeoutMs: TAILSCALE_CHECK_TIMEOUT_MS },
    ])
  })

  test("a failed call ends the flow with its own failure, and trying again checks afresh", () => {
    const { state } = replay([{ type: "tailscale.requested" }, { type: "tailscale.failed", attempt: 2 }], choosing)

    expect(state.dialog).toEqual({ status: "failed" })
    expect(viewDialog(state.dialog)).toEqual({ kind: "failed" })

    const again = step(state, { type: "tailscale.requested" })

    expect(again.state.dialog).toEqual({
      status: "tailscale",
      attempt: 3,
      step: "checking",
      url: undefined,
      retries: 0,
    })
    expect(again.effects).toEqual([{ type: "tailscale-check", attempt: 3, timeoutMs: TAILSCALE_CHECK_TIMEOUT_MS }])
  })

  test("answers for another attempt change nothing", () => {
    const { state } = replay([{ type: "tailscale.requested" }], choosing)

    expect(step(state, { type: "tailscale.result", attempt: 99, result: { status: "not-installed" } }).state).toBe(
      state,
    )
    expect(step(state, { type: "tailscale.failed", attempt: 99 }).state).toBe(state)
  })

  test("closing the dialog ends the flow's requests", () => {
    const { state, effects } = replay(
      [
        { type: "tailscale.requested" },
        { type: "tailscale.result", attempt: 2, result: { status: "login", url: LOGIN_URL } },
      ],
      choosing,
    )

    expect(effects).toEqual([
      { type: "tailscale-check", attempt: 2, timeoutMs: TAILSCALE_CHECK_TIMEOUT_MS },
      { type: "abort", attempt: 2 },
      { type: "open-external", url: LOGIN_URL },
      { type: "wait", for: "tailscale", attempt: 2, delayMs: TAILSCALE_RETRY_DELAY_MS },
    ])

    const closed = step(state, { type: "dialog.closed" })

    expect(closed.state.dialog).toEqual({ status: "closed" })
    expect(closed.effects).toContainEqual({ type: "abort", attempt: 2 })
  })

  test("the local server going away during the flow shows unavailable", () => {
    const { state } = replay(
      [
        { type: "tailscale.requested" },
        { type: "tailscale.result", attempt: 2, result: { status: "ready" } },
        { type: "server.changed", available: false },
      ],
      choosing,
    )

    expect(state.dialog).toEqual({ status: "unavailable" })
  })

  test("the views say where the flow is", () => {
    const { state: checking } = replay([{ type: "tailscale.requested" }], choosing)

    expect(tailscaleView(checking)).toEqual({ kind: "tailscale-checking" })

    const { state: login } = replay(
      [
        { type: "tailscale.requested" },
        { type: "tailscale.result", attempt: 2, result: { status: "login", url: LOGIN_URL } },
      ],
      choosing,
    )

    expect(tailscaleView(login)).toEqual({ kind: "tailscale-login", url: true })

    const { state: serving } = replay(
      [{ type: "tailscale.requested" }, { type: "tailscale.result", attempt: 2, result: { status: "ready" } }],
      choosing,
    )

    expect(tailscaleView(serving)).toEqual({ kind: "tailscale-serving" })

    const { state: install } = replay(
      [{ type: "tailscale.requested" }, { type: "tailscale.result", attempt: 2, result: { status: "not-installed" } }],
      choosing,
    )

    expect(tailscaleView(install)).toEqual({ kind: "tailscale-install" })

    const { state: https } = replay(
      [
        { type: "tailscale.requested" },
        { type: "tailscale.result", attempt: 2, result: { status: "ready" } },
        {
          type: "tailscale.result",
          attempt: 3,
          result: { status: "https-off", url: "https://login.tailscale.com/a/consent" },
        },
      ],
      choosing,
    )

    expect(tailscaleView(https)).toEqual({ kind: "tailscale-https", url: "https://login.tailscale.com/a/consent" })
  })
})
