/**
 * Where the streamed voices live: the RHOBEAR voice and the person's own providers, read from
 * voice-routes.json so no address, model or key name is written into the code. A variable the route names
 * overrides the file.
 */
import catalogue from "../voice-routes.json" with { type: "json" }

type Env = Record<string, string | undefined>

export interface SpeechRoute {
  id: string
  label: string
  kind: "openai" | "elevenlabs"
  baseUrl: string | null
  model: string | null
  voice: string | null
  voiceLabel: string | null
  keyEnv: string
}

type Row = {
  id?: string
  label?: string
  kind?: string
  baseUrl?: string
  baseUrlEnv?: string
  keyEnv: string
  model?: string
  modelEnv?: string
  voice?: string
  voiceLabel?: string
}

const resolve = (row: Row, id: string, env: Env): SpeechRoute => ({
  id,
  label: row.label ?? "RHOBEAR",
  kind: row.kind === "elevenlabs" ? "elevenlabs" : "openai",
  baseUrl: (row.baseUrlEnv ? env[row.baseUrlEnv] : undefined) || row.baseUrl || null,
  model: (row.modelEnv ? env[row.modelEnv] : undefined) || row.model || null,
  voice: row.voice ?? null,
  voiceLabel: row.voiceLabel ?? null,
  keyEnv: row.keyEnv,
})

/** Where live transcription answers for a pasted RHOBEAR key. A sign-in's key carries its own address. */
export const listenBaseUrl = (env: Env = process.env) =>
  env[catalogue.hosted.listenUrlEnv] || catalogue.hosted.listenUrl

export const hostedRoute = (env: Env = process.env) => resolve(catalogue.hosted, "rhobear", env)
export const providerRoutes = (env: Env = process.env) =>
  catalogue.providers.map((row: Row) => resolve(row, row.id!, env))
