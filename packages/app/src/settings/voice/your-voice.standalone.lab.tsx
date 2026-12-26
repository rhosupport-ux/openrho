import { createSignal } from "solid-js"
import { useTheme } from "@openrho/ui/theme/context"
import { createLabFetch, DialogLabRuntime, errorResponse, LAB_RHOBEAR } from "@/lab/dialog-runtime"
import type { Platform } from "@/runtime/platform/platform"
import type { VoiceSettingsState } from "@/runtime/platform/voice"
import type { Clones } from "@/voice-read/clones"
import type { Draft, State } from "@/voice-read/clones-machine"
import { Sheet } from "@/openrho/kit"
import { createSamples } from "./samples"
import { MakeVoice, YourVoice } from "./your-voice"
import "./voice.css"

type Args = { saved: number; canMake: boolean; canHear: boolean; signedIn: boolean
  /** The first reading of the list fails, as with the cloud briefly down. */
  listFails?: boolean
  /** Nobody is signed in yet, the panel's sign-in goes through, and there is no desktop voice state to say so. */
  signsIn?: boolean
}

/** Made-up answers, shaped as the service sends them: a long consent to tick, and a different, short line to say. */
function clones(args: Args): Clones | null {
  if (!args.signedIn) return null

  return {
    clones: Array.from({ length: args.saved }, (_, at) => ({
      id: `c${at + 1}`,
      name: ["Me, reading", "Dad", "Studio voice"][at] ?? `Voice ${at + 1}`,
      ownerName: ["Sam Rivera", "Robert", "Sam Rivera"][at] ?? "Sam Rivera",
      consentBasis: at === 1 ? ("permission" as const) : ("own" as const),
      createdAt: "2026-12-20T10:00:00.000Z",
    })),
    max: 10,
    canMake: args.canMake,
    canHear: args.canHear,
    consent: {
      own: "This is my own voice. I agree that a voice model may be made from this recording.",
      permission: "This is not my voice. It belongs to {owner_name}, who has agreed.",
    },
    consentLine: "I agree that RHOBEAR may make a copy of my voice. My name is {owner_name}.",
  }
}

const VOICE: VoiceSettingsState = {
  status: { state: "idle" },
  output: "rhobear",
  voice: "alba",
  hosted: { model: "rhobear-tts-premium", voice: "clone:c1" },
  credit: "$18.42 left",
  voices: [{ id: "alba", label: "Alba", credit: "free" }],
  hostedReady: true,
  hostedKeySaved: false,
  signedIn: true,
  providers: [],
}

/** The panel's own routes, plus the voices of one's own, as made-up answers. */
function voiceFetch(args: Args): typeof fetch {
  const lab = createLabFetch(
    [LAB_RHOBEAR],
    null,
    false,
    args.signedIn ? "signed-in" : "signed-out",
    args.signsIn ? "completes" : "pending",
  )

  // What the account is by now: the sign-in made here changes what the service answers.
  const connected = async () => {
    const answered: { data: { id: string; connections: unknown[] }[] } = await (
      await lab("http://localhost:0/api/integration")
    ).json()

    return !!answered.data.find((row) => row.id === LAB_RHOBEAR.id)?.connections.length
  }
  const answer = clones(args)

  let reads = 0

  const handler = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input), "http://localhost:0")
    const method = init?.method ?? (input instanceof Request ? input.method : "GET")

    if (url.pathname === "/api/experimental/rhobear/voice/clones" && method === "GET")
      return args.listFails && reads++ === 0
        ? errorResponse("ServiceUnavailableError", "clone_busy", 503)
        : Response.json(args.signsIn && (await connected()) ? clones({ ...args, signedIn: true }) : answer)

    // Making a voice is refused, half a second after it was asked.
    if (url.pathname === "/api/experimental/rhobear/voice/clones" && method === "POST") {
      document.documentElement.dataset.voiceSent = "yes"

      return new Promise<Response>((resolve) =>
        setTimeout(
          () => resolve(errorResponse("ServiceUnavailableError", "clone_busy", 503)),
          500,
        ),
      )
    }

    if (method === "DELETE") return Response.json({ deleted: true })

    // Hearing a voice is refused, as past the free samples of an hour.
    if (url.pathname.endsWith("/sample"))
      return errorResponse("ServiceUnavailableError", "too_many_samples", 503)

    return lab(input, init)
  }

  return Object.assign(handler, { preconnect: () => {} })
}

function Panel(args: Args) {
  const theme = useTheme()
  const [chose, setChose] = createSignal("")

  const platform: Platform = {
    platform: "web",
    openExternal: () => {},
    restart: async () => {},
    notify: async () => {},
    fetch: voiceFetch(args),
  }

  return (
    <DialogLabRuntime platform={platform} account={args.signedIn ? "signed-in" : "signed-out"}>
      <div
        class="or-voice"
        data-theme={theme.mode() === "dark" ? "night" : "light"}
        style={{
          padding: "24px",
          "max-width": "620px",
          "container-type": "inline-size",
          "container-name": "settings-panel",
        }}
      >
        <YourVoice
          state={args.signsIn ? undefined : VOICE}
          samples={createSamples(() => 1)}
          choose={(change) => setChose(JSON.stringify(change))}
        />
        <output data-slot="chose">{chose()}</output>
      </div>
    </DialogLabRuntime>
  )
}

const DRAFT: Draft = { basis: "own", owner: "Sam Rivera", name: "", agree: false, clip: { type: "none" } }

const sheetState = (over: Partial<Extract<State, { type: "draft" }>> = {}): State => ({
  type: "draft",
  step: "whose",
  draft: DRAFT,
  attempt: 0,
  record: { type: "off" },
  ...over,
})

function Steps(props: { state: State; title: string }) {
  const theme = useTheme()

  const platform: Platform = {
    platform: "web",
    openExternal: () => {},
    restart: async () => {},
    notify: async () => {},
    fetch: voiceFetch({ saved: 0, canMake: true, canHear: true, signedIn: true }),
  }

  const [closed, setClosed] = createSignal(false)

  return (
    <DialogLabRuntime platform={platform} account="signed-in">
      <div
        class="or-voice"
        data-theme={theme.mode() === "dark" ? "night" : "light"}
        style={{
          padding: "24px",
          "max-width": "620px",
          "container-type": "inline-size",
          "container-name": "settings-panel",
        }}
      >
        <Sheet title={props.title} onClose={() => setClosed(true)} wide>
          <MakeVoice
            state={props.state}
            clones={clones({ saved: 0, canMake: true, canHear: true, signedIn: true })!}
            ready
            send={() => {}}
            play={() => {}}
            choose={() => {}}
            onSaved={() => {}}
            onClose={() => setClosed(true)}
          />
        </Sheet>
        <p class="rb-note">{closed() ? "Closed." : ""}</p>
      </div>
    </DialogLabRuntime>
  )
}

export default {
  title: "App/Settings/Your voice",
  id: "app-settings-your-voice",
  args: { saved: 3, canMake: true, canHear: true, signedIn: true },
  argTypes: {
    saved: { control: { type: "number", min: 0, max: 10, step: 1 } },
    canMake: { control: { type: "boolean" } },
    canHear: { control: { type: "boolean" } },
    signedIn: { control: { type: "boolean" } },
  },
  render: (args: Args) => <Panel {...args} />,
}

/** Nobody signed in: the sign-in button the panel already uses, and no way to make one. */
export const SignedOut = { args: { signedIn: false } }

/** The web app: signed out, and the panel's own sign-in goes through. */
export const SignsIn = { args: { signedIn: false, signsIn: true } }

/** A file was brought and is still being read. */
export const ReadingFile = {
  render: () => (
    <Steps state={sheetState({ step: "read", draft: { ...DRAFT, clip: { type: "reading" } } })} title="Read this out" />
  ),
}

/** Signed in, nothing made yet. */
export const NoVoices = { args: { saved: 0 } }

/** Voices to choose, hear and delete. */
export const Saved = {}

export const ListDown = { args: { listFails: true } }

/** The service is not making new voices: one plain line in place of the buttons. */
export const Paused = { args: { canMake: false } }

/** Every place used: the same, with the words that say what to do about it. */
export const Full = { args: { saved: 10 } }

/** Hearing a saved voice is off, so its button waits. */
export const CannotHear = { args: { canHear: false } }

/** The sheet's first step: whose voice, and the name that goes in the consent line. */
export const WhoseVoice = {
  render: () => <Steps state={sheetState()} title="Whose voice?" />,
}

/** The words to read out, with nothing recorded yet. */
export const ReadThisOut = {
  render: () => <Steps state={sheetState({ step: "read" })} title="Read this out" />,
}

/** Recording: the clock, and a level that moves. */
export const Recording = {
  render: () => (
    <Steps state={sheetState({ step: "read", record: { type: "on", seconds: 7 } })} title="Read this out" />
  ),
}

/** The moment Record was pressed: no second has passed yet. */
export const JustStarted = {
  render: () => (
    <Steps state={sheetState({ step: "read", record: { type: "on", seconds: 0 } })} title="Read this out" />
  ),
}

/** A recording that is ready to listen to, or to make again. */
export const ClipReady = {
  render: () => (
    <Steps
      state={sheetState({
        step: "read",
        draft: { ...DRAFT, clip: { type: "ready", wav: new Uint8Array(44), seconds: 9 } },
      })}
      title="Read this out"
    />
  ),
}

/** Too short, or nothing heard: the words say which, and no recording is kept. */
export const NothingHeard = {
  render: () => <Steps state={sheetState({ step: "read", code: "nothing_heard" })} title="Read this out" />,
}

/** The consent sentence was not at the start of the recording. */
export const ConsentNotSpoken = {
  render: () => <Steps state={sheetState({ step: "read", code: "consent_not_spoken" })} title="Read this out" />,
}

/** The microphone did not open. */
export const NoMicrophone = {
  render: () => <Steps state={sheetState({ step: "read", code: "microphone" })} title="Read this out" />,
}

/** The last step: the consent, unticked, and the name of the voice. */
export const ReadyToSave = {
  render: () => (
    <Steps
      state={sheetState({
        step: "save",
        draft: { ...DRAFT, name: "Me, reading", clip: { type: "ready", wav: new Uint8Array(44), seconds: 9 } },
      })}
      title="Save this voice"
    />
  ),
}

/** Ticked and named: Save is the only thing left. */
export const Agreed = {
  render: () => (
    <Steps
      state={sheetState({
        step: "save",
        draft: {
          ...DRAFT,
          name: "Me, reading",
          agree: true,
          clip: { type: "ready", wav: new Uint8Array(44), seconds: 9 },
        },
      })}
      title="Save this voice"
    />
  ),
}

/** Making it: up to two minutes, and it can be left. */
export const Making = {
  render: () => (
    <Steps
      state={{
        type: "saving",
        draft: {
          ...DRAFT,
          name: "Me, reading",
          agree: true,
          clip: { type: "ready", wav: new Uint8Array(44), seconds: 9 },
        },
        attempt: 1,
      }}
      title="Making your voice"
    />
  ),
}

/** A voice that was made: hear it, use it, or close. */
export const Made = {
  render: () => (
    <Steps
      state={{ type: "made", voice: { id: "c1", name: "Me, reading" }, sample: { type: "none" } }}
      title="Your voice is ready"
    />
  ),
}

/** The sample would not play; the voice is still there. */
export const SampleFailed = {
  render: () => (
    <Steps
      state={{ type: "made", voice: { id: "c1", name: "Me, reading" }, sample: { type: "failed" } }}
      title="Your voice is ready"
    />
  ),
}

/** All the places used: the sheet says what to do instead. */
export const TooMany = {
  render: () => (
    <Steps
      state={sheetState({
        step: "save",
        code: "too_many_clones",
        draft: { ...DRAFT, name: "Me, reading", clip: { type: "ready", wav: new Uint8Array(44), seconds: 9 } },
      })}
      title="Save this voice"
    />
  ),
}
