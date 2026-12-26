import type { QuestionListRow } from "@openrho/client/promise"
import { createSimpleContext } from "@openrho/ui/context"
import { useQueries, useQueryClient } from "@tanstack/solid-query"
import { createEffect, createMemo, createSignal, onCleanup, useContext } from "solid-js"
import { COMPUTERS } from "@/runtime/server/reach"
import { ServerConnection, useServers } from "@/runtime/server/registry"
import { useGlobal } from "@/runtime/server/runtime"
import { inOrder } from "./model"

/**
 * The questions of every computer this window is joined to. Each one keeps its own list; one that does not know them,
 * an older OpenRho for example, adds none.
 */
const QuestionSource = createSimpleContext({
  name: "QuestionSource",
  init: () => {
    const global = useGlobal()
    const servers = useServers()
    const cache = useQueryClient()
    const [shown, setShown] = createSignal(false)

    const connections = createMemo(() =>
      servers.visible.flatMap((conn) => {
        const server = ServerConnection.key(conn)
        const ctx = global.serverCtx(server)

        return ctx ? [{ conn, server, ctx }] : []
      }),
    )

    // The done ones are only read for the page: with the years there are many.
    const read = (done: boolean) =>
      useQueries(() => ({
        queries: connections().map((item) => ({
          queryKey: [item.ctx.sdk.scope, "questions", done] as const,
          queryFn: ({ signal }: { signal: AbortSignal }) =>
            item.ctx.sdk.api.question.list(done ? { done } : undefined, { signal }),
          select: (rows: QuestionListRow[]) => () => rows,
          retry: false,
          // What was read stays while the line is down: a half-written answer must not go with it.
          enabled: item.ctx.sdk.connection.status() === "connected" && (!done || shown()),
          // A computer behind the account's door does not say when its list changed.
          refetchInterval: (query: { state: { status: string } }) => {
            if (!item.server.startsWith(COMPUTERS) || query.state.status === "error") return false

            return shown() ? 10_000 : 60_000
          },
        })),
      }))

    const waiting = read(false)
    const all = read(true)

    const refresh = () =>
      Promise.all(connections().map((item) => cache.invalidateQueries({ queryKey: [item.ctx.sdk.scope, "questions"] })))

    createEffect(() => {
      const stops = connections().map((item) =>
        item.ctx.sdk.event.on("question.updated", () => {
          void cache.invalidateQueries({ queryKey: [item.ctx.sdk.scope, "questions"] })
        }),
      )

      onCleanup(() => stops.forEach((stop) => stop()))
    })

    const entries = createMemo(() =>
      inOrder(
        connections().flatMap((item, index) =>
          ((shown() ? all[index]?.data?.() : undefined) ?? waiting[index]?.data?.() ?? []).map((row) => ({
            ...item,
            row,
            key: `${item.server}\0${row.id}`,
          })),
        ),
      ),
    )

    const here = () => connections().findIndex((item) => servers.current(item.conn))

    return {
      entries,
      /** How many computers' lists stand in it. */
      computers: () => waiting.filter((query) => query.data).length,
      /** The computer the person's own questions are kept on. */
      here: () => connections()[here()],
      loading: () => waiting[here()]?.isPending ?? true,
      failed: () => waiting[here()]?.isError ?? false,
      setShown,
      refresh,
    }
  },
})

export const QuestionSourceProvider = QuestionSource.provider

export const useQuestionSource = QuestionSource.use

/** Undefined where a story or a test draws the bar without it. */
export const useOptionalQuestionSource = () => useContext(QuestionSource.context)

export type QuestionEntry = ReturnType<ReturnType<typeof useQuestionSource>["entries"]>["waiting"][number]
