import { createSignal, onCleanup } from "solid-js"
import alba from "./alba.mp3"
import cal from "./cal.mp3"
import fantine from "./fantine.mp3"
import june from "./june.mp3"
import michael from "./michael.mp3"
import otis from "./otis.mp3"
import rhett from "./rhett.mp3"
import rowan from "./rowan.mp3"
import wren from "./wren.mp3"

/** One recorded sentence of each voice, so listening to them costs nothing and needs no download. */
export const SAMPLES = new Map<string, string>([
  ["alba", alba],
  ["cal", cal],
  ["fantine", fantine],
  ["june", june],
  ["michael", michael],
  ["otis", otis],
  ["rhett", rhett],
  ["rowan", rowan],
  ["wren", wren],
])

export type Samples = ReturnType<typeof createSamples>

export function createSamples(rate: () => number) {
  const [playing, setPlaying] = createSignal<string>()
  let sound: HTMLAudioElement | undefined

  const stop = () => {
    sound?.pause()
    sound = undefined
    setPlaying(undefined)
  }

  onCleanup(stop)

  return {
    playing,
    stop,
    /** `key` tells two buttons with the same voice apart; `voice` is one of ours, a maker's own recording, or a sound of this window. */
    play(key: string, voice: string) {
      stop()
      // A recording of a person's own voice is heard at the speed it was made; only our samples follow the reading speed.
      const recording = /^(https?:|blob:)/.test(voice)
      const source = recording ? voice : SAMPLES.get(voice)

      if (!source) return
      const audio = new Audio(source)
      sound = audio
      audio.playbackRate = recording ? 1 : rate()
      audio.onended = () => sound === audio && stop()
      setPlaying(key)
      void audio.play().catch(() => sound === audio && stop())
    },
  }
}
