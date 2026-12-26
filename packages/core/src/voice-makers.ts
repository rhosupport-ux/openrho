export * as VoiceMakers from "./voice-makers.js"

/**
 * Speaks and hears through the person's own keys: ElevenLabs, OpenRouter, DeepInfra, OpenAI and addresses of their own.
 * The paired phone and this computer's voice page ask here; the key stays here.
 */
import { createHash } from "node:crypto"
import { ai, AI, Media, type AIError } from "@openrho/ai/effect"
import { elevenlabs } from "@openrho/ai/providers/elevenlabs"
import { openaiCompatible } from "@openrho/ai/providers/openai-compatible"
import { makeLocationNode } from "@openrho/util/effect/app-node"
import { Clock, Context, Effect, Exit, Layer, Option, Pull, Schema, Scope, Stream } from "effect"
import { HttpClientRequest } from "effect/http"
import { AIHttpClient, aiClient, aiHttpClient } from "./effect/app-node-platform.js"
import { Integration } from "./integration.js"
import { ModelsDev } from "./models-dev.js"
import { Provider } from "./provider.js"
import { systemVault } from "./rho/credential-vault.js"
import { readInferenceKey } from "./rho/inference.js"
import { readCloudCredential, rhoHome } from "./rho/session.js"
import { VoiceLists } from "./voice-lists.js"

export const Code = Schema.Literals([
  "no_key",
  "key_refused",
  "no_credit",
  "busy",
  "too_long",
  "unsupported",
  "maker_down",
])
export type Code = typeof Code.Type

/** What went wrong, as a finished sentence to show. It never holds a key or an address. */
export class MakerError extends Schema.TaggedError<MakerError>()("VoiceMakers.MakerError", {
  code: Code,
  message: Schema.String,
}) {}

export interface Maker {
  readonly id: string
  readonly name: string
  /** This computer has a key for it, and the maker did not refuse that key when its list was read. */
  readonly ready: boolean
  readonly speaks: boolean
  readonly hears: boolean
  readonly ownAddress?: boolean
  /** The maker's page where a person makes a key. */
  readonly keyUrl?: string
  /** Why it is not ready, or why its list could not be read just now. */
  readonly problem?: Code
}

export interface MakerModels extends VoiceLists.Models {
  readonly readAt: number
}

export interface SpeechInput {
  readonly maker: string
  readonly model: string
  readonly text: string
  readonly voice?: string
  readonly format?: "mp3" | "pcm"
  readonly speed?: number
  readonly instructions?: string
}

export type SpeechEvent =
  | { readonly type: "speech.start"; readonly format: string; readonly sampleRate?: number; readonly channels?: number }
  | { readonly type: "speech.audio.delta"; readonly audio: Uint8Array }
  | { readonly type: "speech.audio.done" }
  | { readonly type: "error"; readonly code: Code; readonly message: string }

export interface TranscriptionInput {
  readonly maker: string
  readonly model: string
  readonly audio: Uint8Array
  /** Read from the recording itself when missing. */
  readonly mediaType?: string
  readonly language?: string
}

export interface Transcript {
  readonly text: string
  readonly language?: string
  readonly seconds?: number
}

export interface Interface {
  readonly makers: () => Effect.Effect<readonly Maker[]>
  readonly models: (maker: string) => Effect.Effect<MakerModels, MakerError>
  readonly voices: (maker: string, model?: string) => Effect.Effect<readonly VoiceLists.Voice[], MakerError>
  /** Fails while nothing was heard yet; afterwards a break is the stream's last event, never a quiet end. */
  readonly speak: (input: SpeechInput) => Effect.Effect<Stream.Stream<SpeechEvent>, MakerError>
  readonly transcribe: (input: TranscriptionInput) => Effect.Effect<Transcript, MakerError>
}

export class Service extends Context.Service<Service, Interface>()("@openrho/VoiceMakers") {}

/** A list is read again after this long; a new or removed key counts at once, because a list belongs to its key. */
const LIST_FOR_MS = 10 * 60_000
const LIST_WAIT = "15 seconds"
const VOICE_PAGES = 20

const KNOWN = {
  elevenlabs: {
    name: "ElevenLabs",
    baseURL: "https://api.elevenlabs.io",
    keyUrl: "https://elevenlabs.io/app/developers/api-keys",
  },
  openrouter: {
    name: "OpenRouter",
    baseURL: "https://openrouter.ai/api/v1",
    keyUrl: "https://openrouter.ai/settings/keys",
  },
  deepinfra: {
    name: "DeepInfra",
    baseURL: "https://api.deepinfra.com/v1/openai",
    keyUrl: "https://deepinfra.com/dash/keys",
  },
  openai: { name: "OpenAI", baseURL: "https://api.openai.com/v1", keyUrl: "https://platform.openai.com/api-keys" },
} as const
type KnownID = keyof typeof KNOWN
const isKnown = (id: string): id is KnownID => Object.hasOwn(KNOWN, id)

/** RHOBEAR's own voices are offered by the apps themselves, on the person's plan. */
const NOT_HERE = new Set(["rhobear"])

/** The signed-in RHOBEAR account's inference key and the address it is for. Tests put their own. */
export const SignIn = Context.Reference<() => Promise<{ token: string; baseUrl: string } | undefined>>(
  "@openrho/VoiceMakers/SignIn",
  {
    defaultValue: () => async () => {
      const vault = systemVault({ home: rhoHome() })
      const session = await readCloudCredential(vault)

      return session ? ((await readInferenceKey(session, vault, rhoHome())) ?? undefined) : undefined
    },
  },
)

const decodeJson = Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.Unknown))

interface Source {
  readonly id: string
  readonly name: string
  readonly baseURL: string
  readonly own: boolean
  readonly headers: Readonly<Record<string, string>>
  readonly key?: string
}

export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const service = yield* AI.Service
    const http = yield* AIHttpClient
    const integrations = yield* Integration.Service
    const providers = yield* Provider.Service
    const modelsDev = yield* ModelsDev.Service
    const signIn = yield* SignIn
    const lists = new Map<string, { readonly at: number; readonly value: unknown }>()

    // The providers are filled in just after a start. Without this the first question of a phone hears "no key" for
    // keys that are there. Asked once: a computer that has no such list at all answers after the wait as well.
    let waited = false
    const started = Effect.gen(function* () {
      for (let turn = 0; !waited && turn < 50; turn++) {
        if (yield* integrations.get(Integration.ID.make("openrouter"))) break
        yield* Effect.sleep("100 millis")
      }
      waited = true
    })

    const keyOf = Effect.fnUntraced(function* (id: string) {
      yield* started
      const info = yield* integrations.get(Integration.ID.make(id))
      // A ChatGPT sign-in can't speak or listen, so only keys count.
      const connection = info?.connections.find((item) => item.type === "env" || item.method === "key")
      if (!connection) return undefined
      const value = yield* integrations.connection
        .resolve(connection)
        .pipe(Effect.catch(() => Effect.succeed(undefined)))
      return value?.type === "key" && value.key ? value.key : undefined
    })

    const source = Effect.fnUntraced(function* (info: Provider.Info | undefined, id: string) {
      const known = isKnown(id) ? KNOWN[id] : undefined
      const address = info?.settings?.baseURL
      const typed = info?.settings?.apiKey
      return {
        id,
        name: known?.name ?? info?.name ?? id,
        baseURL: (typeof address === "string" && address ? address : (known?.baseURL ?? "")).replace(/\/+$/, ""),
        own: !known,
        headers: info?.headers ?? {},
        key: (yield* keyOf(info?.integrationID ?? id)) ?? (typeof typed === "string" && typed ? typed : undefined),
      } satisfies Source
    })

    /** Addresses a person added themselves: they speak like OpenAI and are in no public list of providers. */
    const ownOnes = Effect.fnUntraced(function* () {
      yield* started
      const listed = new Set((yield* modelsDev.get()).map((item) => String(item.info.id)))
      return (yield* providers.available()).filter(
        (info) =>
          !listed.has(info.id) &&
          !isKnown(info.id) &&
          !NOT_HERE.has(info.id) &&
          info.package === "@openrho/ai/providers/openai-compatible" &&
          typeof info.settings?.baseURL === "string",
      )
    })

    const find = Effect.fnUntraced(function* (id: string) {
      // A signed-in person is heard by RHOBEAR: the sign-in's key, only to the address that key is for. It is not among
      // `makers`, because the apps offer RHOBEAR themselves.
      if (id === "rhobear") {
        const key = yield* Effect.tryPromise(signIn).pipe(Effect.orElseSucceed(() => undefined))
        if (!key) return yield* new MakerError({ code: "no_key", message: "Sign in to RHOBEAR again on this computer to use its voice." })
        return {
          id,
          name: "RHOBEAR",
          baseURL: key.baseUrl.replace(/\/+$/, ""),
          own: true,
          headers: {},
          key: key.token,
        } satisfies Source
      }
      const info = isKnown(id)
        ? yield* providers.get(Provider.ID.make(id))
        : (yield* ownOnes()).find((item) => item.id === id)
      if (!info && !isKnown(id))
        return yield* new MakerError({ code: "unsupported", message: "This computer does not know this voice maker." })
      const found = yield* source(info, id)
      if (!found.key && !found.own)
        return yield* new MakerError({
          code: "no_key",
          message: `There is no key for ${found.name} on this computer yet. Add it there.`,
        })
      return found
    })

    /** Reads one address of a maker, and keeps the answer for ten minutes for this key only. */
    const read = Effect.fnUntraced(function* (from: Source, url: string) {
      const at = yield* Clock.currentTimeMillis
      const name = createHash("sha256")
        .update(`${from.id}\n${from.key ?? ""}\n${url}`)
        .digest("hex")
      const kept = lists.get(name)
      if (kept && at - kept.at < LIST_FOR_MS) return kept
      const request = HttpClientRequest.get(url).pipe(
        HttpClientRequest.acceptJson,
        HttpClientRequest.setHeaders({ ...from.headers, ...authorization(from) }),
      )
      const response = yield* http.execute(request).pipe(
        Effect.flatMap((answer) => Effect.map(answer.text, (body) => ({ status: answer.status, body }))),
        Effect.timeout(LIST_WAIT),
        Effect.mapError(() => down(from.name)),
      )
      if (response.status !== 200) return yield* refused(from.name, response.status, response.body)
      const value = yield* decodeJson(response.body).pipe(Effect.mapError(() => down(from.name)))
      for (const [key, item] of lists) if (at - item.at >= LIST_FOR_MS) lists.delete(key)
      const fresh = { at, value }
      lists.set(name, fresh)
      return fresh
    })
    /** For what is only an extra: without it the list still stands. */
    const maybe = (from: Source, url: string) =>
      read(from, url).pipe(
        Effect.map((item) => item.value),
        Effect.catch(() => Effect.succeed(undefined)),
      )

    const known = Effect.fnUntraced(function* (id: string) {
      return (yield* modelsDev.get()).find((item) => item.info.id === id)?.transcriptions ?? []
    })

    const elevenlabsVoices = Effect.fnUntraced(function* (from: Source) {
      const all: VoiceLists.Voice[] = []
      let next: string | undefined
      for (let page = 0; page < VOICE_PAGES; page++) {
        const url = `${from.baseURL}/v2/voices?page_size=100${next ? `&next_page_token=${encodeURIComponent(next)}` : ""}`
        const { value } = yield* read(from, url)
        all.push(...VoiceLists.elevenlabsVoices(value))
        const token = (value as { has_more?: unknown; next_page_token?: unknown } | null) ?? {}
        next = token.has_more === true && typeof token.next_page_token === "string" ? token.next_page_token : undefined
        if (!next) break
      }
      return all
    })

    const listed = Effect.fnUntraced(function* (from: Source) {
      switch (from.own ? "own" : from.id) {
        case "elevenlabs": {
          const [models, voices, hears] = yield* Effect.all(
            [
              read(from, `${from.baseURL}/v1/models`),
              elevenlabsVoices(from).pipe(Effect.catch(() => Effect.succeed([]))),
              known("elevenlabs"),
            ],
            { concurrency: "unbounded" },
          )
          return {
            readAt: models.at,
            speech: VoiceLists.elevenlabs(models.value, voices.length),
            transcription: hears.filter((model) => !model.id.includes("realtime")),
          }
        }
        case "openrouter": {
          const [speech, transcription, details] = yield* Effect.all(
            [
              read(from, `${from.baseURL}/models?output_modalities=speech`),
              read(from, `${from.baseURL}/models?output_modalities=transcription`),
              maybe(from, `${from.baseURL}/audio/speech/models`),
            ],
            { concurrency: "unbounded" },
          )
          return { readAt: speech.at, ...VoiceLists.openrouter(speech.value, transcription.value, details) }
        }
        case "deepinfra": {
          const list = yield* read(from, new URL("/models/list", from.baseURL).href)
          return { readAt: list.at, ...VoiceLists.deepinfra(list.value) }
        }
        case "openai": {
          const list = yield* read(from, `${from.baseURL}/models`)
          return { readAt: list.at, ...VoiceLists.openai(list.value, yield* known("openai")) }
        }
        default: {
          const list = yield* read(from, `${from.baseURL}/models`)
          return { readAt: list.at, ...VoiceLists.own(list.value) }
        }
      }
    })

    const makers = Effect.fn("VoiceMakers.makers")(function* () {
      const mine = yield* ownOnes()
      const infos = [
        ...(yield* Effect.forEach(Object.keys(KNOWN), (id) =>
          Effect.map(providers.get(Provider.ID.make(id)), (info) => ({ id, info })),
        )),
        ...mine.map((info) => ({ id: String(info.id), info })),
      ]
      const all = yield* Effect.forEach(
        infos,
        Effect.fnUntraced(function* ({ id, info }) {
          const from = yield* source(info, id)
          const base = { id, name: from.name, ...(isKnown(id) ? { keyUrl: KNOWN[id].keyUrl } : { ownAddress: true }) }
          if (!from.own && !from.key) return { ...base, ready: false, speaks: true, hears: true } satisfies Maker
          const list = yield* listed(from).pipe(Effect.exit)
          if (Exit.isSuccess(list))
            return {
              ...base,
              ready: true,
              speaks: list.value.speech.length > 0,
              hears: list.value.transcription.length > 0,
            } satisfies Maker
          const problem = Option.getOrUndefined(Exit.findErrorOption(list))?.code ?? "maker_down"
          // A maker that is only silent just now stays: the key is there, and the next question may be answered.
          return { ...base, ready: problem !== "key_refused", speaks: true, hears: true, problem } satisfies Maker
        }),
        { concurrency: "unbounded" },
      )
      return all.toSorted((a, b) => Number(b.ready) - Number(a.ready))
    })

    const models = Effect.fn("VoiceMakers.models")(function* (maker: string) {
      return yield* listed(yield* find(maker))
    })

    const voices = Effect.fn("VoiceMakers.voices")(function* (maker: string, model?: string) {
      const from = yield* find(maker)
      if (from.own) {
        const list = yield* maybe(
          from,
          `${from.baseURL}/audio/voices${model ? `?model=${encodeURIComponent(model)}` : ""}`,
        )
        return VoiceLists.ownVoices(list)
      }
      if (from.id === "elevenlabs") return yield* elevenlabsVoices(from)
      if (!model) return []
      if (from.id === "openrouter")
        return VoiceLists.openrouterVoices(
          (yield* read(from, `${from.baseURL}/models?output_modalities=speech`)).value,
          model,
        )
      if (from.id === "deepinfra") {
        const path = model.split("/").map(encodeURIComponent).join("/")
        return VoiceLists.deepinfraVoices((yield* read(from, new URL(`/models/${path}`, from.baseURL).href)).value)
      }
      return []
    })

    /** The engine's own binding for a maker. All but ElevenLabs speak OpenAI's language at their address. */
    const bound = (from: Source, model: string) => {
      if (from.id === "elevenlabs" && !from.own) {
        const maker = elevenlabs({ apiKey: from.key ?? "", baseURL: from.baseURL, headers: from.headers })
        return { speech: () => maker.speech(model), transcription: () => maker.transcription(model) }
      }
      const maker = openaiCompatible({
        // An address of one's own may need no key; the engine wants a word there.
        apiKey: from.key ?? "none",
        baseURL: from.baseURL,
        provider: from.id,
        headers: from.headers,
      })
      return { speech: () => maker.speech(model), transcription: () => maker.transcription(model) }
    }

    const speak = Effect.fn("VoiceMakers.speak")(function* (input: SpeechInput) {
      const from = yield* find(input.maker)
      // The list knows the longest text and the formats; a maker whose list is silent just now may still speak.
      const model = (yield* listed(from).pipe(Effect.option)).pipe(
        Option.flatMap((list) => Option.fromUndefinedOr(list.speech.find((item) => item.id === input.model))),
        Option.getOrUndefined,
      )
      const length = [...input.text].length
      if (model?.maxCharacters && length > model.maxCharacters)
        return yield* new MakerError({
          code: "too_long",
          message: `This text has ${length} characters. ${model.name} takes ${model.maxCharacters} at a time.`,
        })
      const wanted = input.format ?? "mp3"
      const format = model?.formats && !model.formats.includes(wanted) ? (model.formats[0] ?? wanted) : wanted
      let type: string | undefined
      const heard = ai.speech
        .stream({
          model: bound(from, input.model).speech(),
          text: input.text,
          voice: input.voice,
          format,
          speed: input.speed,
          instructions: input.instructions,
          // Plain sound: only a few models behind these addresses can answer in OpenAI's event form.
          ...(from.id === "elevenlabs" && !from.own ? {} : { native: { stream_format: "audio" } }),
        })
        .pipe(
          AI.withMiddleware((request, next) =>
            Effect.tap(next(request), (response) => Effect.sync(() => void (type = response.headers["content-type"]))),
          ),
          Stream.provideService(AI.Service, service),
          Stream.mapError((error) => said(from, error)),
          Stream.filter((event) => event.type === "audio-delta" && event.chunk.length > 0),
          Stream.map((event) => ({
            type: "speech.audio.delta" as const,
            audio: event.type === "audio-delta" ? event.chunk : new Uint8Array(),
          })),
        )
      // The first sound is waited for here, so that whatever goes wrong before it is an ordinary error.
      const scope = yield* Scope.make()
      const close = Scope.close(scope, Exit.void)
      const pull = yield* Stream.toPull(heard).pipe(Scope.provide(scope))
      const silent = new MakerError({
        code: "maker_down",
        message: `${from.name} answered without any sound. Try again.`,
      })
      const first = yield* pull.pipe(
        Pull.catchDone(() => Effect.fail(silent)),
        Effect.onExit((exit) => (Exit.isSuccess(exit) ? Effect.void : close)),
      )
      return Stream.make<ReadonlyArray<SpeechEvent>>({ type: "speech.start", ...shape(format, type) }, ...first).pipe(
        Stream.concat(Stream.fromPull(Effect.succeed(pull))),
        Stream.concat(Stream.make<ReadonlyArray<SpeechEvent>>({ type: "speech.audio.done" })),
        Stream.catch((error) =>
          Stream.make<ReadonlyArray<SpeechEvent>>({ type: "error", code: error.code, message: error.message }),
        ),
        Stream.ensuring(close),
      )
    })

    const transcribe = Effect.fn("VoiceMakers.transcribe")(function* (input: TranscriptionInput) {
      const from = yield* find(input.maker)
      const answer = yield* ai.transcription
        .generate({
          model: bound(from, input.model).transcription(),
          audio: Media.bytes(input.audio, input.mediaType),
          language: input.language,
        })
        .pipe(
          Effect.provideService(AI.Service, service),
          Effect.mapError((error) => said(from, error)),
        )
      return {
        text: answer.text.trim(),
        ...(answer.language ? { language: answer.language } : {}),
        ...(answer.durationSeconds === undefined ? {} : { seconds: answer.durationSeconds }),
      }
    })

    return Service.of({ makers, models, voices, speak, transcribe })
  }),
)

export const node = makeLocationNode({
  service: Service,
  layer,
  deps: [Integration.node, Provider.node, ModelsDev.node, aiClient, aiHttpClient],
})

const authorization = (from: Source): Record<string, string> => {
  if (!from.key) return {}
  return from.id === "elevenlabs" && !from.own ? { "xi-api-key": from.key } : { authorization: `Bearer ${from.key}` }
}

/** What the sound is. Only raw sound needs a rate, and the maker's own header says it: not every one sends 24,000. */
const shape = (format: string, type = "") => {
  if (format !== "pcm") return { format }
  const said = (name: string) => Number(new RegExp(`${name}=(\\d+)`, "i").exec(type)?.[1]) || undefined
  return { format, sampleRate: said("rate") ?? 24_000, channels: said("channels") ?? 1 }
}

const down = (name: string) =>
  new MakerError({ code: "maker_down", message: `${name} does not answer right now. Try again in a moment.` })

const sentence = (code: Code, name: string) => {
  if (code === "key_refused") return `${name} does not accept the key on this computer. Check the key there.`
  if (code === "no_credit") return `${name} says your credit there is used up. Top it up at ${name}.`
  if (code === "busy") return `${name} is busy. Try again in a moment.`
  if (code === "too_long") return `${name} says that recording is too long. Say less at a time.`
  return `${name} cannot do this with the model you chose.`
}

function refused(name: string, status: number | undefined, body = "") {
  // ElevenLabs says "401" for a used-up plan too; only its word for it tells the two apart.
  const code: Code | undefined = /quota_exceeded|insufficient_quota/.test(body)
    ? "no_credit"
    : status === 402
      ? "no_credit"
      : status === 401 || status === 403
        ? "key_refused"
        : status === 413 || /request_too_large|payload_too_large/i.test(body)
          ? "too_long"
          : status === 429
            ? "busy"
            : undefined
  return code ? new MakerError({ code, message: sentence(code, name) }) : down(name)
}

const short = (words: string) => (words.length > 200 ? `${words.slice(0, 200).replace(/\s\S*$/, "")} ...` : words)

/** The engine's error in the words of this service. */
function said(from: Source, error: AIError): MakerError {
  const known = refused(from.name, error.status, error.reason.body)
  if (known.code !== "maker_down") return known
  const tag = error.reason._tag
  if (tag === "Authentication")
    return new MakerError({ code: "key_refused", message: sentence("key_refused", from.name) })
  if (tag === "QuotaExceeded") return new MakerError({ code: "no_credit", message: sentence("no_credit", from.name) })
  if (tag === "RateLimit") return new MakerError({ code: "busy", message: sentence("busy", from.name) })
  if (tag === "InvalidRequest" || tag === "UnsupportedOperation" || tag === "ContentPolicy") {
    // The maker's own words help ("voice not found"), as long as they carry no address and no key.
    const words = short(
      error.message
        .replace(/^HTTP \d+: /, "")
        .replace(/\s+/g, " ")
        .trim(),
    )
    const clean = words && !/https?:|[\w.-]+\.\w+\/|sk[-_]/i.test(words) && !(from.key && words.includes(from.key))
    const message = clean
      ? `${sentence("unsupported", from.name)} It says: ${words}`
      : sentence("unsupported", from.name)
    return new MakerError({ code: "unsupported", message })
  }
  return known
}
