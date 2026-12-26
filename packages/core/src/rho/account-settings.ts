/**
 * The settings an account keeps for all of its devices (`/v1/account/settings`). Our phone apps and the web read and
 * write the same keys.
 */
import { request } from "./account"
import { cloudBase, type Fetch } from "./device"

/** How the model's thinking shows in a chat. An account that never chose has `folded`. */
export const THINKING = ["open", "folded", "hidden"] as const
export type Thinking = (typeof THINKING)[number]

const path = "/v1/account/settings"
const record = (value: unknown) => (value && typeof value === "object" ? (value as Record<string, unknown>) : {})

export async function changeAccountSettings(
  cloud: string,
  session: string,
  settings: Record<string, unknown>,
  send: Fetch = fetch,
) {
  // The account refuses a change made against an older version of its settings.
  const { version } = record(await request(cloud, session, path, send))
  const response = await send(`${cloudBase(cloud)}${path}`, {
    method: "PATCH",
    headers: { authorization: `Bearer ${session}`, "content-type": "application/json" },
    body: JSON.stringify({ version, settings }),
    redirect: "error",
    signal: AbortSignal.timeout(15_000),
  })
  if (!response.ok) throw new Error(`The cloud request failed (HTTP ${response.status})`)
}

/** Undefined when the account never chose, or chose something this version does not know. */
export async function accountThinking(cloud: string, session: string, send: Fetch = fetch): Promise<Thinking | undefined> {
  const { thinking } = record(record(await request(cloud, session, path, send)).settings)
  return THINKING.find((value) => value === thinking)
}
