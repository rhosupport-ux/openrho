import type { JobInfo, PersistentPtyInfo } from "@openrho/client/promise"
import { createSimpleContext } from "@openrho/ui/context"
import { useQueries, useQueryClient } from "@tanstack/solid-query"
import { createEffect, createMemo, on, useContext } from "solid-js"
import { onCleanup } from "solid-js"
import { createStore } from "solid-js/store"
import { createJobNames } from "@/jobs/names"
import { ServerConnection, useServers } from "@/runtime/server/registry"
import { reach } from "@/runtime/server/reach"
import { useGlobal } from "@/runtime/server/runtime"

export const JobSource = createSimpleContext({
  name: "JobSource",
  init: () => {
    const global = useGlobal()
    const servers = useServers()
    const cache = useQueryClient()
    const names = createJobNames()

    const [state, setState] = createStore<{
      shown: boolean
      focus?: { server: string; sessionID: string }
    }>({ shown: false })

    const connections = createMemo(() =>
      servers.visible.flatMap((conn) => {
        const server = ServerConnection.key(conn)
        const ctx = global.serverCtx(server)

        // A computer opened through the account's door refuses its jobs and terminals; it shows neither.
        return ctx && ctx.sdk.connection.status() === "connected" && reach(server).shells ? [{ server, ctx }] : []
      }),
    )

    const queries = useQueries(() => ({
      queries: connections().map((item) => ({
        queryKey: [item.ctx.sdk.scope, "jobs"] as const,
        queryFn: ({ signal }: { signal: AbortSignal }) => item.ctx.sdk.api.experimental.job.list(undefined, { signal }),
        select: (rows: JobInfo[]) => () => rows,
        retry: false,
        refetchInterval: (query: { state: { data?: JobInfo[] } }) =>
          state.shown || query.state.data?.some((row) => row.status === "running")
            ? 1_000
            : query.state.data?.length
              ? 30_000
              : false,
      })),
    }))

    const terminalQueries = useQueries(() => ({
      queries: connections().map((item) => ({
        queryKey: [item.ctx.sdk.scope, "terminals"] as const,
        queryFn: ({ signal }: { signal: AbortSignal }) => item.ctx.sdk.api.experimental.persistentPty.all({ signal }),
        select: (rows: PersistentPtyInfo[]) => () => rows,
        retry: false,
        // An engine of an older version on another machine does not know it: then there is nothing to show.
        enabled: state.shown,
        refetchInterval: 2_000,
      })),
    }))

    createEffect(() => {
      const stops = connections().map((item) =>
        item.ctx.sdk.event.on("experimental.job.updated", () => {
          void cache.invalidateQueries({ queryKey: [item.ctx.sdk.scope, "jobs"], exact: true })
        }),
      )

      onCleanup(() => stops.forEach((stop) => stop()))
    })

    const entries = createMemo(() =>
      connections()
        .flatMap((item, index) => {
          const query = queries[index]

          if (!query?.isSuccess) return []

          return (query.data?.() ?? []).map((row) => ({ ...item, row, key: `${item.server}\0${row.id}` }))
        })
        .toSorted((a, b) => b.row.time.started - a.row.time.started),
    )

    const terminals = createMemo(() =>
      connections().flatMap((item, index) =>
        (terminalQueries[index]?.data?.() ?? [])
          .filter((row) => row.status === "running")
          .map((row) => ({ ...item, row, key: `${item.server}\0${row.id}` })),
      ),
    )

    // A name lives while its job is listed; one no list has carried for 30 days goes with the job it named. Only a
    // list that really loaded may drop a name: a list still loading is not a list that no longer has the job.
    const listed = createMemo(() => queries.length > 0 && queries.every((query) => query.isSuccess))

    createEffect(
      on([entries, listed], ([list, ready]) => {
        if (ready) names.keep(list)
      }),
    )

    const inSession = (server: string, sessionID: string) => {
      const ctx = connections().find((item) => item.server === server)?.ctx
      const ids = new Set([sessionID])

      const include = (id: string) => {
        for (const session of ctx?.data.session.list() ?? []) {
          if (session.parentID !== id || ids.has(session.id)) continue
          ids.add(session.id)
          include(session.id)
        }
      }

      include(sessionID)

      return (entry: { server: string; row: { sessionID: string } }) =>
        entry.server === server && ids.has(entry.row.sessionID)
    }

    const visible = createMemo(() => {
      const focus = state.focus

      return focus ? entries().filter(inSession(focus.server, focus.sessionID)) : entries()
    })

    return {
      entries,
      names,
      visible,
      terminals: createMemo(() => {
        const focus = state.focus

        return focus ? terminals().filter(inSession(focus.server, focus.sessionID)) : terminals()
      }),
      running: createMemo(() => visible().filter((entry) => entry.row.status === "running")),
      doneToday: createMemo(() => {
        const start = new Date().setHours(0, 0, 0, 0)

        return visible().filter(
          (entry) =>
            entry.row.status !== "running" &&
            entry.row.time.completed !== undefined &&
            entry.row.time.completed >= start,
        )
      }),
      focus: () => state.focus,
      countFor: (server: string, sessionID: string) =>
        entries()
          .filter(inSession(server, sessionID))
          .filter((entry) => entry.row.status === "running").length,
      /** The helpers still at work for this chat, and for the helpers it called. */
      helpersFor: (server: string, sessionID: string) =>
        entries()
          .filter(inSession(server, sessionID))
          .filter((entry) => entry.row.status === "running" && entry.row.kind === "subagent").length,
      showAll: () => setState("focus", undefined),
      showSession: (server: string, sessionID: string) => setState("focus", { server, sessionID }),
      setShown: (shown: boolean) => setState("shown", shown),
      loading: () => queries.some((query) => query.isPending),
      failed: () => queries.some((query) => query.isError),
      refresh: () =>
        Promise.all(
          connections().flatMap((item) =>
            ["jobs", "terminals"].map((name) =>
              cache.invalidateQueries({ queryKey: [item.ctx.sdk.scope, name], exact: true }),
            ),
          ),
        ),
    }
  },
})

export const JobSourceProvider = JobSource.provider

export const useJobSource = JobSource.use

export const useOptionalJobSource = () => useContext(JobSource.context)

export type JobEntry = ReturnType<ReturnType<typeof useJobSource>["entries"]>[number]

export type TerminalEntry = ReturnType<ReturnType<typeof useJobSource>["terminals"]>[number]
