import { useQuery, useQueryClient } from "@tanstack/solid-query"
import { createMemo } from "solid-js"
import { ServerConnection, useServers } from "@/runtime/server/registry"
import type { useServerSDK } from "@/runtime/server/client"
import { useGlobal } from "@/runtime/server/runtime"
import { useTabs } from "@/shell/tabs/tabs"
import { computerKey, onTheWay, type Moved } from "./model"

type KeepApi = ReturnType<typeof useServerSDK>["api"]["experimental"]["rhobear"]["keepRunning"]

/**
 * The chats of this computer that moved to a server or are on their way, read by this computer's own engine: it drives
 * every move, also with the window closed. A browser or phone that was let in is not told, and offers no move.
 */
export function useMoves() {
  const servers = useServers()
  const global = useGlobal()
  const cache = useQueryClient()
  const tabs = useTabs()
  const own = createMemo(() => {
    const conn = servers.list.find((item) => servers.current(item))

    return conn && ServerConnection.key(conn)
  })
  const ctx = () => {
    const key = own()

    return key ? global.serverCtx(key) : undefined
  }
  const api = (): KeepApi | undefined => ctx()?.sdk.api.experimental.rhobear.keepRunning
  const key = () => [ctx()?.sdk.scope ?? "", "keep-running"] as const
  const query = useQuery(() => ({
    queryKey: key(),
    enabled: !!ctx(),
    queryFn: () => api()!.list(),
    retry: false,
    // The engine works by itself; this only shows it.
    refetchInterval: (query: { state: { data?: readonly Moved[]; status: string } }) =>
      query.state.status === "error" ? 60_000 : query.state.data?.some(onTheWay) ? 1_500 : 15_000,
  }))
  const moves = (): readonly Moved[] => (query.isSuccess ? query.data : [])
  const of = (sessionID: string) => moves().find((moved) => moved.sessionID === sessionID)

  const press = async (act: (keep: KeepApi) => Promise<unknown>) => {
    const keep = api()

    if (!keep) return
    try {
      await act(keep)
    } finally {
      await cache.invalidateQueries({ queryKey: key(), exact: true })
    }
  }

  return {
    /** This computer, which alone can send its chats away. */
    own,
    api,
    scope: () => ctx()?.sdk.scope,
    /** Whether a move can be asked for in this window at all. */
    can: () => query.isSuccess,
    moves,
    of,
    press,
    open(moved: Moved) {
      tabs.select(
        tabs.addSessionTab({
          server: ServerConnection.Key.make(computerKey(moved.machine.id)),
          sessionId: moved.sessionID,
        }),
      )
    },
    /** The chat on this computer, from its old copy on the server. */
    openHere(moved: Moved) {
      const server = own()

      if (server) tabs.select(tabs.addSessionTab({ server, sessionId: moved.sessionID }))
    },
    /** Whether this window lists the computer the chat went to, so that it can be opened there. */
    reachable: (moved: Moved) =>
      servers.list.some((conn) => ServerConnection.key(conn) === computerKey(moved.machine.id)),
  }
}

export type Moves = ReturnType<typeof useMoves>
