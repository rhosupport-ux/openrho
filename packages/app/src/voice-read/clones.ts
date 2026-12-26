/**
 * A voice of one's own: what the voice service is asked, and the words it answers with. The consent sentence and the
 * line to read out come from the service (GET /v1/voice/clones) and are never typed in here.
 */
import type { ServerApi } from "@/runtime/server/api"

/** Whose voice it is: the person's own, or someone who said they may. */
export type Basis = "own" | "permission"

/** What a person reads after the consent line (Aesop, public domain): about ten seconds of ordinary speech. */
export const READING =
  "The north wind and the sun were arguing about which of them was stronger, when a traveler came along wrapped in a warm cloak."

/** The voice a copy of a voice is spoken in, at the price the panel already shows for Premium. */
export const PREMIUM = "rhobear-tts-premium"

/** What the service takes, as the page takes it. */
export const NAME_MAX = 40

export const OWNER_MAX = 80

type ClonesEndpoint = ServerApi["experimental"]["rhobear"]["voice"]["clones"]["list"]

type CreateEndpoint = ServerApi["experimental"]["rhobear"]["voice"]["clones"]["create"]

/** The service's answer, once core has read it. */
export type Clones = NonNullable<Awaited<ReturnType<ClonesEndpoint>>>

/** One saved voice, as the service lists it. */
export type SavedVoice = Clones["clones"][number]

/** The voice that was just made. */
export type MadeVoice = NonNullable<Awaited<ReturnType<CreateEndpoint>>>

export type CloneBody = {
  readonly name: string
  readonly owner_name: string
  readonly ref_audio: string
  readonly ref_text: string
  readonly consent: { readonly basis: Basis; readonly accepted: true }
}

/** The consent sentence with the name typed into it, or a stand-in while there is no name yet. */
export function named(line: string, owner: string): string {
  // A function, so a "$" in a name is said as it is written.
  return line.replaceAll("{owner_name}", () => owner.trim() || "the person named above")
}

/** Everything the person says: the consent line, then the reading. The service hears it as written. */
export function readOut(line: string, owner: string): string {
  return `${named(line, owner)} ${READING}`
}

/** The voice a saved copy is spoken in. */
export function cloneVoice(id: string) {
  return { model: PREMIUM, voice: `clone:${id}` }
}

/** Sound as the service takes it: base64, in one line, a few bytes at a time so a long clip cannot overflow a call. */
export function base64(bytes: Uint8Array): string {
  let text = ""

  for (let at = 0; at < bytes.length; at += 0x8000) {
    text += String.fromCharCode(...bytes.subarray(at, at + 0x8000))
  }

  return btoa(text)
}

/** What is sent to make a voice: exactly what the web page sends. */
export function cloneBody(input: {
  name: string
  owner: string
  basis: Basis
  line: string
  audio: Uint8Array
}): CloneBody {
  const owner = input.owner.trim()

  return {
    name: input.name.trim(),
    owner_name: owner,
    ref_audio: base64(input.audio),
    ref_text: readOut(input.line, owner),
    consent: { basis: input.basis, accepted: true },
  }
}

// Each code the service answers with, and the two this app adds: no answer at all, and a microphone that did not open.
const WORDS = new Map([
  ["unauthorized", "unauthorized"],
  ["app_session_required", "unauthorized"],
  ["consent_required", "consent_required"],
  ["owner_name_invalid", "owner_name_invalid"],
  ["name_invalid", "name_invalid"],
  ["consent_line_missing", "consent_line_missing"],
  ["consent_not_spoken", "consent_not_spoken"],
  ["consent_check_unavailable", "consent_check_unavailable"],
  ["ref_audio_invalid", "ref_audio_invalid"],
  ["too_many_clones", "too_many_clones"],
  ["clone_busy", "clone_busy"],
  ["clone_failed", "clone_failed"],
  ["account_deletion_in_progress", "account_deletion_in_progress"],
  ["too_many_samples", "too_many_samples"],
  ["not_found", "not_found"],
  ["voice_clones_off", "voice_clones_off"],
  ["offline", "offline"],
  ["microphone", "microphone"],
  ["nothing_heard", "nothing_heard"],
])

/**
 * The sentence for what went wrong, as a key in en.ts. The service answers with a code; anything else — a broken
 * connection, an address that did not answer — is the plainest line there is.
 */
export function problem(code: string): string {
  // A request that never reached anything says so, whichever way the browser words it.
  if (/fetch|network|offline/i.test(code)) return "openrho.voice.yours.problem.offline"

  const known = WORDS.get(code)

  return `openrho.voice.yours.problem.${known ?? "other"}`
}
