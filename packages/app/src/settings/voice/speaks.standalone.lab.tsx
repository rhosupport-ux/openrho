import { useTheme } from "@openrho/ui/theme/context"
import { createLabFetch, DialogLabRuntime, LAB_RHOBEAR } from "@/lab/dialog-runtime"
import type { Platform } from "@/runtime/platform/platform"
import type { VoiceSettingsState } from "@/runtime/platform/voice"
import { createSamples } from "./samples"
import { SpeaksPanel } from "./speaks"
import "./voice.css"

// The two lists as our service answered them on 25 December 2026, so the story shows the voices people see.
const PREMIUM = {"object": "list", "model": "rhobear-tts-premium", "usd_per_million_characters": 10, "list_usd_per_million_characters": 15, "launch_price_ends_at": "2027-01-20T08:00:00.000Z", "instructions": {"max_characters": 200}, "data": [{"id": "june", "name": "June", "description": "Warm, gentle woman with a low, easy voice. Phone, agent, narrator, storyteller.", "source": "Our own voice, hosted by RHOBEAR. Built on Qwen3-TTS (Apache-2.0)."}, {"id": "rowan", "name": "Rowan", "description": "American man, resonant and crisp. Narrator, storyteller, news.", "source": "Our own voice, hosted by RHOBEAR. Built on Qwen3-TTS (Apache-2.0)."}, {"id": "wren", "name": "Wren", "description": "Bright, clear young woman. Storyteller, narrator, agent.", "source": "Our own voice, hosted by RHOBEAR. Built on Qwen3-TTS (Apache-2.0)."}, {"id": "cal", "name": "Cal", "description": "Sunny, easygoing young American man. Agent voice, character.", "source": "Our own voice, hosted by RHOBEAR. Built on Qwen3-TTS (Apache-2.0)."}, {"id": "otis", "name": "Otis", "description": "Older man, mellow and unhurried. Storyteller, narrator, agent.", "source": "Our own voice, hosted by RHOBEAR. Built on Qwen3-TTS (Apache-2.0)."}, {"id": "rhett", "name": "Rhett", "description": "Man in his forties, grounded and slightly husky. Every role.", "source": "Our own voice, hosted by RHOBEAR. Built on Qwen3-TTS (Apache-2.0)."}]}

const STANDARD = {"object": "list", "model": "rhobear-tts-standard", "usd_per_million_characters": 10, "data": [{"id": "alba", "credit": "Alba MacKenna, \u201cCasual\u201d", "source": "https://huggingface.co/kyutai/tts-voices/tree/main/alba-mackenna", "license": "CC BY 4.0", "license_url": "https://creativecommons.org/licenses/by/4.0/"}, {"id": "michael", "credit": "CSTR VCTK Corpus v0.92, Junichi Yamagishi, Christophe Veaux and Kirsten MacDonald, University of Edinburgh (p360)", "source": "https://doi.org/10.7488/ds/2645", "license": "CC BY 4.0", "license_url": "https://creativecommons.org/licenses/by/4.0/"}, {"id": "fantine", "credit": "CSTR VCTK Corpus v0.92, Junichi Yamagishi, Christophe Veaux and Kirsten MacDonald, University of Edinburgh (p244)", "source": "https://doi.org/10.7488/ds/2645", "license": "CC BY 4.0", "license_url": "https://creativecommons.org/licenses/by/4.0/"}]}

const VOICE: VoiceSettingsState = {
  status: { state: "idle" },
  output: "local",
  voice: "alba",
  credit: "$18.42 left",
  voices: [
    { id: "alba", label: "Alba", credit: "free" },
    { id: "marius", label: "Marius", credit: "free" },
  ],
  hostedReady: true,
  hostedKeySaved: false,
  signedIn: true,
  providers: [],
}

function lists(): typeof fetch {
  const lab = createLabFetch([LAB_RHOBEAR], null, false, "signed-in", "pending")

  const handler = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input), "http://localhost:0")

    if (url.pathname.endsWith("/audio/voices"))
      return Response.json(url.searchParams.has("model") ? PREMIUM : STANDARD)

    if (url.pathname === "/api/experimental/rhobear/voice/clones") return Response.json(null)

    return lab(input, init)
  }

  return Object.assign(handler, { preconnect: () => {} })
}

function Panel() {
  const theme = useTheme()

  const platform: Platform = {
    platform: "web",
    openExternal: () => {},
    restart: async () => {},
    notify: async () => {},
    fetch: lists(),
  }

  return (
    <DialogLabRuntime platform={platform} account="signed-in">
      <div
        class="or-voice rb-app"
        data-theme={theme.mode() === "dark" ? "night" : "light"}
        style={{ padding: "24px", "max-width": "620px" }}
      >
        <SpeaksPanel state={VOICE} samples={createSamples(() => 1)} makers={[]} choose={() => {}} />
      </div>
    </DialogLabRuntime>
  )
}

export default { title: "App/Settings/Voice speaks" }

export const Faces = { render: () => <Panel /> }
