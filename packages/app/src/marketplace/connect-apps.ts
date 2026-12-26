// "Connect your apps": the person's own Composio or Zapier account, one MCP server each. We sell neither and
// hold neither sign-in: the runtime on their computer keeps it.
export const apps = [
  {
    server: "composio",
    name: "Composio",
    url: "https://connect.composio.dev/mcp",
    privacy: "Composio, not RHOBEAR, runs this. What you connect passes through its servers.",
    terms: "https://composio.dev/terms",
  },
  {
    server: "zapier",
    name: "Zapier",
    url: "https://mcp.zapier.com/api/v1/connect",
    privacy: "Zapier, not RHOBEAR, runs this. What you connect passes through its servers.",
    terms: "https://zapier.com/legal/terms-of-service",
  },
] as const

export type ConnectApp = (typeof apps)[number]

/** The apps people name first; one Composio account connects them all. */
export const connectable = [
  { id: "gmail", name: "Gmail" },
  { id: "calendar", name: "Google Calendar" },
  { id: "drive", name: "Google Drive" },
  { id: "github", name: "GitHub" },
  { id: "slack", name: "Slack" },
  { id: "canva", name: "Canva" },
] as const

export type Connectable = (typeof connectable)[number]

export type ConnectState = "off" | "pending" | "sign-in" | "connected" | "failed" | "taken"

/** A hosted server OpenRho can save and sign in to. */
export type Server = { name: string; server: string; url: string }

export const connectPatch = (app: Server) => ({
  mcp: { servers: { [app.server]: { type: "remote" as const, url: app.url } } },
})

export const removePatch = (app: Server) => ({ mcp: { servers: { [app.server]: null } } })

export function stateOf(app: Server, saved: { type: string; url?: string } | undefined, status?: string): ConnectState {
  if (!saved) return "off"

  if (saved.type !== "remote" || saved.url !== app.url) return "taken"

  if (status === "connected" || status === "failed") return status

  if (status === "needs_auth" || status === "disabled") return "sign-in"

  return "pending"
}

/** How long a hosted connector is given to answer: the old Connectors sheet waited the same ten minutes. */
export const CONNECT_MS = 600_000

/** How long the runtime waits between two reads of a connector's state. */
export const CONNECT_WAIT_MS = 500

/** What a save sends: the servers to add or remove, and permission rules that go last. */
export type Patch = {
  mcp: { servers: Record<string, { type: "remote"; url: string } | null> }
  permissions?: { action: string; resource: string; effect: "ask" | "deny" }[]
}

/** Saves the server, gives the runtime time to try it, then opens its sign-in. False when it never got that far. */
export async function connect(
  app: Server,
  runtime: {
    // oxlint-disable-next-line anti-slop/no-unknown-returns -- the answer is not read; any answer means it was kept.
    save: (patch: Patch) => Promise<unknown>
    status: () => Promise<string | undefined>
    /** Connects the server and opens its sign-in when it asks for one. False when that failed. */
    signIn: (status: "needs_auth" | "disabled" | "failed") => Promise<boolean>
    // oxlint-disable-next-line anti-slop/no-unknown-returns -- the wait's value is not read.
    wait: () => Promise<unknown>
  },
  patch: Patch = connectPatch(app),
) {
  await runtime.save(patch)

  for (let attempt = 0; attempt < CONNECT_MS / CONNECT_WAIT_MS; attempt++) {
    const status = await runtime.status()

    if (status === "connected") return true

    // A failed one is tried again: the last failure may be over.
    if (status === "needs_auth" || status === "disabled" || status === "failed") return runtime.signIn(status)
    await runtime.wait()
  }

  return false
}
