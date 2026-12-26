import { describe, expect, test } from "bun:test"
import { HOME_SESSIONS_PLACEHOLDER_DELAY_MS, HOME_SESSIONS_REVEAL_MS } from "@/home/sessions/load-machine"
import {
  createLoadingPhase,
  LOADING_IN_MS,
  LOADING_OUT_MS,
  LOADING_QUIET_MS,
  LOADING_SWEEP_MS,
  selectLoadingPresent,
  selectLoadingShown,
  transitionLoading,
  type LoadingEvent,
  type LoadingPhase,
} from "./loading"

const replay = (events: LoadingEvent[], phase: LoadingPhase = "idle") => events.reduce(transitionLoading, phase)

const QUIET: LoadingEvent = { type: "quiet.elapsed" }

const HIDE: LoadingEvent = { type: "hide" }

const SHOW: LoadingEvent = { type: "show" }

const END: LoadingEvent = { type: "exit.ended" }

describe("grey shapes timing", () => {
  test("the chat list's own timing, for computer and phone alike", () => {
    expect(LOADING_QUIET_MS).toBe(HOME_SESSIONS_PLACEHOLDER_DELAY_MS)
    expect(LOADING_IN_MS).toBe(HOME_SESSIONS_REVEAL_MS)
    expect(LOADING_OUT_MS).toBe(150)
    expect(LOADING_SWEEP_MS).toBe(1_800)
  })

  test("nothing shows for the first 250 ms, so a fast answer never flashes", () => {
    expect(createLoadingPhase(false)).toBe("idle")
    expect(createLoadingPhase(true)).toBe("waiting")

    const fast = replay([HIDE])
    expect(fast).toBe("idle")
    expect(selectLoadingPresent(fast)).toBe(false)
  })

  test("the shapes stand after the wait, then leave the moment the content is there", () => {
    const shown = replay([QUIET], "waiting")
    expect(shown).toBe("shown")
    expect(selectLoadingPresent(shown)).toBe(true)
    expect(selectLoadingShown(shown)).toBe(true)

    const leaving = replay([HIDE], shown)
    expect(leaving).toBe("leaving")
    expect(selectLoadingPresent(leaving)).toBe(true)
    expect(selectLoadingShown(leaving)).toBe(false)

    const gone = replay([END], leaving)
    expect(gone).toBe("idle")
    expect(selectLoadingPresent(gone)).toBe(false)
  })

  test("content that goes away again starts the wait over instead of showing at once", () => {
    const shown = replay([QUIET], "waiting")
    const leaving = replay([HIDE], shown)
    const again = replay([SHOW], leaving)

    expect(again).toBe("waiting")
    expect(selectLoadingShown(again)).toBe(false)
    expect(replay([QUIET], again)).toBe("shown")
  })

  test("a timer that lands after the content is there changes nothing", () => {
    expect(replay([HIDE, QUIET])).toBe("idle")
    expect(replay([END, QUIET])).toBe("idle")
    expect(replay([END], "shown")).toBe("shown")
  })
})
