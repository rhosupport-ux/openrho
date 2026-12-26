import {
  Audio,
  type AudioErrorContext,
  type AudioPlayOptions,
  type AudioSound,
  type AudioStreamBodyOptions,
} from "@opentui/core"
import { accessSync, constants, existsSync, readdirSync } from "node:fs"
import { mkdtemp, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"

let audio: Audio | null | undefined
let microphone: Audio | null | undefined
const sounds = new Map<string, Promise<AudioSound | null>>()

/** How long the microphone may take to deliver its first frame before "Listening" is said anyway. */
const LISTEN_WAIT = 2_000
/** What the microphone records at: 16 kHz mono, as the desktop records, so a long dictation stays small. */
const RECORD_RATE = 16_000
/** 13 minutes at 16 kHz mono is 23.8 MiB, under the 26 MiB the transcription service accepts. */
const RECORD_LIMIT = 13 * 60_000

/** Whether this person may open the file. A sound card is opened to read and to write, whichever way the sound goes. */
function mayOpen(file: string) {
  try {
    accessSync(file, constants.R_OK | constants.W_OK)
    return true
  } catch {
    return false
  }
}

/**
 * Whether a Linux computer has anything that makes sound, or hears it: a card this person may open, or a sound server
 * they can reach. Asked before the sound engine starts, because its libraries write their complaints straight over the
 * screen. The card's name is not enough: over SSH it stands there for everybody, open only to the "audio" group.
 */
export function hasSound(
  env: Record<string, string | undefined> = process.env,
  exists: (file: string) => boolean = existsSync,
  devices: () => readonly string[] = () => readdirSync("/dev/snd"),
  may: (file: string) => boolean = mayOpen,
  way: "play" | "record" = "play",
) {
  if (env.PULSE_SERVER || env.PIPEWIRE_REMOTE) return true
  const run = env.XDG_RUNTIME_DIR
  if (run && ["pulse/native", "pipewire-0"].some((socket) => exists(path.join(run, socket)))) return true
  if (exists("/mnt/wslg/PulseServer")) return true
  try {
    // pcmC0D0p plays, pcmC0D0c captures.
    return devices().some(
      (name) => name.startsWith("pcm") && name.endsWith(way === "play" ? "p" : "c") && may(`/dev/snd/${name}`),
    )
  } catch {
    return false
  }
}

function getAudio() {
  if (audio !== undefined) return audio
  if (process.platform === "linux" && !hasSound()) {
    audio = null
    return null
  }
  try {
    const next = Audio.create({ autoStart: false })
    next.on("error", (error: Error, context: AudioErrorContext) => {
      console.debug("tui audio error", { error, context })
    })
    audio = next
    return next
  } catch (error) {
    console.debug("failed to create tui audio", { error })
    audio = null
    return null
  }
}

export function loadSoundFile(file: string) {
  const current = getAudio()
  if (!current) return Promise.resolve(null)
  const cached = sounds.get(file)
  if (cached) return cached
  const task = readFile(file)
    .then((bytes) => current.loadSound(bytes))
    .catch((error) => {
      console.debug("failed to load tui sound", { file, error })
      return null
    })
  sounds.set(file, task)
  return task
}

/** A second engine for the microphone only, so recording at 16 kHz leaves playback at its own rate. */
function getMicrophone() {
  if (microphone !== undefined) return microphone
  if (process.platform === "linux" && !hasSound(undefined, undefined, undefined, undefined, "record")) {
    microphone = null
    return null
  }
  try {
    const next = Audio.create({ autoStart: false, sampleRate: RECORD_RATE })
    next.on("error", (error: Error, context: AudioErrorContext) => {
      console.debug("tui audio error", { error, context })
    })
    microphone = next
    return next
  } catch (error) {
    console.debug("failed to create tui audio", { error })
    microphone = null
    return null
  }
}

export function play(sound: AudioSound, options?: AudioPlayOptions) {
  const current = getAudio()
  if (!current) return null
  if (!current.isStarted() && !current.start()) return null
  return current.play(sound, options)
}

/** Whether this terminal can make sound at all: asked before anything is paid for. */
export function canPlayStream() {
  const current = getAudio()
  return !!current && (current.isStarted() || current.start())
}

/** Sound that is still arriving, played as it comes. Nothing where this terminal has no way to make sound. */
export function playStream(source: AsyncIterable<Uint8Array>, options: AudioStreamBodyOptions) {
  const current = getAudio()
  if (!current || (!current.isStarted() && !current.start())) return Promise.resolve(undefined)
  return current.playStream(source, options)
}

/**
 * Opens the microphone. What it returns closes it and hands back the recording as a WAV file; nothing is left on the
 * disk. Nothing where this terminal has no microphone. A recording that reaches the limit is stopped and `onLimit` is
 * called, so the words are written down instead of being lost when the microphone runs on.
 */
export async function record(options: { limit?: number; onLimit?: () => void } = {}) {
  const current = getMicrophone()
  if (!current || !current.listCaptureDevices()?.length) return
  const folder = await mkdtemp(path.join(tmpdir(), "openrho-dictate-"))
  const file = path.join(folder, "said.wav")
  const recorder = await current.recordToFile(file, { channels: 1 }).catch((error) => {
    console.debug("failed to record in the tui", { error })
    return undefined
  })
  if (!recorder) return void (await rm(folder, { recursive: true, force: true }).catch(() => {}))
  // Heard here so that a microphone pulled out mid-sentence is not an uncaught error.
  recorder.on("error", (error) => console.debug("failed to record in the tui", { error }))
  // A recording that runs on is stopped by itself before it grows past what the transcription service accepts.
  const limit = setTimeout(() => {
    if (recorder.state !== "recording") return
    recorder.stop()
    options.onLimit?.()
  }, options.limit ?? RECORD_LIMIT)
  // `recordToFile` returns when the device is open, not when it has delivered anything: a person speaking as soon as
  // "Listening" appeared lost the first words. Wait for a frame, but not forever on a microphone that stays silent.
  const until = Date.now() + LISTEN_WAIT
  while (recorder.state === "recording" && recorder.getStats().framesReceived === 0n && Date.now() < until) {
    await Bun.sleep(50)
  }
  // The capture can fail while the first frame is awaited (a device pulled out, or dropped frames fail the recorder).
  // A stop for a recorder that is already dead would say "Listening" and lose the recording only after the person spoke.
  if (recorder.state !== "recording") {
    clearTimeout(limit)
    return void (await rm(folder, { recursive: true, force: true }).catch(() => {}))
  }
  return async () => {
    clearTimeout(limit)
    try {
      // `stop` returns at once: the file is written afterwards, and `closed` says when.
      recorder.stop()
      await recorder.closed
      if (recorder.state !== "stopped") throw new Error("The recording was lost. Check the microphone and try again.")
      return new Uint8Array(await readFile(file))
    } finally {
      // The words were read already: a temp folder that cannot be removed must not take them away.
      await rm(folder, { recursive: true, force: true }).catch(() => {})
    }
  }
}

export function dispose() {
  audio?.dispose()
  audio = undefined
  microphone?.dispose()
  microphone = undefined
  sounds.clear()
}
