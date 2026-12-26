/**
 * A voice of one's own, on the RHOBEAR voice service: the account's saved voices, a new one from a recording that
 * starts with the consent line, a free sample, and deleting one. Every call goes out with the account session core
 * holds; the app only ever sees these answers.
 */
import { CloudRefusal } from "./account"
import { cloudBase, type Fetch } from "./device"

/** One saved voice, as the service lists it. */
export type VoiceClone = {
  id: string
  name: string
  ownerName: string
  consentBasis: "own" | "permission"
  createdAt?: string
}

/** The list, what may still be made, and the consent words the service sends (with `{owner_name}` in them). */
export type VoiceClones = {
  clones: VoiceClone[]
  max: number
  canMake: boolean
  canHear: boolean
  consent: { own?: string; permission?: string }
  consentLine?: string
}

/** Exactly the body the web page sends, so the service reads it as it always has. */
export type NewVoice = {
  name: string
  owner_name: string
  ref_audio: string
  ref_text: string
  consent: { basis: "own" | "permission"; accepted: boolean }
}

const CLONES = "/v1/voice/clones"

/** Reading a list and making a voice are quick; a voice takes the service up to two minutes to build. */
const QUICK = 20_000
const BUILD = 180_000

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" ? (value as Record<string, unknown>) : {}

const shown = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= 512 && !/[\x00-\x1f\x7f-\x9f]/.test(value)

const count = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value >= 0

type Call = {
  cloud: string
  session: string
  path: string
  method: "GET" | "POST" | "DELETE"
  send: Fetch
  body?: unknown
  wait: number
}

async function cloudCall(input: Call): Promise<Response> {
  const response = await input.send(`${cloudBase(input.cloud)}${input.path}`, {
    method: input.method,
    headers: {
      authorization: `Bearer ${input.session}`,
      ...(input.body === undefined ? {} : { "content-type": "application/json" }),
    },
    body: input.body === undefined ? undefined : JSON.stringify(input.body),
    redirect: "error",
    signal: AbortSignal.timeout(input.wait),
  })

  if (response.ok) return response
  const answer: unknown = await response.json().catch(() => undefined)
  const code = answer && typeof answer === "object" && "error" in answer ? String(answer.error) : undefined
  throw new CloudRefusal(response.status, code)
}

/** The service names what it refused ("too_many_clones"); that name is what the app turns into a sentence. */
async function named<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run()
  } catch (error) {
    if (error instanceof CloudRefusal && error.code) throw new Error(error.code)
    throw error
  }
}

function clone(row: Record<string, unknown>): VoiceClone | undefined {
  if (!shown(row.id) || !shown(row.name)) return undefined
  if (row.consentBasis !== "own" && row.consentBasis !== "permission") return undefined

  return {
    id: row.id,
    name: row.name,
    ownerName: shown(row.ownerName) ? row.ownerName : "",
    consentBasis: row.consentBasis,
    ...(shown(row.createdAt) ? { createdAt: row.createdAt } : {}),
  }
}

/** Every voice the account has, the cap it is under, and the words to read out (GET /v1/voice/clones). */
export async function voiceClones(cloud: string, session: string, send: Fetch = fetch): Promise<VoiceClones> {
  return named(async () => {
    const answer = record(
      await (await cloudCall({ cloud, session, path: CLONES, method: "GET", send, wait: QUICK })).json(),
    )
    const rows = answer.clones

    if (!Array.isArray(rows)) throw new Error("Invalid voice list response")
    if (!count(answer.max) || answer.max === 0) throw new Error("Invalid voice list response")
    if (typeof answer.canMake !== "boolean" || typeof answer.canHear !== "boolean")
      throw new Error("Invalid voice list response")

    const consent = record(answer.consent)

    return {
      clones: rows.map(record).flatMap((row) => clone(row) ?? []),
      max: answer.max,
      canMake: answer.canMake,
      canHear: answer.canHear,
      consent: {
        ...(shown(consent.own) ? { own: consent.own } : {}),
        ...(shown(consent.permission) ? { permission: consent.permission } : {}),
      },
      ...(shown(answer.consentLine) ? { consentLine: answer.consentLine } : {}),
    }
  })
}

/** Make one from a recording; the service answers with the voice it made (POST /v1/voice/clones). */
export async function makeVoiceClone(
  cloud: string,
  session: string,
  body: NewVoice,
  send: Fetch = fetch,
): Promise<{ id: string; name: string }> {
  return named(async () => {
    const answer = record(
      await (await cloudCall({ cloud, session, path: CLONES, method: "POST", send, body, wait: BUILD })).json(),
    )

    if (!shown(answer.id) || !shown(answer.name)) throw new Error("Invalid voice response")

    return { id: answer.id, name: answer.name }
  })
}

/** A free sample of one saved voice, as the WAV the service sends (POST /v1/voice/clones/:id/sample). */
export async function voiceCloneSample(
  cloud: string,
  session: string,
  id: string,
  send: Fetch = fetch,
): Promise<Uint8Array> {
  return named(async () => {
    const path = `${CLONES}/${encodeURIComponent(id)}/sample`
    const response = await cloudCall({ cloud, session, path, method: "POST", send, wait: BUILD })
    const bytes = new Uint8Array(await response.arrayBuffer())

    // A WAV header is 44 bytes; anything less is not a recording.
    if (bytes.length <= 44) throw new Error("Invalid sample response")

    return bytes
  })
}

/** Delete one; false when the service no longer has it (DELETE /v1/voice/clones/:id). */
export async function deleteVoiceClone(
  cloud: string,
  session: string,
  id: string,
  send: Fetch = fetch,
): Promise<{ deleted: boolean }> {
  return named(async () => {
    const path = `${CLONES}/${encodeURIComponent(id)}`
    const response = await cloudCall({ cloud, session, path, method: "DELETE", send, wait: QUICK }).catch(
      (error: unknown) => {
        if (error instanceof CloudRefusal && error.status === 404) return undefined
        throw error
      },
    )

    return { deleted: response !== undefined }
  })
}
