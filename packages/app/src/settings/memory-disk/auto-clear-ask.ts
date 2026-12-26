import { ServerConnection } from "@/runtime/server/registry"

type Tab =
  | { readonly type: "draft"; readonly server: string; readonly directory: string }
  | { readonly type: "session"; readonly server: string; readonly sessionId: string }
  | { readonly type: string; readonly server?: string }

type Engine = {
  readonly sdk: {
    readonly api: {
      readonly experimental: {
        readonly memoryDisk: { readonly copies: { run(input: { inUse: string[] }): Promise<unknown> } }
      }
    }
  }
  readonly data: { readonly session: { get(id: string): { readonly location: { readonly directory: string } } | undefined } }
}

/**
 * Asks each listed engine to look at its old folder copies, telling it the folders its chats have open in this window.
 * Each engine decides everything: it does nothing unless its own switch is on.
 */
export function askEngines(
  global: {
    readonly servers: { list(): readonly ServerConnection.Any[] }
    serverCtx(key: ServerConnection.Key): Engine | undefined
  },
  tabs: readonly Tab[],
) {
  for (const conn of global.servers.list()) {
    const server = ServerConnection.key(conn)
    const engine = global.serverCtx(server)
    if (!engine) continue

    const inUse = tabs.flatMap((tab) => {
      if (tab.server !== server) return []
      if (tab.type === "draft" && "directory" in tab) return [tab.directory]
      if (tab.type !== "session" || !("sessionId" in tab)) return []
      const directory = engine.data.session.get(tab.sessionId)?.location.directory
      return directory ? [directory] : []
    })

    void engine.sdk.api.experimental.memoryDisk.copies.run({ inUse }).catch(() => undefined)
  }
}
