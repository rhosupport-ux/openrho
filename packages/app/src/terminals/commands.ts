import { useNavigate } from "@solidjs/router"
import { useQueries, useQueryClient } from "@tanstack/solid-query"
import { createEffect, createMemo, createSignal, onCleanup } from "solid-js"
import { useT } from "@/openrho/use-t"
import { useLanguage } from "@/runtime/i18n/language"
import { reach } from "@/runtime/server/reach"
import { ServerConnection, useServers } from "@/runtime/server/registry"
import { useGlobal } from "@/runtime/server/runtime"
import { useCommand } from "@/shell/commands/command"

type Asked = { readonly server: string; readonly name: string } | "list"

const [asked, setAsked] = createSignal<Asked>()

/** What somebody asked for from anywhere in the window: a terminal by its short name, or all of them. The page answers it. */
export const askedTerminal = asked

export const answered = () => setAsked(undefined)

export const askList = () => setAsked("list")

/** The page, and every short name, in the app's own search. */
export function registerTerminalCommands() {
  const t = useT()
  const language = useLanguage()
  const command = useCommand()
  const navigate = useNavigate()
  const global = useGlobal()
  const servers = useServers()
  const cache = useQueryClient()

  const computers = createMemo(() =>
    servers.visible.flatMap((conn) => {
      const server = ServerConnection.key(conn)
      const ctx = global.serverCtx(server)

      return ctx && ctx.sdk.connection.status() === "connected" && reach(server).terminal
        ? [{ server, ctx, name: servers.label(conn) }]
        : []
    }),
  )

  const names = useQueries(() => ({
    queries: computers().map((item) => ({
      queryKey: [item.ctx.sdk.scope, "my-terminal-names"] as const,
      queryFn: ({ signal }: { signal: AbortSignal }) => item.ctx.sdk.api.experimental.terminals.names({ signal }),
      // An engine of an older version on another computer does not know them.
      retry: false,
    })),
  }))

  createEffect(() => {
    const stops = computers().map((item) =>
      item.ctx.sdk.event.on("terminals.changed", () => {
        void cache.invalidateQueries({ queryKey: [item.ctx.sdk.scope, "my-terminal-names"], exact: true })
      }),
    )

    onCleanup(() => stops.forEach((stop) => stop()))
  })

  command.register("terminals.names", () => [
    {
      id: "terminals.open",
      title: t("openrho.nav.terminals"),
      category: language.t("command.category.view"),
      onSelect: () => {
        askList()
        navigate("/terminals")
      },
    },
    ...computers().flatMap((item, index) =>
      (names[index]?.data ?? []).map(({ name }) => ({
        id: `terminals.open.${item.server}.${name}`,
        title: name,
        description: computers().length > 1 ? item.name : undefined,
        category: t("openrho.nav.terminals"),
        onSelect: () => {
          setAsked({ server: item.server, name })
          navigate("/terminals")
        },
      })),
    ),
  ])
}
