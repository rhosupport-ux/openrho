import { describe, expect, test } from "bun:test"
import { canGoNext, canSave, closed, readyToSave, start, transition, type State } from "./clones-machine"

const wav = Uint8Array.from([82, 73, 70, 70])

const opened = transition(closed, { type: "open" })

/** Every step of the sheet up to a clip in hand, as a person makes them. */
function reading(state: State = opened): State {
  const named = transition(state, { type: "owner", owner: "Sam Rivera" })
  const next = transition(named, { type: "next" })
  const reading = transition(next, { type: "clip.reading" })

  return transition(reading, { type: "clip.ready", wav, seconds: 9 })
}

function saving(state: State = reading()): State {
  const next = transition(state, { type: "next" })
  const named = transition(next, { type: "name", name: "Me, reading" })
  const agreed = transition(named, { type: "agree", agree: true })

  return transition(agreed, { type: "save" })
}

const draftOf = (state: State) => (state.type === "draft" || state.type === "saving" ? state.draft : undefined)

describe("the sheet, step by step", () => {
  test("it opens on whose voice, with nothing filled in", () => {
    expect(opened).toEqual({
      type: "draft",
      step: "whose",
      draft: { basis: "own", owner: "", name: "", agree: false, clip: { type: "none" } },
      attempt: 0,
      record: { type: "off" },
    })
    expect(canGoNext(opened)).toBe(false)
  })

  test("the words come next only once there is a name", () => {
    const blank = transition(opened, { type: "owner", owner: "   " })

    expect(canGoNext(blank)).toBe(false)
    expect(transition(blank, { type: "next" })).toBe(blank)

    const named = transition(blank, { type: "owner", owner: " Sam " })

    expect(canGoNext(named)).toBe(true)
    expect(transition(named, { type: "next" })).toMatchObject({ step: "read", draft: { owner: " Sam " } })
  })

  test("the last step comes only with a recording in hand", () => {
    const named = transition(opened, { type: "owner", owner: "Sam" })
    const atReading = transition(named, { type: "next" })

    expect(canGoNext(atReading)).toBe(false)
    expect(transition(atReading, { type: "next" })).toBe(atReading)

    const ready = transition(transition(atReading, { type: "clip.reading" }), {
      type: "clip.ready",
      wav,
      seconds: 9,
    })

    expect(canGoNext(ready)).toBe(true)
    expect(transition(ready, { type: "next" })).toMatchObject({ step: "save" })
  })

  test("back goes one step and no further than the first", () => {
    const back = transition(transition(reading(), { type: "next" }), { type: "back" })

    expect(back).toMatchObject({ step: "read" })
    expect(transition(transition(back, { type: "back" }), { type: "back" })).toMatchObject({ step: "whose" })
  })

  test("changing whose voice it is, or the name, takes the tick back", () => {
    const agreed = transition(reading(), { type: "agree", agree: true })

    expect(draftOf(transition(agreed, { type: "owner", owner: "Someone else" }))?.agree).toBe(false)
    expect(draftOf(transition(agreed, { type: "basis", basis: "permission" }))?.agree).toBe(false)
    // A name for the voice itself is not part of what was agreed to.
    expect(draftOf(transition(agreed, { type: "name", name: "Dad" }))?.agree).toBe(true)
  })
})

describe("the recording", () => {
  test("goes on, counts the seconds, and is read when it stops", () => {
    const on = transition(reading(), { type: "record.start" })

    expect(on).toMatchObject({ record: { type: "on", seconds: 0 }, draft: { clip: { type: "none" } } })

    const ticking = transition(on, { type: "record.tick", seconds: 4 })

    expect(ticking).toMatchObject({ record: { type: "on", seconds: 4 } })
    expect(transition(ticking, { type: "record.stop" })).toMatchObject({
      record: { type: "off" },
      draft: { clip: { type: "reading" } },
    })
  })

  test("starting again drops the one it had, and the tick with it", () => {
    const agreed = transition(reading(), { type: "agree", agree: true })
    const again = transition(agreed, { type: "record.start" })

    expect(draftOf(again)?.clip).toEqual({ type: "none" })
    expect(draftOf(again)?.agree).toBe(false)
  })

  test("a brought file that replaces the ticked recording takes the tick back with it", () => {
    const agreed = transition(reading(), { type: "agree", agree: true })
    const back = transition(transition(agreed, { type: "next" }), { type: "back" })
    const readingNew = transition(back, { type: "clip.reading" })

    expect(draftOf(readingNew)?.agree).toBe(false)
    // The new file is saved only with a tick of its own.
    expect(draftOf(transition(readingNew, { type: "clip.ready", wav, seconds: 5 }))?.agree).toBe(false)
  })

  test("one that could not be read keeps no recording and says why", () => {
    const bad = transition(reading(), { type: "clip.bad", code: "ref_audio_invalid" })

    expect(draftOf(bad)?.clip).toEqual({ type: "none" })
    expect(bad).toMatchObject({ code: "ref_audio_invalid" })
    expect(canGoNext(bad)).toBe(false)
  })

  test("a microphone that did not open says so, and the sheet stays where it was", () => {
    const asked = transition(reading(), { type: "record.start" })
    const failed = transition(asked, { type: "record.failed", code: "microphone" })

    expect(failed).toMatchObject({ step: "read", record: { type: "off" }, code: "microphone" })
    expect(draftOf(failed)?.clip).toEqual({ type: "none" })
  })
})

describe("saving", () => {
  test("waits for the name of the voice, the recording and the tick", () => {
    const atSave = transition(reading(), { type: "next" })

    expect(readyToSave(atSave)).toBe(false)
    expect(canSave(atSave)).toBe(false)
    expect(transition(atSave, { type: "save" })).toBe(atSave)

    const named = transition(atSave, { type: "name", name: "Me" })

    expect(canSave(named)).toBe(false)
    expect(canSave(transition(named, { type: "agree", agree: true }))).toBe(true)
  })

  test("goes once, and a second press while it is being made changes nothing", () => {
    const savingState = saving()

    expect(savingState).toMatchObject({ type: "saving", attempt: 1 })
    expect(transition(savingState, { type: "save" })).toBe(savingState)
  })

  test("comes back to the sheet with the recording still there when it fails", () => {
    const failed = transition(saving(), { type: "save.failed", attempt: 1, code: "too_many_clones" })

    expect(failed).toMatchObject({ type: "draft", step: "save", code: "too_many_clones" })
    expect(draftOf(failed)?.clip).toEqual({ type: "ready", wav, seconds: 9 })
    expect(canSave(failed)).toBe(true)
  })

  test("an answer from an older save is ignored", () => {
    const savingState = saving()

    expect(transition(savingState, { type: "save.failed", attempt: 0, code: "clone_busy" })).toBe(savingState)
    expect(transition(savingState, { type: "saved", attempt: 0, voice: { id: "c1", name: "Me" } })).toBe(savingState)
  })

  test("a voice that is made is shown with its sample to hear", () => {
    const made = transition(saving(), { type: "saved", attempt: 1, voice: { id: "c1", name: "Me" } })

    expect(made).toEqual({ type: "made", voice: { id: "c1", name: "Me" }, sample: { type: "none" } })
    expect(transition(made, { type: "sample.asking" })).toMatchObject({ sample: { type: "asking" } })
    expect(transition(made, { type: "sample.ready" })).toMatchObject({ sample: { type: "ready" } })
    expect(transition(made, { type: "sample.failed" })).toMatchObject({ sample: { type: "failed" } })
  })

  test("closing while it is being made leaves nothing behind, and a late voice does not reopen it", () => {
    const closedAgain = transition(saving(), { type: "close" })

    expect(closedAgain).toEqual(closed)
    expect(transition(closedAgain, { type: "saved", attempt: 1, voice: { id: "c1", name: "Me" } })).toBe(closedAgain)
  })

  test("closing from any step puts the recording away with it", () => {
    expect(transition(reading(), { type: "close" })).toEqual(closed)
    expect(transition(saving(), { type: "close" })).toEqual(closed)
    expect(transition(closed, { type: "close" })).toBe(closed)
  })
})

test("the sheet starts closed", () => {
  expect(closed).toEqual({ type: "closed" })
  expect(start).toEqual(opened)
})

test("while it records, the step stays: the microphone is never left open behind another step", () => {
  const events: Parameters<typeof transition>[1][] = [
    { type: "open" },
    { type: "owner", owner: "Sam" },
    { type: "next" },
    { type: "record.start" },
  ]

  const read = events.reduce<State>((state, event) => transition(state, event), closed)

  expect(transition(read, { type: "back" })).toBe(read)
  expect(transition(read, { type: "next" })).toBe(read)
})

test("a changed name or basis drops the recording that said the old line", () => {
  const ready = transition(
    transition(transition(transition(closed, { type: "open" }), { type: "owner", owner: "Sam Rivera" }), {
      type: "next",
    }),
    { type: "clip.ready", wav, seconds: 9 },
  )

  const draft = (state: ReturnType<typeof transition>) => (state.type === "draft" ? state.draft : undefined)

  expect(draft(ready)?.clip.type).toBe("ready")
  expect(draft(transition(ready, { type: "owner", owner: "Sam Rivera" }))?.clip.type).toBe("ready")
  expect(draft(transition(ready, { type: "owner", owner: "Alex Doe" }))?.clip.type).toBe("none")
  expect(draft(transition(ready, { type: "basis", basis: "own" }))?.clip.type).toBe("ready")
  expect(draft(transition(ready, { type: "basis", basis: "permission" }))?.clip.type).toBe("none")
})

test("while a brought file is read, no recording starts that it would then replace", () => {
  const busy = transition(reading(), { type: "clip.reading" })

  expect(transition(busy, { type: "record.start" })).toBe(busy)
})
