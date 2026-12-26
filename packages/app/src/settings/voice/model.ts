import { Schema } from "effect"
import { pickCallBrain, type BrainChoice, type BrainModel } from "@/voice/brain"

/** The free voice an AI plan brings every day (rhobear-builds voice-allowance). */
export const PLAN_MINUTES = 60

export const minutesLeft = (seconds: number) => Math.max(0, Math.floor(seconds / 60))

const RHOBEAR_VOICES = "https://api.rhobear.ai/v1/audio/voices"

const Voices = Schema.Struct({
  model: Schema.String,
  usd_per_million_characters: Schema.optional(Schema.Number),
  data: Schema.Array(Schema.Struct({ id: Schema.String, name: Schema.optional(Schema.String) })),
})

export type HostedVoices = { model: string; price?: number; voices: { id: string; name: string }[] }

/** RHOBEAR's own voices and their price, readable with no account. `model` picks the list; none is the plain one. */
export async function readHostedVoices(send: typeof fetch, model?: string): Promise<HostedVoices> {
  const url = new URL(RHOBEAR_VOICES)

  if (model) url.searchParams.set("model", model)
  const response = await send(url.href, { credentials: "omit", signal: AbortSignal.timeout(15_000) })

  if (!response.ok) throw new Error(`The list of voices answered HTTP ${response.status}`)
  const list = Schema.decodeUnknownSync(Voices)(await response.json())

  return {
    model: list.model,
    price: list.usd_per_million_characters,
    voices: list.data.map((row) => ({ id: row.id, name: row.name ?? `${row.id[0]!.toUpperCase()}${row.id.slice(1)}` })),
  }
}

// About 20 short answers in ten minutes. Each one sends the talk again: 3,000 tokens to start with and 1,000 on
// average after it, and all answers together are 1,000 tokens.
const HEARD = 80_000

const SAID = 1_000

/** What the thinking part of ten minutes of talk costs, in cents; none when the model has no price. */
export const tenMinutes = (cost: { readonly input?: number; readonly output?: number } | undefined) =>
  cost?.input === undefined || cost.output === undefined ? undefined : (HEARD * cost.input + SAID * cost.output) / 1e4

const SHOWN = 5

const same = (left: BrainModel, right: BrainModel) => left.id === right.id && left.provider.id === right.provider.id

/** The models offered for a talk: the one that answers now, ours, those the person uses and the free ones; the rest is a tap away. */
export function talkers<Model extends BrainModel>(
  models: readonly Model[],
  options: { chosen?: BrainChoice; used: readonly BrainChoice[]; local: (providerID: string) => boolean },
) {
  const able = models.filter((model) => model.capabilities?.input?.text !== false)
  const now = pickCallBrain(able, options)?.model
  const own = pickCallBrain(able, { local: options.local })?.model

  const used = options.used.flatMap((key) =>
    able.filter((model) => model.id === key.modelID && model.provider.id === key.providerID),
  )

  const near = [now, own, ...used, ...able.filter((model) => options.local(model.provider.id))]
    .filter((model): model is Model => !!model)
    .filter((model, index, all) => all.findIndex((other) => same(other, model)) === index)
    .slice(0, SHOWN)

  return { now, first: near, rest: able.filter((model) => !near.some((other) => same(other, model))) }
}

/** How loud a recording is, 30 times a second, from 0 to 100. */
export function loudness(samples: Float32Array, sampleRate: number) {
  const size = Math.max(1, Math.round(sampleRate / 30))

  const steps = Array.from({ length: Math.floor(samples.length / size) }, (_, index) => {
    let sum = 0

    for (let at = index * size; at < (index + 1) * size; at++) sum += samples[at]! ** 2

    return Math.sqrt(sum / size)
  })

  const most = Math.max(...steps, 0.0001)

  return steps.map((value) => Math.round((value / most) * 100))
}

/** Follows a voice's loudness through the person's settings and says where their turn would end. */
export function createTurns(settings: { threshold: () => number; pauseMs: () => number }) {
  const STEP = 1000 / 30
  let quiet = 0
  let over = true

  return (loud: number) => {
    const speech = loud > (settings.threshold() * 100 - 25) * 1.1
    let ended = false

    if (speech) {
      quiet = 0
      over = false
    } else quiet += STEP

    if (!over && quiet >= settings.pauseMs()) {
      over = true
      ended = true
    }

    return { speech, ended, state: over ? ("over" as const) : quiet ? ("pause" as const) : ("speech" as const) }
  }
}
