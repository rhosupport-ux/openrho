/**
 * The person's voice choice, kept in their app home as voice.json: which output speaks (on this device,
 * the streamed RHOBEAR voice, their own provider, or off), which on-device voice, and for their own provider
 * its id plus the voice, model and address they set (never its key). On this device is the default; a missing
 * or broken file reads as the default, never as an error.
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { join } from "node:path"

import type { PocketConfig } from "./config"

export type VoiceOutput = "local" | "rhobear" | "provider" | "off"
export interface ProviderChoice {
  id: string
  voice?: string
  model?: string
  baseUrl?: string
}
/** One of RHOBEAR's voices by the model that speaks it; absent = the plain voice under the on-device name. */
export interface HostedChoice {
  model: string
  voice: string
}
export interface VoiceChoice {
  output: VoiceOutput
  voice: string
  hosted?: HostedChoice
  provider?: ProviderChoice
}
const OUTPUTS: readonly VoiceOutput[] = ["local", "rhobear", "provider", "off"]

function providerChoice(value: unknown): ProviderChoice | undefined {
  if (!value || typeof value !== "object") return undefined
  const row = value as Record<string, unknown>
  if (typeof row.id !== "string" || !row.id) return undefined
  const out: ProviderChoice = { id: row.id }
  for (const field of ["voice", "model", "baseUrl"] as const)
    if (typeof row[field] === "string" && row[field]) out[field] = row[field] as string
  return out
}

function hostedChoice(value: unknown): HostedChoice | undefined {
  const row = value as Record<string, unknown> | undefined
  return row &&
    typeof row === "object" &&
    typeof row.model === "string" &&
    row.model &&
    typeof row.voice === "string" &&
    row.voice
    ? { model: row.model, voice: row.voice }
    : undefined
}

export function readVoiceChoice(home: string, config: PocketConfig): VoiceChoice {
  const fallback: VoiceChoice = { output: "local", voice: config.defaultVoice }
  try {
    const row = JSON.parse(readFileSync(join(home, "voice.json"), "utf8")) as Partial<VoiceChoice>
    const output = OUTPUTS.includes(row.output as VoiceOutput) ? (row.output as VoiceOutput) : fallback.output
    const voice = config.voices.some((item) => item.id === row.voice) ? row.voice! : fallback.voice
    const provider = providerChoice(row.provider)
    const hosted = hostedChoice(row.hosted)
    return { output, voice, ...(hosted && { hosted }), ...(provider && { provider }) }
  } catch {
    return fallback
  }
}

export function writeVoiceChoice(home: string, choice: VoiceChoice): void {
  mkdirSync(home, { recursive: true })
  const file = join(home, "voice.json")
  const temp = `${file}.${process.pid}.tmp`
  writeFileSync(temp, `${JSON.stringify(choice, null, 2)}\n`)
  renameSync(temp, file)
}
