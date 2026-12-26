/**
 * Voice in the desktop app: which voice reads (on this computer by default, the RHOBEAR voice, the person's own
 * provider, or off), their keys, and the audio. Keys are kept encrypted by the OS key store and never leave the
 * main process: the window is told only whether one is saved.
 */
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { Schema } from "effect"
import {
  VoiceKit,
  hostedRoute,
  listenBaseUrl,
  loadPocketConfig,
  modelPresent,
  providerRoutes,
  readVoiceChoice,
  speakHosted,
  speakProvider,
  writeVoiceChoice,
  type EngineProcess,
  type Frame,
  type HostedChoice,
  type ProviderChoice,
  type VoiceChoice,
} from "@openrho/voice-kit"
import type { Agent } from "@openrho/schema/agent"
import type { VoiceState } from "../../shared/voice"
import type { VoiceAccount } from "./account"
import { spokenPieces, spokenText } from "@openrho/app/spoken-text"

export { spokenPieces, spokenText }

export interface VoiceSecrets {
  available(): boolean
  encrypt(value: string): Buffer
  decrypt(value: Buffer): string
}

export interface VoiceServiceOptions {
  home: string
  /** Where this build carries the voice's files; a build without them fetches them on first use. */
  packed?: string
  engine: () => EngineProcess
  unavailable?: () => string | null
  secrets: VoiceSecrets
  env?: Record<string, string | undefined>
  fetch?: typeof fetch
  /** This computer's RHOBEAR sign-in: the RHOBEAR voice uses it when no key was pasted. */
  account?: VoiceAccount
}

const NAME = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,119}$/

// A provider address: https (plain http only on this computer), with no user name or password in it.
function providerAddress(value: string) {
  const url = URL.canParse(value) ? new URL(value) : undefined
  const local = url && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)

  if (!url || (url.protocol !== "https:" && !(url.protocol === "http:" && local)))
    throw new Error("The provider address must use https.")

  if (url.username || url.password) throw new Error("The provider address must not carry a user name or password.")

  return value
}

function checkedProvider(choice: ProviderChoice): ProviderChoice {
  if (!providerRoutes({}).some((route) => route.id === choice.id)) throw new Error("Pick a speech provider.")

  for (const value of [choice.voice, choice.model])
    if (value && !NAME.test(value)) throw new Error("A voice or model name can't contain spaces or symbols.")

  if (choice.baseUrl) providerAddress(choice.baseUrl)

  return choice
}

function checkedHosted(choice: HostedChoice): HostedChoice {
  if (!NAME.test(choice.model) || !NAME.test(choice.voice)) throw new Error("There is no RHOBEAR voice by that name.")

  return { model: choice.model, voice: choice.voice }
}

const sameCloud = (cloud: string | undefined, baseUrl: string | null) =>
  !!cloud && !!baseUrl && new URL(cloud).origin === new URL(baseUrl).origin

const jsonOnly = <T>(value: T) => {
  // SAFETY: JSON round-tripping preserves this value's data and removes properties whose values are undefined.
  return JSON.parse(JSON.stringify(value)) as T
}

export class VoiceService {
  readonly config = loadPocketConfig()
  private readonly kit: VoiceKit
  private abort: AbortController | null = null

  constructor(private readonly options: VoiceServiceOptions) {
    const fetched = join(options.home, this.config.model.id)
    const packed = options.packed && modelPresent(this.config, options.packed) ? options.packed : undefined

    // An older version fetched its own copy, 200 MB that nothing reads any more.
    if (packed) rmSync(fetched, { recursive: true, force: true })
    this.kit = new VoiceKit({
      config: this.config,
      dir: packed ?? fetched,
      engine: options.engine,
      unavailable: options.unavailable,
      enabled: this.choice().output !== "off",
      fetch: options.fetch,
    })
  }

  private get env() {
    return this.options.env ?? process.env
  }

  private choice(): VoiceChoice {
    return readVoiceChoice(this.options.home, this.config)
  }

  private keys(): Record<string, string> {
    try {
      return JSON.parse(readFileSync(join(this.options.home, "keys.json"), "utf8"))
    } catch {
      return {}
    }
  }

  // A key typed into the app wins over one in the environment.
  private key(name: string) {
    const saved = this.keys()[name]

    if (!saved) return this.env[name]

    return this.options.secrets.decrypt(Buffer.from(saved, "base64"))
  }

  private hasKey(name: string) {
    return Boolean(this.keys()[name] ?? this.env[name])
  }

  // A sign-in counts only on the cloud the voice talks to.
  private signedIn() {
    return sameCloud(this.options.account?.cloud(), hostedRoute(this.env).baseUrl)
  }

  // A pasted (or environment) key first; otherwise the sign-in's key, which only goes to the cloud that issued it.
  private async hostedKey(route: { keyEnv: string; baseUrl: string | null }) {
    const pasted = this.key(route.keyEnv)

    if (pasted) return pasted
    const found = await this.options.account?.key()

    if (found && sameCloud(found.cloud, route.baseUrl)) return found.key
    throw new Error("Sign in to RHOBEAR, or add your RHOBEAR API key in Settings, Voice.")
  }

  /** Where RHOBEAR transcription answers and the key it takes: the same key as the RHOBEAR voice. */
  async listenRoute() {
    const pasted = this.key(hostedRoute(this.env).keyEnv)

    if (pasted) return { key: pasted, baseUrl: listenBaseUrl(this.env) }
    const found = await this.options.account?.key()

    if (found) return { key: found.key, baseUrl: found.baseUrl }
    throw new Error("Sign in to RHOBEAR to dictate through it, or dictate on this computer.")
  }

  listenReady() {
    return this.hasKey(hostedRoute(this.env).keyEnv) || !!this.options.account?.cloud()
  }

  /** For the log: which voice reads and how it is. No text, no key. */
  describe() {
    const choice = this.choice()

    return { output: choice.output, voice: choice.voice, state: this.kit.status().state }
  }

  state(): VoiceState {
    const choice = this.choice()

    // The IPC contract carries JSON only, so an absent field has to be absent, not `undefined`.
    return jsonOnly<VoiceState>({
      status: this.kit.status(),
      output: choice.output,
      voice: choice.voice,
      hosted: choice.hosted,
      provider: choice.provider,
      credit: this.config.credit,
      voices: this.config.voices.map((voice) => ({ id: voice.id, label: voice.label, credit: voice.credit })),
      hostedReady: this.hasKey(hostedRoute(this.env).keyEnv) || this.signedIn(),
      hostedKeySaved: this.hasKey(hostedRoute(this.env).keyEnv),
      signedIn: this.signedIn(),
      providers: providerRoutes(this.env).map((route) => ({
        id: route.id,
        label: route.label,
        ready: this.hasKey(route.keyEnv),
        defaultVoice: route.voiceLabel ?? route.voice ?? "",
        needsAddress: !route.baseUrl,
      })),
    })
  }

  async choose(change: Pick<VoiceChoice, "output" | "hosted" | "provider"> & { voice?: string }) {
    const before = this.choice()
    const voice = change.voice ?? before.voice

    if (!this.config.voices.some((row) => row.id === voice))
      throw new Error("There is no on-device voice by that name.")
    const provider = change.provider ? checkedProvider(change.provider) : before.provider
    // An on-device name chosen for the RHOBEAR voice is its plain voice again.
    const hosted = change.hosted ? checkedHosted(change.hosted) : change.voice ? undefined : before.hosted
    this.stop()
    writeVoiceChoice(this.options.home, {
      output: change.output,
      voice,
      ...(hosted ? { hosted } : {}),
      ...(provider ? { provider } : {}),
    })
    await this.kit.setEnabled(change.output !== "off")

    return this.state()
  }

  /** Save the key for "rhobear" or a provider id. An empty value forgets it. */
  saveKey(id: string, value: string) {
    const route = id === "rhobear" ? hostedRoute(this.env) : providerRoutes(this.env).find((row) => row.id === id)

    if (!route) throw new Error("Pick a speech provider.")
    const key = value.trim()

    if (/[\r\n]/.test(key)) throw new Error("A key is one line.")

    if (key && !this.options.secrets.available())
      throw new Error("This computer has no key store to keep the key safe in.")
    const keys = this.keys()

    if (key) keys[route.keyEnv] = this.options.secrets.encrypt(key).toString("base64")
    else delete keys[route.keyEnv]
    mkdirSync(this.options.home, { recursive: true })
    const file = join(this.options.home, "keys.json")
    writeFileSync(`${file}.tmp`, JSON.stringify(keys), { mode: 0o600 })
    renameSync(`${file}.tmp`, file)

    return this.state()
  }

  /** Read `text` aloud with the chosen voice, as frames. Starting another reading, or stop(), ends this one. */
  async *speak(text: string, selection?: Agent.Voice): AsyncGenerator<Frame> {
    this.stop()
    const abort = new AbortController()
    this.abort = abort
    const spoken = spokenText(text)

    if (!spoken) return
    const choice = this.choice()
    const named = Schema.is(Schema.String)(selection) ? selection : selection?.name
    const output = Schema.is(Schema.Struct({ engine: Schema.Literal("pocket") }))(selection) ? "local" : choice.output

    if (output === "off") throw new Error("Voice is off. Turn it on in Settings, Voice.")

    if (output === "local") {
      const voice = named && this.config.voices.some((row) => row.id === named) ? named : choice.voice

      for await (const frame of this.kit.speak(spoken, { voice })) {
        if (abort.signal.aborted) return
        yield frame
      }

      return
    }

    // A plain name in an agent's own file belongs to whichever voice service the person chose.
    const asked = named ? { ...choice, voice: named, hosted: undefined } : choice
    const pieces = spokenPieces(spoken)

    const ask = (piece: string | undefined) => {
      const frame = piece === undefined ? undefined : this.remote(asked, piece, abort.signal)
      // Heard where it is awaited; a piece asked for ahead must not fail on its own.
      frame?.catch(() => {})

      return frame
    }

    let coming = ask(pieces[0])

    for (let index = 0; coming; index++) {
      const frame = await coming.catch((error) => {
        if (abort.signal.aborted) return
        throw error
      })

      if (!frame || abort.signal.aborted) return
      coming = ask(pieces[index + 1])
      yield frame
    }
  }

  private remote(choice: VoiceChoice, text: string, signal: AbortSignal) {
    const options = { signal, fetch: this.options.fetch }

    if (choice.output === "rhobear") {
      const route = hostedRoute(this.env)

      return this.hostedKey(route).then((key) =>
        speakHosted(
          { baseUrl: route.baseUrl!, model: choice.hosted?.model ?? route.model!, key },
          text,
          choice.hosted?.voice ?? choice.voice,
          options,
        ),
      )
    }

    const route = providerRoutes(this.env).find((row) => row.id === choice.provider?.id)

    if (!route) return Promise.reject(new Error("Pick a speech provider in Settings, Voice."))
    const key = this.key(route.keyEnv)
    const baseUrl = choice.provider?.baseUrl ?? route.baseUrl
    const model = choice.provider?.model ?? route.model
    const voice = choice.provider?.voice ?? route.voice

    if (!key) return Promise.reject(new Error(`Add your ${route.label} key in Settings, Voice.`))

    if (!baseUrl || !model || !voice)
      return Promise.reject(new Error(`Set the address, model and voice for ${route.label} in Settings, Voice.`))

    return speakProvider({ kind: route.kind, label: route.label, baseUrl, key, model, voice }, text, options)
  }

  stop() {
    this.abort?.abort()
    this.abort = null
    this.kit.stop()
  }

  close() {
    this.stop()

    return this.kit.close()
  }
}
