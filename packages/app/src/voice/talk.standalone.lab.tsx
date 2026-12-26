import { onMount } from "solid-js"
import { createLabFetch, DialogLabRuntime, LAB_RHOBEAR } from "@/lab/dialog-runtime"
import { ReaderProvider } from "@/voice-read/context"
import type { Platform } from "@/runtime/platform/platform"
import { ThinksPanel } from "@/settings/voice/thinks"
import { VoiceContext } from "./context"
import { setSize } from "./live"
import { lookAtWindow } from "./looking"
import { VoiceOverlay } from "./talk"
import "@/settings/voice/voice.css"

// The call itself is made up: a real one needs the desktop app's microphone. Everything drawn is the app's own.
const nothing = () => {}

const CALL = {
  view: () => ({
    panelOpen: true,
    whole: true,
    connecting: false,
    canMute: true,
    muted: false,
    level: 0,
    title: "The build",
    failure: undefined,
    talkOnly: false,
    latestCaption: { utterance: 1, speaker: "assistant", text: "The build is broken. Shall I fix it?" },
  }),
  beside: () => undefined,
  over: () => true,
  picture: () => undefined,
  sounds: nothing,
  cut: nothing,
  say: nothing,
  mute: nothing,
  end: nothing,
  rejoin: nothing,
  changed: () => ({ type: "session" }),
  restart: nothing,
}

// SAFETY: the card and the flag read only what this stand-in gives.
const STAND_IN = CALL as never

function platform(): Platform {
  const fetch = createLabFetch([LAB_RHOBEAR], null, false, "signed-in", "pending")

  return {
    platform: "web",
    openExternal: nothing,
    restart: async () => {},
    notify: async () => {},
    fetch: Object.assign(fetch, { preconnect: nothing }),
  }
}

function Story(props: { card?: boolean; muted?: number }) {
  onMount(() => props.card && setSize("card"))

  return (
    <DialogLabRuntime platform={platform()} account="signed-in">
      <ReaderProvider>
        <VoiceContext.Provider
          // SAFETY: as STAND_IN, muted.
          value={props.muted === undefined ? STAND_IN : (muted(props.muted) as never)}
        >
          {props.card ? (
            <VoiceOverlay />
          ) : (
            <div class="or-voice rb-app" style={{ padding: "24px", "max-width": "620px" }}>
              <ThinksPanel directory={undefined} />
            </div>
          )}
        </VoiceContext.Provider>
      </ReaderProvider>
    </DialogLabRuntime>
  )
}

// Stand-ins for the desktop's windows: a plain sheet each.
function sheet(title: string) {
  const canvas = Object.assign(document.createElement("canvas"), { width: 320, height: 200 })
  const paint = canvas.getContext("2d")!
  paint.fillStyle = "#f4f4f6"
  paint.fillRect(0, 0, 320, 200)
  paint.fillStyle = "#222"
  paint.font = "20px sans-serif"
  paint.fillText(title, 16, 40)

  return Uint8Array.from(atob(canvas.toDataURL("image/png").split(",")[1]!), (char) => char.charCodeAt(0))
}

function Looking(props: { blocked?: boolean }) {
  onMount(() => {
    const names = ["Roof quote", "Invoice 14"]

    void lookAtWindow(
      {
        list: async () => ({
          allowed: !props.blocked,
          windows: names.map((name) => ({ id: name, name, thumbnail: sheet(name) })),
        }),
        capture: async (name) => ({ data: new Uint8Array([1]), mime: "image/jpeg" as const, name }),
      },
      new AbortController().signal,
    )
  })

  return <Story card />
}

// Muted, at the loudness of the voice that answers: above nothing, it is speaking.
const muted = (level: number) => ({ ...CALL, view: () => ({ ...CALL.view(), muted: true, level }) })

export default { title: "App/Voice/Call" }

export const Card = { render: () => <Story card /> }

export const Restart = { render: () => <Story /> }

export const Muted = { render: () => <Story card muted={0} /> }

export const MutedWhileItSpeaks = { render: () => <Story card muted={0.5} /> }

export const Look = { render: () => <Looking /> }

export const LookBlocked = { render: () => <Looking blocked /> }
