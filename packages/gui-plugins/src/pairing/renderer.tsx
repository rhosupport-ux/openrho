import { lazy, onCleanup, Suspense } from "solid-js"
import { Command, SettingsPage, type Plugin } from "@openrho/plugin/gui"
import { onIdle } from "@openrho/plugin/gui/builtin"
import { Pairing } from "./contract"
import type definition from "./index"

/** What the app's Pair a Phone place asks this page for. The way through the RHOBEAR account is the app's own. */
const PLACES = {
  "pair-tailscale": "tailscale",
  "pair-address": "address",
} as const

const setup: Plugin.Setup<typeof definition> = (ctx) => {
  if (!ctx.desktop) return
  const layout = ctx.layout
  const servers = ctx.servers
  const pairing = ctx.use(Pairing)
  const Page = lazy(() => import("./page"))
  const stored = ctx.stores.address

  const address = {
    get value() {
      return stored.value.url ?? undefined
    },
    set: (url: string | undefined) => stored.set({ url: url ?? null }),
  }

  // Settings rows are small; load them while idle so settings opens without a blank row.
  onCleanup(onIdle(() => void Page.preload()))

  // The desktop's own server. Its ref is already authenticated in this window, so codes need no main process.
  const local = () =>
    servers
      .list()
      .map((id) => servers.get(id))
      .find((server) => server?.builtin)

  ctx.add(SettingsPage, {
    id: "pairing",
    icon: ctx.icons.pair,
    get title() {
      return ctx.t("title")
    },
    get entries() {
      const pairingEntry = { id: "pairing", title: ctx.t("title"), keywords: "pair device qr phone remote" }

      // The display setting exists only while pairing's main side answers.
      if (pairing().status !== "active") return [pairingEntry]

      return [
        pairingEntry,
        {
          id: "settings-keep-screen-active",
          title: ctx.t("screenActive.title"),
          description: ctx.t("screenActive.description"),
          keywords: "display sleep awake local",
        },
      ]
    },
    render: (view) => (
      <Suspense>
        <Page
          server={local}
          pairing={pairing}
          address={address}
          pair={view.target === "pair-tailscale" || view.target === "pair-address" ? PLACES[view.target] : undefined}
        />
      </Suspense>
    ),
  })

  ctx.add(Command, () => ({
    id: "open",
    title: ctx.t("command.title"),
    group: ctx.t("command.category.server"),
    run: () => layout.settings("pair"),
  }))
}

export default setup
