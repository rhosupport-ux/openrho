export * as VoiceLists from "./voice-lists.js"

/** Reads the makers' own lists of speech models, voices and prices. What a list does not say is left out, never guessed. */
import { isRecord } from "@openrho/util/record"

export interface Price {
  readonly usd?: number
  /** Only with "million tokens": the price of what comes back. */
  readonly usdOut?: number
  readonly credits?: number
  readonly per: "million characters" | "hour" | "million tokens" | "character"
}

export interface SpeechModel {
  readonly id: string
  readonly name: string
  readonly price?: Price
  readonly voices?: number
  readonly maxCharacters?: number
  readonly instructions?: boolean
  /** The sound formats the maker names for it. For the call itself, not for the list a person sees. */
  readonly formats?: readonly string[]
}

export interface TranscriptionModel {
  readonly id: string
  readonly name: string
  readonly price?: Price
}

export interface Voice {
  readonly id: string
  readonly name: string
  readonly about?: string
  readonly language?: string
  readonly sample?: string
}

export interface Models {
  readonly speech: readonly SpeechModel[]
  readonly transcription: readonly TranscriptionModel[]
}

const text = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim() : undefined)
const count = (value: unknown) =>
  typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : undefined
const amount = (value: unknown) => {
  const number = typeof value === "string" && value.trim() ? Number(value) : value
  return typeof number === "number" && Number.isFinite(number) && number >= 0 ? number : undefined
}
const rows = (value: unknown, key: string) => {
  const list = isRecord(value) ? value[key] : value
  return Array.isArray(list) ? list.filter(isRecord) : []
}
// 0.00008 a character times a million is 80, not 80.00000000000001.
const money = (value: number) => Number(value.toPrecision(6))
/** Lists write a price by the second or minute with its last digits cut, so an hour comes to 0.60012. */
const hourly = (value: number) => Number(value.toPrecision(3))
const given = <T extends object>(value: T) =>
  Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined)) as T

/** The most an hour of listening costs anywhere, by a wide margin. OpenRouter lists a few prices by the hour among those by the second. */
const DEAREST_HOUR = 20

/** OpenRouter: characters, seconds of sound made, or tokens, told apart by which of its two prices are filled. */
export function openrouterPrice(pricing: unknown, kind: "speech" | "transcription"): Price | undefined {
  if (!isRecord(pricing)) return undefined
  const prompt = amount(pricing.prompt)
  const completion = amount(pricing.completion) ?? 0
  if (prompt === undefined) return undefined
  if (prompt > 0 && completion > 0)
    return { usd: money(prompt * 1e6), usdOut: money(completion * 1e6), per: "million tokens" }
  if (kind === "speech")
    return completion > 0
      ? { usd: hourly(completion * 3600), per: "hour" }
      : { usd: money(prompt * 1e6), per: "million characters" }
  const hour = hourly(prompt * 3600)
  return hour > DEAREST_HOUR ? undefined : { usd: hour, per: "hour" }
}

const names = (value: unknown) => {
  const values = isRecord(value) && Array.isArray(value.values) ? value.values : []
  const words = values.filter((item): item is string => typeof item === "string")
  return words.length ? words : undefined
}

/** OpenRouter's two general lists, and its speech list that knows the longest text and spoken directions. */
export function openrouter(speech: unknown, transcription: unknown, details?: unknown): Models {
  const more = new Map(rows(details, "data").map((item) => [item.id, item]))
  return {
    speech: rows(speech, "data").flatMap((item) => {
      const id = text(item.id)
      // Batch models answer hours later.
      if (!id || id.endsWith(":batch")) return []
      const detail = more.get(id)
      const parameters = rows(detail, "output_modalities").find(
        (entry) => entry.type === "speech",
      )?.supported_parameters
      return given<SpeechModel>({
        id,
        name: text(item.name) ?? id,
        price: openrouterPrice(item.pricing, "speech"),
        voices: Array.isArray(item.supported_voices) ? count(item.supported_voices.length) : undefined,
        maxCharacters: count(rows(detail, "input_modalities").find((entry) => entry.type === "text")?.max_characters),
        instructions: isRecord(parameters) ? "instructions" in parameters : undefined,
        formats: names(isRecord(parameters) ? parameters.response_format : undefined),
      })
    }),
    transcription: rows(transcription, "data").flatMap((item) => {
      const id = text(item.id)
      if (!id || id.endsWith(":batch")) return []
      return given<TranscriptionModel>({
        id,
        name: text(item.name) ?? id,
        price: openrouterPrice(item.pricing, "transcription"),
      })
    }),
  }
}

export function openrouterVoices(speech: unknown, model: string): Voice[] {
  const found = rows(speech, "data").find((item) => item.id === model)
  return Array.isArray(found?.supported_voices)
    ? found.supported_voices.flatMap((item) => (text(item) ? [{ id: item, name: item }] : []))
    : []
}

/** ElevenLabs bills credits of the person's plan: so many for each character. */
export function elevenlabs(models: unknown, voices?: number): readonly SpeechModel[] {
  return rows(models, "models").flatMap((item) => {
    const id = text(item.model_id)
    if (!id || item.can_do_text_to_speech !== true) return []
    const rates = isRecord(item.model_rates) ? item.model_rates : {}
    const credits = amount(rates.character_cost_multiplier)
    return given<SpeechModel>({
      id,
      name: text(item.name) ?? id,
      price: credits === undefined ? undefined : { credits, per: "character" },
      voices: count(voices),
      maxCharacters: count(item.maximum_text_length_per_request),
      instructions: false,
    })
  })
}

export function elevenlabsVoices(page: unknown): Voice[] {
  return rows(page, "voices").flatMap((item) => {
    const id = text(item.voice_id)
    if (!id) return []
    const labels = isRecord(item.labels) ? item.labels : {}
    const about = [labels.gender, labels.age, labels.accent, labels.descriptive, labels.use_case]
      .flatMap((label) => text(label)?.replaceAll("_", " ") ?? [])
      .join(", ")
    return given<Voice>({
      id,
      name: text(item.name) ?? id,
      about: about || undefined,
      language: text(labels.language),
      sample: web(item.preview_url),
    })
  })
}

const web = (value: unknown) => (typeof value === "string" && value.startsWith("https://") ? value : undefined)

/** DeepInfra: only what is still served, and only models that need nothing but a text or a recording. */
export function deepinfra(list: unknown, now = Date.now()): Models {
  const served = rows(list, "models").filter((item) => {
    const ends = amount(item.deprecated)
    return (
      text(item.model_name) !== undefined &&
      !(ends && ends * 1000 <= now) &&
      !/voice-?(?:design|clone)|diari[sz]ation/i.test(String(item.model_name))
    )
  })
  const priced = (item: Record<string, unknown>): Price | undefined => {
    const pricing = isRecord(item.pricing) ? item.pricing : {}
    const characters = pricing.type === "input_character_length" ? amount(pricing.cents_per_input_chars) : undefined
    if (characters !== undefined) return { usd: money(characters * 1e4), per: "million characters" }
    // "time" is seconds of computing, not of sound: nobody can say beforehand what that comes to.
    const seconds = pricing.type === "input_length" ? amount(pricing.cents_per_input_sec) : undefined
    return seconds === undefined ? undefined : { usd: hourly(seconds * 36), per: "hour" }
  }
  const of = (type: string) =>
    served
      .filter((item) => item.type === type)
      .map((item) => given({ id: String(item.model_name), name: String(item.model_name), price: priced(item) }))
  return { speech: of("text-to-speech"), transcription: of("automatic-speech-recognition") }
}

/** DeepInfra writes a model's voices as the choices of its `voice` field. */
export function deepinfraVoices(model: unknown): Voice[] {
  const schema = isRecord(model) && isRecord(model.in_schema) ? model.in_schema : {}
  const fields = isRecord(schema.properties) ? schema.properties : {}
  const choices = (value: unknown, depth = 0): unknown[] => {
    if (!isRecord(value) || depth > 5) return []
    if (Array.isArray(value.enum)) return value.enum
    if (typeof value.$ref === "string") {
      const name = value.$ref.split("/").at(-1) ?? ""
      const shared = [schema.definitions, schema.$defs].find(isRecord)
      return choices(shared?.[name], depth + 1)
    }
    return [value.items, value.allOf, value.anyOf, value.oneOf].flat().flatMap((item) => choices(item, depth + 1))
  }
  return [...new Set([fields.voice, fields.preset_voice, fields.speaker].flatMap((field) => choices(field)))].flatMap(
    (item) => (typeof item === "string" && item ? [{ id: item, name: item }] : []),
  )
}

/** OpenAI's list has names only. "tts" in the name speaks; what listens and what it costs comes from `known`. */
export function openai(list: unknown, known: readonly TranscriptionModel[]): Models {
  const ids = new Set(rows(list, "data").flatMap((item) => text(item.id) ?? []))
  return {
    speech: [...ids]
      .filter((id) => /(?:^|-)tts(?:-|$)/.test(id))
      .map((id) => ({ id, name: id, instructions: !/^tts-1/.test(id) })),
    transcription: known.filter((model) => ids.has(model.id) && !/live|realtime/.test(model.id)),
  }
}

const SPEAKS = /(?:^|[^a-z])tts|tts(?:[^a-z]|$)|text-to-speech|kokoro|chatterbox|orpheus|(?:^|[^a-z])piper(?:[^a-z]|$)/i
const HEARS = /whisper|transcri|parakeet|scribe|(?:^|[^a-z])(?:asr|stt)(?:[^a-z]|$)|speech-to-text|speech-recognition/i

/** A person's own address: its list says what each model is, in a field or in the name. */
export function own(list: unknown): Models {
  const models = rows(list, "data").flatMap((item) => {
    const id = text(item.id)
    if (!id) return []
    const said = [item.type, item.task, item.output_modalities].flat().filter((word) => typeof word === "string")
    const words = [id, ...said].join(" ")
    return [{ id, name: text(item.name) ?? id, speaks: SPEAKS.test(words), hears: HEARS.test(words) }]
  })
  return {
    speech: models.filter((model) => model.speaks).map(({ id, name }) => ({ id, name })),
    transcription: models.filter((model) => model.hears).map(({ id, name }) => ({ id, name })),
  }
}

/** The voices of an address of one's own, in the two shapes speech servers use: names, or entries with an id. */
export function ownVoices(list: unknown): Voice[] {
  const entries = Array.isArray(list) ? list : isRecord(list) ? [list.voices, list.data].find(Array.isArray) : undefined
  return (entries ?? []).flatMap((item: unknown) => {
    if (typeof item === "string") return item ? [{ id: item, name: item }] : []
    if (!isRecord(item)) return []
    const id = text(item.id) ?? text(item.voice_id) ?? text(item.name)
    return id ? [{ id, name: text(item.name) ?? id }] : []
  })
}
