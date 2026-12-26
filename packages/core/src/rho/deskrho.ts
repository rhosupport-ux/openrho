/**
 * DeskRho's card in Add-ons: where the signed-in buyer is, the one-time page where they pick a number, and the switch
 * that lets their agents run the front desk. The account says all of it; nothing is kept here.
 */
import { request } from "./account"
import { changeAccountSettings } from "./account-settings"
import type { Fetch } from "./device"

const STATES = ["buy", "getting_ready", "pick_number", "on", "off"] as const
export type DeskrhoCard = { state: (typeof STATES)[number]; number: string | null; agents: boolean }

const record = (value: unknown): Record<string, unknown> => (value && typeof value === "object" ? (value as Record<string, unknown>) : {})

export async function deskrhoCard(cloud: string, session: string, send: Fetch = fetch): Promise<DeskrhoCard> {
  const { state, number, agents } = record(await request(cloud, session, "/v1/deskrho/card", send))
  if (
    !STATES.includes(state as DeskrhoCard["state"]) ||
    !(number === null || (typeof number === "string" && /^\+\d{8,15}$/.test(number))) ||
    typeof agents !== "boolean"
  ) {
    throw new Error("Invalid DeskRho response")
  }
  return { state: state as DeskrhoCard["state"], number, agents }
}

/** A sign-in address that works once, for the person's own browser. It is never shown to a model or logged. */
export async function deskrhoOpen(cloud: string, session: string, send: Fetch = fetch): Promise<{ url: string }> {
  const { url } = record(await request(cloud, session, "/v1/deskrho/open", send, {}))
  if (typeof url !== "string" || !URL.canParse(url) || new URL(url).protocol !== "https:") {
    throw new Error("Invalid DeskRho response")
  }
  return { url }
}

export async function deskrhoSwitch(cloud: string, session: string, on: boolean, send: Fetch = fetch): Promise<void> {
  await changeAccountSettings(cloud, session, { deskrhoAgents: on }, send)
}
