import { expect, test } from "bun:test"
import { createRoot } from "solid-js"
import type { Player, PlayerState } from "./player"
import { createListenBars } from "./bar"
import { NO_SOUND } from "./reader"

// happy-dom draws nothing: without this the bar's opening move throws in the middle of the press.
Element.prototype.animate ??= () => ({ cancel() {} }) as Animation

test("a bar that failed says so in the app's words, not with the reader's own constant", () =>
  createRoot(async (dispose) => {
    let listener = (_: PlayerState) => {}

    let now: PlayerState = {
      status: "loading",
      position: 0,
      made: 0,
      length: null,
      rate: 1,
      waitingFor: null,
      error: null,
    }

    const player: Player = {
      add() {},
      end() {},
      fail: (error) => listener((now = { ...now, status: "error", error })),
      play() {},
      pause() {},
      seek() {},
      rate() {},
      level: () => 0,
      on(next) {
        listener = next
        next(now)

        return () => {}
      },
      state: () => now,
      destroy() {},
    }

    const bars = createListenBars(
      { open: () => player, opened: () => "a", waiting: () => undefined },
      { rate: () => 1, setRate: () => {} },
      (key: string) => `[${key}]`,
    )

    const place = document.createElement("div")
    document.body.append(place)
    const remove = bars(place, "a", () => "hello")
    place.querySelector("button")!.click()
    player.fail(NO_SOUND)
    await new Promise((resolve) => setTimeout(resolve, 20))

    expect(place.textContent).toContain("[voice.read.silent]")
    expect(place.textContent).not.toContain(NO_SOUND)
    remove()
    place.remove()
    dispose()
  }))

test("a browser that refuses storage still reads at the chosen speed, and does not change it", () =>
  createRoot((dispose) => {
    let opened = 0
    const rates: number[] = []
    const setRates: number[] = []

    const player: Player = {
      add() {},
      end() {},
      fail() {},
      play() {},
      pause() {},
      seek() {},
      rate: (value) => rates.push(value),
      level: () => 0,
      on: () => () => {},
      state: () => ({
        status: "loading",
        position: 0,
        made: 0,
        length: null,
        rate: 1,
        waitingFor: null,
        error: null,
      }),
      destroy() {},
    }

    const bars = createListenBars(
      { open: () => (opened++, player), opened: () => "b", waiting: () => undefined },
      { rate: () => 1.5, setRate: (value) => setRates.push(value) },
      (key: string) => `[${key}]`,
    )

    const kept = Object.getOwnPropertyDescriptor(globalThis, "localStorage")!
    let tried = 0
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      value: {
        getItem: () => null,
        setItem: () => {
          tried++
          throw new Error("QuotaExceededError")
        },
      },
    })

    const place = document.createElement("div")
    document.body.append(place)
    const remove = bars(place, "b", () => "hello")
    place.querySelector("button")!.click()
    Object.defineProperty(globalThis, "localStorage", kept)

    expect([tried, opened]).toEqual([1, 1])
    // The bar's own fallback speed is not the person's: it is dropped, not written back to Settings.
    expect([rates.at(-1), setRates]).toEqual([1.5, []])
    remove()
    place.remove()
    dispose()
  }))
