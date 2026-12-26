import type { Agent } from "@openrho/schema/agent"

/** Reading aloud, as the desktop app offers it. Keys never come back: only whether one is saved. */
export type VoiceOutput = "local" | "rhobear" | "provider" | "off"

export type VoiceProviderChoice = { id: string; voice?: string; model?: string; baseUrl?: string }

export type HostedVoiceChoice = { model: string; voice: string }

export type VoiceSettingsState = {
  status:
    | { state: "off" | "idle" | "loading" | "ready" | "speaking" }
    | { state: "unavailable" | "error"; reason: string }
    | { state: "needs_download"; bytes: number }
    | { state: "downloading"; done: number; total: number }
  output: VoiceOutput
  voice: string
  /** The RHOBEAR voice that was picked by name; absent = its plain voice, called like the one on this computer. */
  hosted?: HostedVoiceChoice
  provider?: VoiceProviderChoice
  credit: string
  voices: { id: string; label: string; credit: string }[]
  /** The RHOBEAR voice can read: by a pasted key or by the sign-in. */
  hostedReady: boolean
  hostedKeySaved: boolean
  signedIn: boolean
  providers: { id: string; label: string; ready: boolean; defaultVoice: string; needsAddress: boolean }[]
}

export type VoiceReply = { state?: VoiceSettingsState; error?: string }

/** One piece of 16-bit mono audio, or the end of the reading. */
export type VoiceChunk = { done: boolean; error?: string; sampleRate?: number; samples?: Uint8Array }

export function ensureVoiceOn(voice: VoicePlatform | undefined) {
  if (!voice) return
  void voice.state().then((reply) => {
    if (reply.state?.output === "off") void voice.choose({ output: "local" })
  })
}

export type VoicePlatform = {
  state(): Promise<VoiceReply>
  choose(change: {
    output: VoiceOutput
    voice?: string
    hosted?: HostedVoiceChoice
    provider?: VoiceProviderChoice
  }): Promise<VoiceReply>
  saveKey(id: string, value: string): Promise<VoiceReply>
  speakStart(text: string, voice?: Agent.Voice): Promise<number>
  speakNext(id: number): Promise<VoiceChunk>
  stop(): Promise<void>
}
