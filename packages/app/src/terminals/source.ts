import { useQueries, useQueryClient } from "@tanstack/solid-query"
import { createEffect, createMemo, onCleanup } from "solid-js"
import type { OpenRhoClient } from "@openrho/client/promise"
import type { LivePlan } from "@/openrho/live-agents-model"
import { reach } from "@/runtime/server/reach"
import { ServerConnection, useServers } from "@/runtime/server/registry"
import { useGlobal } from "@/runtime/server/runtime"
import { entriesOf } from "./model"

const LOOK_MS = 10_000

const NONE: readonly LivePlan[] = []

/** The terminals of every computer this window reaches, read again whenever one of them says that something changed. */
export function createTerminals(input: { plans: () => boolean }) {
  const global = useGlobal()
  const servers = useServers()
  const cache = useQueryClient()

  // One that does not answer stays, with what it last had: a list that is suddenly gone says nothing.
  const known = createMemo(() =>
    servers.visible.flatMap((conn) => {
      const server = ServerConnection.key(conn)
      const ctx = global.serverCtx(server)

      if (!ctx || !reach(server).terminal) return []
      const up = ctx.sdk.connection.status() === "connected"

      return [{ server, ctx, up, name: servers.label(conn), local: servers.local(conn) }]
    }),
  )

  const computers = createMemo(() => known().filter((item) => item.up))

  const lists = useQueries(() => ({
    queries: known().map((item) => ({
      queryKey: [item.ctx.sdk.scope, "my-terminals"] as const,
      queryFn: ({ signal }: { signal: AbortSignal }) => item.ctx.sdk.api.experimental.terminals.list({ signal }),
      // An engine of an older version on another computer does not know them: then it has none to show.
      retry: false,
      enabled: item.up,
      refetchInterval: LOOK_MS,
    })),
  }))

  const names = useQueries(() => ({
    queries: known().map((item) => ({
      queryKey: [item.ctx.sdk.scope, "my-terminal-names"] as const,
      queryFn: ({ signal }: { signal: AbortSignal }) => item.ctx.sdk.api.experimental.terminals.names({ signal }),
      retry: false,
      enabled: item.up,
    })),
  }))

  /** Done when the new list is here: a terminal just made can only then take its place. */
  const again = async (server: string) => {
    const scope = computers().find((item) => item.server === server)?.ctx.sdk.scope

    if (!scope) return
    await Promise.all(
      ["my-terminals", "my-terminal-names"].map((what) =>
        cache.invalidateQueries({ queryKey: [scope, what], exact: true }),
      ),
    )
  }

  createEffect(() => {
    const stops = computers().map((item) => item.ctx.sdk.event.on("terminals.changed", () => void again(item.server)))
    onCleanup(() => stops.forEach((stop) => stop()))
  })

  // Asked only while the person's own switch is on.
  const plans = useQueries(() => ({
    queries: computers().map((item) => ({
      queryKey: [item.ctx.sdk.scope, "my-terminals-plans"] as const,
      queryFn: ({ signal }: { signal: AbortSignal }) => item.ctx.sdk.api.experimental.harness.live({ signal }),
      retry: false,
      enabled: input.plans() && item.local,
      refetchInterval: 30_000,
    })),
  }))

  // Said only when the second try failed too: the first comes at once, and a short break of the line is no news.
  const away = createMemo(() => known().filter((item) => !item.up && item.ctx.sdk.connection.attempt() > 1))

  return {
    computers,
    known,
    away,
    entries: createMemo(() =>
      known().flatMap((item, index) =>
        // Until the list is here nobody knows which names already run.
        entriesOf(
          item.server,
          lists[index]?.data?.terminals ?? [],
          (lists[index]?.data && names[index]?.data) ?? [],
          away().includes(item),
        ),
      ),
    ),
    /** The computers whose list has really come. */
    answered: createMemo(
      () =>
        new Set(known().flatMap((item, index) => (item.up && lists[index]?.isSuccess ? [String(item.server)] : []))),
    ),
    loading: createMemo(
      () =>
        known().length === 0 ||
        known().some((item, index) => lists[index]?.isPending !== false && !away().includes(item)),
    ),
    withoutTmux: createMemo(() =>
      known()
        .filter((item, index) => item.up && lists[index]?.data?.tmux === "missing")
        .map((item) => item.name),
    ),
    plans: (server: string) =>
      (input.plans() && plans[computers().findIndex((item) => item.server === server)]?.data?.plans) || NONE,
    api: (server: string): OpenRhoClient["experimental"]["terminals"] | undefined =>
      computers().find((item) => item.server === server)?.ctx.sdk.api.experimental.terminals,
    again,
  }
}

export type TerminalSource = ReturnType<typeof createTerminals>
