/**
 * The sheet that makes a voice: whose voice and its name, the words read out, the recording, the consent and the name
 * of the voice. One state, one transition; the calls it leads to are made by the driver in the panel.
 */
import type { Basis } from "./clones"

export type Step = "whose" | "read" | "save"

/** The recording in hand. A ready one holds the sound itself, so nothing is written to disk and nothing is read twice. */
export type Clip =
  | { readonly type: "none" }
  | { readonly type: "reading" }
  | { readonly type: "ready"; readonly wav: Uint8Array; readonly seconds: number }

/** What the person has filled in, and kept across the steps. */
export type Draft = {
  readonly basis: Basis
  readonly owner: string
  readonly name: string
  readonly agree: boolean
  readonly clip: Clip
}

export type Voice = { readonly id: string; readonly name: string }

/** The microphone, as far as the sheet shows it. */
export type Record = { readonly type: "off" } | { readonly type: "on"; readonly seconds: number }

/** The sample of a voice that was just made. */
export type Sample = { readonly type: "none" | "asking" | "ready" | "failed" }

const SAMPLE = { "sample.asking": "asking", "sample.ready": "ready", "sample.failed": "failed" } as const

export type State =
  | { readonly type: "closed" }
  | {
      readonly type: "draft"
      readonly step: Step
      readonly draft: Draft
      /** Counts the saves, so an answer to an older one is not taken for this one. */
      readonly attempt: number
      readonly record: Record
      /** The code of what last went wrong, as en.ts names it. */
      readonly code?: string
    }
  | { readonly type: "saving"; readonly draft: Draft; readonly attempt: number }
  | { readonly type: "made"; readonly voice: Voice; readonly sample: Sample }

export type Event =
  | { readonly type: "open" }
  | { readonly type: "close" }
  | { readonly type: "basis"; readonly basis: Basis }
  | { readonly type: "owner"; readonly owner: string }
  | { readonly type: "name"; readonly name: string }
  | { readonly type: "agree"; readonly agree: boolean }
  | { readonly type: "next" }
  | { readonly type: "back" }
  | { readonly type: "record.start" }
  | { readonly type: "record.tick"; readonly seconds: number }
  | { readonly type: "record.stop" }
  | { readonly type: "record.failed"; readonly code: string }
  | { readonly type: "clip.reading" }
  | { readonly type: "clip.ready"; readonly wav: Uint8Array; readonly seconds: number }
  | { readonly type: "clip.bad"; readonly code: string }
  | { readonly type: "clip.drop" }
  | { readonly type: "save" }
  | { readonly type: "saved"; readonly attempt: number; readonly voice: Voice }
  | { readonly type: "save.failed"; readonly attempt: number; readonly code: string }
  | { readonly type: "sample.asking" }
  | { readonly type: "sample.ready" }
  | { readonly type: "sample.failed" }

export const closed: State = { type: "closed" }

export const start: State = {
  type: "draft",
  step: "whose",
  draft: { basis: "own", owner: "", name: "", agree: false, clip: { type: "none" } },
  attempt: 0,
  record: { type: "off" },
}

/** The words come only with a name; the last step only with a recording in hand. */
export function canGoNext(state: State): boolean {
  if (state.type !== "draft") return false

  if (state.step === "whose") return state.draft.owner.trim().length > 0

  return state.step === "read" && state.draft.clip.type === "ready"
}

/** Everything the service needs is there: the name of the voice, the recording and the tick. */
export function readyToSave(state: State): boolean {
  if (state.type !== "draft" && state.type !== "saving") return false

  const { draft } = state

  return draft.owner.trim().length > 0 && draft.name.trim().length > 0 && draft.clip.type === "ready" && draft.agree
}

/** The Save button, which is only on the last step. */
export function canSave(state: State): boolean {
  return state.type === "draft" && state.step === "save" && readyToSave(state)
}

/** The sheet while it is being filled in, and nothing else. */
export const drafting = (state: State) => (state.type === "draft" ? state : undefined)

/** The sheet while the voice is being made. */
export const making = (state: State) => (state.type === "saving" ? state : undefined)

/** The voice that was made, with its sample. */
export const made = (state: State) => (state.type === "made" ? state : undefined)

const withDraft = (state: State, draft: Partial<Draft>): State =>
  state.type === "draft" ? { ...state, draft: { ...state.draft, ...draft }, code: undefined } : state

/**
 * The next state, or the same one when the event does not apply: a step that cannot be left, an answer to a save that
 * is no longer the one in flight. Every exit from a step is here, so nothing can be left half done.
 */
export function transition(state: State, event: Event): State {
  if (event.type === "close") return state.type === "closed" ? state : closed

  if (event.type === "open") return state.type === "closed" ? start : state

  if (state.type === "saving") {
    if (event.type === "saved" && event.attempt === state.attempt)
      return { type: "made", voice: event.voice, sample: { type: "none" } }

    if (event.type === "save.failed" && event.attempt === state.attempt)
      return {
        type: "draft",
        step: "save",
        draft: state.draft,
        attempt: state.attempt,
        record: { type: "off" },
        code: event.code,
      }

    return state
  }

  if (state.type === "made") {
    if (event.type !== "sample.asking" && event.type !== "sample.ready" && event.type !== "sample.failed") return state

    const sample = SAMPLE[event.type]

    return state.sample.type === sample ? state : { ...state, sample: { type: sample } }
  }

  if (state.type === "closed") return state

  switch (event.type) {
    // The recording says the name, and the consent record the basis: a change of either needs a new recording.
    case "basis":
      if (state.draft.basis === event.basis) return state

      return withDraft(state, { basis: event.basis, agree: false, clip: { type: "none" } })

    case "owner":
      if (state.draft.owner === event.owner) return state

      return withDraft(state, { owner: event.owner, agree: false, clip: { type: "none" } })

    case "name":
      return withDraft(state, { name: event.name })

    case "agree":
      return withDraft(state, { agree: event.agree })

    case "next": {
      if (state.record.type === "on" || !canGoNext(state)) return state

      if (state.step === "whose") return { ...state, step: "read", code: undefined }

      return { ...state, step: "save", code: undefined }
    }

    case "back": {
      if (state.record.type === "on") return state

      if (state.step === "save") return { ...state, step: "read", code: undefined }

      if (state.step === "read") return { ...state, step: "whose", code: undefined }

      return state
    }

    case "record.start":
      // A file still being read would land on top of the recording and replace it.
      if (state.record.type === "on" || state.draft.clip.type === "reading") return state

      return {
        ...state,
        record: { type: "on", seconds: 0 },
        draft: { ...state.draft, clip: { type: "none" }, agree: false },
        code: undefined,
      }

    case "record.tick":
      if (state.record.type !== "on") return state

      return { ...state, record: { type: "on", seconds: event.seconds } }

    case "record.stop":
      if (state.record.type !== "on") return state

      return { ...state, record: { type: "off" }, draft: { ...state.draft, clip: { type: "reading" } } }

    case "record.failed":
      return { ...state, record: { type: "off" }, code: event.code }

    case "clip.reading":
      // A new file is not the recording the tick was given for.
      return { ...state, draft: { ...state.draft, clip: { type: "reading" }, agree: false }, code: undefined }

    case "clip.ready":
      return {
        ...state,
        draft: { ...state.draft, clip: { type: "ready", wav: event.wav, seconds: event.seconds } },
        code: undefined,
      }

    case "clip.bad":
      return { ...state, draft: { ...state.draft, clip: { type: "none" }, agree: false }, code: event.code }

    case "clip.drop":
      return withDraft(state, { clip: { type: "none" }, agree: false })

    case "save":
      if (!canSave(state)) return state

      return { type: "saving", draft: state.draft, attempt: state.attempt + 1 }

    default:
      return state
  }
}
