/** @jsxImportSource @opentui/solid */
import { spokenPieces, spokenText } from "@openrho/app/spoken-text"
import { Plugin } from "@openrho/plugin/tui"
import { canPlayStream, playStream } from "../../audio"
import { errorMessage } from "../../util/error"
import { lastAnswer, playRequest, sound, speedOf, type Chunk } from "./play-sound"

type Voice = { maker: string; model: string; voice?: string }

type Saved = { voice?: Voice; speed?: number; creditTold?: boolean }

/** RHOBEAR's own voice, the usual one for a signed-in person: the desktop's model and voice. */
const OURS = { maker: "rhobear", model: "rhobear-tts-standard", voice: "alba" }
const OUR_MODELS = [
  { id: OURS.model, name: "Standard" },
  { id: "rhobear-tts-premium", name: "Premium, counts double" },
]
const PAID = "From your plan, then your credit"

type Price = { readonly usd?: number; readonly credits?: number; readonly per: string }

const HELP = "/play reads the last answer or stops it. /play stop, /play voice, /play 1.5 (0.5 to 3)."

const SILENT = "This terminal has no way to play sound."

/** A key that is there but cannot speak now, in the desktop's words. */
const stuck: Record<string, (name: string) => string> = {
  key_refused: (name) => `${name} does not accept the key on this computer. Check the key there.`,
  no_credit: (name) => `${name} says your credit there is used up. Top it up at ${name}.`,
  busy: (name) => `${name} is busy. Try again in a moment.`,
  maker_down: (name) => `${name} does not answer right now. Try again in a moment.`,
}

const price = (value: Price | undefined) =>
  value?.usd !== undefined
    ? `$${value.usd} per ${value.per}`
    : value?.credits !== undefined
      ? `${value.credits} credits per ${value.per}`
      : undefined

const capital = (name: string) => `${name.slice(0, 1).toUpperCase()}${name.slice(1)}`

/**
 * `/play`: the last answer read aloud. A signed-in person hears RHOBEAR; anybody else, and anybody who chose so, the
 * voice maker they have a key for.
 */
export function setupPlay(context: Plugin.Context, player: typeof playStream, audible: () => boolean) {
  const [saved, save] = context.storage.store<Saved>("play", { initial: {} })
  let playing: AbortController | undefined

  const say = (message: string) => context.ui.toast.show({ message })
  const fail = (cause: unknown) => context.ui.toast.show({ message: errorMessage(cause), variant: "error" })
  const stop = () => {
    playing?.abort()
    playing = undefined
  }

  // A server that shows nothing of the account (one without a password) reads as signed out. An account that does not
  // answer is neither: nobody is sent to another maker for that.
  const signedIn = () =>
    context.client.experimental.rhobear.account().then(Boolean, (cause) => {
      if (cause?._tag === "ForbiddenError") return false
      throw new Error("RHOBEAR does not answer just now. Try again in a moment.")
    })

  const keep = async (voice: Voice) => {
    await save((draft) => {
      draft.voice = voice
    })
    return voice
  }

  /** One of our own voices, or nothing when the person thought better of it. */
  async function chooseOurs() {
    const lists = await Promise.all(
      OUR_MODELS.map(async (model) => {
        const list = await context.client.experimental.voice.maker.voices({ makerID: OURS.maker, model: model.id })
        return list.voices.map((voice) => ({
          title: capital(voice.name),
          value: { maker: OURS.maker, model: model.id, voice: voice.id } as Voice,
          description: model.name,
          footer: PAID,
        }))
      }),
    )
    // A list that is silent just now leaves the usual voice, which needs none.
    const options = lists.flat()
    if (!options.length) return keep(OURS)
    const picked = await context.ui.dialog.select({ title: "Voice", options })
    return picked && keep(picked)
  }

  /** Who speaks, asked and kept. Each step shows what it costs where the maker says. */
  async function choose(signed?: boolean) {
    const ours = signed ?? (await signedIn())
    const makers = (await context.client.experimental.voice.makers()).makers.filter((maker) => maker.speaks)
    const ready = makers.filter((maker) => maker.ready && !maker.problem)

    if (!ours && !ready.length) {
      const problems = makers.flatMap((maker) => (maker.problem ? [stuck[maker.problem]?.(maker.name)] : []))
      await context.ui.dialog.alert({
        title: "No voice yet",
        message: problems.filter(Boolean).length
          ? problems.filter(Boolean).join(" ")
          : `Sign in to RHOBEAR with /connect, or add your own voice key there: ${makers.map((maker) => maker.name).join(", ")}.`,
      })
      return
    }

    const makerID = await context.ui.dialog.select({
      title: "Voice from",
      options: [
        ...(ours ? [{ title: "RHOBEAR", value: OURS.maker, footer: PAID }] : []),
        ...ready.map((maker) => ({ title: maker.name, value: maker.id })),
      ],
    })
    if (!makerID) return
    if (makerID === OURS.maker) return chooseOurs()
    const model = await context.ui.dialog.select({
      title: "Voice model (paid to the maker with your key)",
      options: (await context.client.experimental.voice.maker.models({ makerID })).speech.map((item) => ({
        title: item.name,
        value: item.id,
        footer: price(item.price),
      })),
    })
    if (!model) return
    const voices = (await context.client.experimental.voice.maker.voices({ makerID, model })).voices
    const voice = voices.length
      ? await context.ui.dialog.select({
          title: "Voice",
          options: voices.map((item) => ({ title: item.name, value: item.id, description: item.about })),
        })
      : undefined
    if (voices.length && !voice) return
    return keep({ maker: makerID, model, voice })
  }

  /** The saved voice; without one, ours for a signed-in person. Ours never speaks for somebody who signed out. */
  async function mouth() {
    if (saved.voice && saved.voice.maker !== OURS.maker) return saved.voice
    if (await signedIn()) return saved.voice ?? OURS
    return choose(false)
  }

  async function read() {
    const route = context.ui.router.current()
    if (route.type !== "session") return say("Open a chat first.")
    const answer = lastAnswer(context.data.session.message.list(route.sessionID))
    const pieces = spokenPieces(spokenText(answer ?? ""))
    if (!pieces.length) return say("There is no answer to read yet.")
    if (!audible()) return say(SILENT)
    stop()
    // From here on /play stop ends it, also while the voice is still being asked for.
    const quit = new AbortController()
    playing = quit
    await speak(quit, pieces).finally(() => {
      if (playing === quit) playing = undefined
    })
  }

  async function speak(quit: AbortController, pieces: string[]) {
    const voice = await mouth()
    if (!voice || quit.signal.aborted) return
    if (voice.maker === OURS.maker && !saved.creditTold) {
      await save((draft) => {
        draft.creditTold = true
      })
      say("RHOBEAR reads it from your plan, then your credit. /play voice changes who reads.")
    }

    await hear(quit, speedOf(saved.speed), {
      maker: voice.maker,
      model: voice.model,
      voice: voice.voice,
      pieces,
    }).catch((cause) => {
      if (!quit.signal.aborted) fail(cause)
    })
  }

  async function hear(
    quit: AbortController,
    speed: number,
    input: { maker: string; model: string; voice?: string; pieces: string[] },
  ) {
    const chunks = sound({
      pieces: input.pieces,
      speed,
      speak: (text) =>
        context.client.experimental.voice.speech(
          { maker: input.maker, model: input.model, voice: input.voice, text, format: "pcm" },
          { signal: quit.signal },
        ),
    })
    const first = await chunks.next()
    if (first.done || quit.signal.aborted) return
    if (first.value.format === "mp3" && speed !== 1) say("This voice sends MP3, so it plays at normal speed.")

    let broke: unknown
    async function* bytes(head: Chunk) {
      yield head.bytes
      for await (const chunk of chunks) yield chunk.bytes
    }
    const stream = await player(bytes(first.value), {
      format: first.value.format,
      ...(first.value.format === "pcm"
        ? { sampleFormat: "f32le" as const, sampleRate: first.value.sampleRate, channels: 1 as const }
        : {}),
      signal: quit.signal,
    })
    if (!stream) {
      quit.abort()
      return say(SILENT)
    }
    stream.on("error", (error) => {
      broke = error
    })
    quit.signal.addEventListener("abort", () => stream.dispose(), { once: true })
    await stream.closed
    if (broke) throw broke
  }

  async function run(input: string | undefined) {
    const request = playRequest(input ?? "")
    if (request.type === "help") return say(HELP)
    if (request.type === "stop") return stop()
    if (request.type === "voice") {
      stop()
      if (await choose()) say("Voice saved. /play reads with it.")
      return
    }
    if (request.type === "speed") {
      await save((draft) => {
        draft.speed = request.speed
      })
      return say(`Reading speed ${request.speed}x.`)
    }
    if (playing) return stop()
    await read()
  }

  context.ui.slot({
    append: "app",
    render() {
      context.keymap.layer(() => ({
        mode: "global",
        commands: [
          {
            id: "session.play",
            title: "Read the last answer aloud",
            description: HELP,
            group: "Session",
            palette: true,
            slash: { name: "play", arguments: true },
            run: (input) => run(input).catch(fail),
          },
          {
            id: "session.play.stop",
            title: "Stop reading aloud",
            group: "Session",
            palette: true,
            run: stop,
          },
        ],
      }))
      return null
    },
  })

  return stop
}

export default Plugin.define({
  id: "openrho.prompt.play",
  setup: (context) => setupPlay(context, playStream, canPlayStream),
})
