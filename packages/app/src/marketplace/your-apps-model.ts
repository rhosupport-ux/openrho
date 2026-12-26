/** An app a person connects. `slug` is the connector's own name for it; `asks` is whose page asks for the yes. */
export type YourApp = { slug: string; name: string; asks: string }

export const yourApps: readonly YourApp[] = [
  { slug: "gmail", name: "Gmail", asks: "Google" },
  { slug: "googlecalendar", name: "Google Calendar", asks: "Google" },
  { slug: "googledrive", name: "Google Drive", asks: "Google" },
  { slug: "github", name: "GitHub", asks: "GitHub" },
  { slug: "slack", name: "Slack", asks: "Slack" },
  { slug: "notion", name: "Notion", asks: "Notion" },
  { slug: "canva", name: "Canva", asks: "Canva" },
]

/** One app in the connector's answer, as the engine hands it on. `url` is where the person says yes. */
export type Answer = { app: string; status: "active" | "none" | "initiated" | "failed"; url?: string }

export type AppState = "off" | "joining" | "opening" | "waiting" | "connected" | "refused" | "unfinished"

/**
 * What a card shows. Only the connector's "active" is Connected. Its "initiated" covers both a page still open in the
 * browser and one the person closed; `returned` says they are back in the app, so it is no longer called waiting.
 */
export function appState(answer: Answer | undefined, returned: boolean): AppState {
  if (!answer) return "off"

  if (answer.status === "active") return "connected"

  if (answer.status === "failed") return "refused"

  return returned ? "unfinished" : "waiting"
}
