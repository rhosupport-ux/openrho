import { Show } from "solid-js"
import alba from "./alba.png"
import cal from "./cal.png"
import fantine from "./fantine.png"
import june from "./june.png"
import michael from "./michael.png"
import otis from "./otis.png"
import rhett from "./rhett.png"
import rowan from "./rowan.png"
import wren from "./wren.png"
import "./face.css"

/** One drawn character for each voice of ours. Invented: none is the likeness of a real speaker. */
const FACES = new Map<string, string>([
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

/** The face of a voice of ours. Another maker's voice with the same name is somebody else and gets none. */
export const faceOf = (voice: string, maker = "rhobear") => (maker === "rhobear" ? FACES.get(voice) : undefined)

/** Nothing where there is no face: no empty circle, only the name. */
export function VoiceFace(props: { voice: string; maker?: string }) {
  return (
    <Show when={faceOf(props.voice, props.maker)}>
      {(face) => <img class="or-voice-face" src={face()} alt="" width="28" height="28" />}
    </Show>
  )
}
