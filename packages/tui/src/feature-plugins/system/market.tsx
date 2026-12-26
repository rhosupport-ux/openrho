/** @jsxImportSource @opentui/solid */
import { catalog, serverName } from "@openrho/app/marketplace/catalog"
import { apps, connectPatch, stateOf, type Patch } from "@openrho/app/marketplace/connect-apps"
import {
  addSheet,
  connector,
  families,
  familiesPatch,
  hostedApp,
  kindOf,
  readFamilies,
} from "@openrho/app/marketplace/plugins-model"
import { addPublicSheet, findPublic, fromPublic, type PublicEntry } from "@openrho/app/marketplace/public-list"
import { Plugin } from "@openrho/plugin/tui"
import { openUrl } from "@openrho/util/open"
import { createEffect, createResource, createSignal, onCleanup } from "solid-js"
import { DialogIntegration } from "../../component/dialog-integration"
import { DialogMcp } from "../../component/dialog-mcp"
import { DialogSelect } from "../../ui/dialog-select"
import { errorMessage } from "../../util/error"
import { marketRows, type Pick, type Seen } from "./market-list"

type Opened = {
  url: (url: string) => unknown
  /** The connectors dialog, on this server: it shows how the connecting goes and takes the sign-in. */
  server: (name: string) => void
}

const ask = (server: string) => ({ action: `${server}_*`, resource: "*", effect: "ask" as const })

/** What the settings and the engine say is there now. */
export async function seenNow(context: Plugin.Context) {
  const location = { directory: (context.location ?? context.data.location.default()).directory }
  const documents = (await context.client.config.get({ location })).flatMap((entry) =>
    entry.type === "document" ? [entry] : [],
  )
  const parts = readFamilies(documents)
  const servers = Object.fromEntries(documents.flatMap((entry) => Object.entries(entry.info.mcp?.servers ?? {})))
  const ours = stateOf(connector, servers[connector.server] as { type: string; url?: string } | undefined)

  return {
    servers,
    running: (await context.client.mcp.list({ location })).data,
    // As on the desktop: with no connector of ours in the settings, none of its parts is added.
    added: ours === "off" || ours === "taken" ? [] : parts.added,
    written: parts.written,
  }
}

/** One row was chosen. Every add asks first, in the desktop's own words, and tools ask before they act. */
export async function choose(
  context: Plugin.Context,
  seen: Seen & { written: Seen["added"] },
  found: readonly PublicEntry[],
  pick: Pick,
  open: Opened,
) {
  const confirm = (title: string, message: string) => context.ui.dialog.confirm({ title, message })
  const save = (patch: Patch) => context.client.experimental.config.update(patch)
  const added = (server: string) => {
    context.ui.toast.show({ message: "Added. Sign in here if it asks." })
    open.server(server)
  }

  if (pick.type === "mine") return open.server(pick.server)
  if (pick.type === "page") return void (await open.url(pick.url))

  if (pick.type === "family") {
    const family = families.find((item) => item.id === pick.id)!
    if (seen.added.includes(family)) return open.server(connector.server)
    if (stateOf(connector, seen.servers[connector.server] as never) === "taken")
      return context.ui.toast.show({ message: `Another server of yours is already named ${connector.server}.` })
    if (!(await confirm(`Add ${family.name}?`, `${family.cost} OpenRho asks before it uses it.`))) return
    await save(familiesPatch([...seen.written.filter((item) => item !== family), family]))
    // The engine applies a write a moment after it answers, so a part that is not there yet may only be late.
    for (let tries = 0; !(await seenNow(context)).added.includes(family); tries++) {
      if (tries === 25)
        return context.ui.toast.show({ message: `This project's own settings keep ${family.name} off.` })
      await new Promise((resolve) => setTimeout(resolve, 200))
    }
    return added(connector.server)
  }

  if (pick.type === "app") {
    const app = apps.find((item) => item.server === pick.server)!
    if (stateOf(app, seen.servers[app.server] as never) === "taken")
      return context.ui.toast.show({ message: `Another server of yours is already named ${app.server}.` })
    if (!(await confirm(`Add ${app.name}?`, app.privacy))) return
    await save(connectPatch(app))
    return added(app.server)
  }

  if (pick.type === "public") {
    const entry = found.find((item) => item.id === pick.id)!
    const sheet = addPublicSheet(entry)
    if (!(await confirm(sheet.title, sheet.text))) return
    const server = fromPublic(entry)
    await save({ ...connectPatch(server), permissions: [ask(server.server)] })
    return added(server.server)
  }

  const item = catalog.find((entry) => entry.id === pick.id)!
  const sheet = addSheet(item)
  const kind = kindOf(item)
  if (!(await confirm(sheet.title, kind === "local" ? `${item.line} ${item.setup}` : sheet.text))) return
  if (kind === "steps") return void (await open.url(item.source))
  if (kind === "hosted") {
    await save(connectPatch(hostedApp(item)))
    return added(serverName(item))
  }
  const id = serverName(item)
  await context.client.experimental.config.save({
    entry: {
      kind: "connector",
      id,
      config: { type: "local", command: ["npx", "-y", `${item.package}@${item.version}`] },
    },
  })
  await context.client.experimental.config.update({ permissions: [ask(id)] })
  return added(id)
}

/**
 * What an add leaves to do. A server that needs a sign-in opens it right here, and closes it when done; any other is
 * shown in the server list. The engine starts a new server after the settings are written, so wait until it says.
 */
async function showServer(context: Plugin.Context, name: string) {
  const location = { directory: (context.location ?? context.data.location.default()).directory }
  for (let tries = 0; tries < 60; tries++) {
    const server = (await context.client.mcp.list({ location })).data.find((item) => item.name === name)
    if (server && server.status.status !== "pending") {
      if (server.status.status !== "needs_auth" || !server.integrationID) break
      const integrationID = server.integrationID
      return context.ui.dialog.show(() => (
        <DialogIntegration integrationID={integrationID} autoConnect onConnected={() => context.ui.dialog.clear()} />
      ))
    }
    await new Promise((resolve) => setTimeout(resolve, 500))
  }
  context.ui.dialog.show(() => <DialogMcp initialServer={name} />)
}

function MarketDialog(props: { context: Plugin.Context }) {
  const [query, setQuery] = createSignal("")
  const [asked, setAsked] = createSignal("")
  // The public list is asked once the typing stops.
  createEffect(() => {
    const typed = query()
    const timer = setTimeout(() => setAsked(typed), 300)
    onCleanup(() => clearTimeout(timer))
  })
  // Unread is not the same as nothing added: an add built on an empty reading would turn off what is already on.
  const [seen] = createResource(() =>
    seenNow(props.context).catch((cause) => {
      props.context.ui.toast.show({
        message: `Couldn't read what's already added. ${errorMessage(cause)}`,
        variant: "error",
      })
      return undefined
    }),
  )
  const [found] = createResource(
    () => ({ query: asked() }),
    (input) =>
      findPublic(input.query, undefined, 0)
        .then((answer) => answer?.items)
        .catch(() => undefined),
  )

  const rows = () => marketRows(seen() ?? { servers: {}, running: [], added: [] }, query(), found.latest ?? [])

  return (
    <DialogSelect
      title="Marketplace"
      placeholder="Search connectors"
      options={seen() ? rows() : []}
      skipFilter
      onFilter={setQuery}
      onSelect={(option) => {
        const now = seen()
        if (!now) return
        const list = found.latest ?? []
        props.context.ui.dialog.clear()
        void choose(props.context, now, list, option.value, {
          url: (url) => openUrl(url),
          server: (name) =>
            void showServer(props.context, name).catch((cause) =>
              props.context.ui.toast.show({ message: errorMessage(cause), variant: "error" }),
            ),
        }).catch((cause) => props.context.ui.toast.show({ message: errorMessage(cause), variant: "error" }))
      }}
    />
  )
}

export default Plugin.define({
  id: "openrho.system.market",
  setup(context) {
    context.ui.slot({
      append: "app",
      render() {
        context.keymap.layer(() => ({
          mode: "global",
          commands: [
            {
              id: "market.open",
              title: "Marketplace",
              description: "Connectors to add to your agent",
              group: "System",
              palette: true,
              slash: { name: "market", aliases: ["marketplace"] },
              run() {
                context.ui.dialog.show(() => <MarketDialog context={context} />)
              },
            },
          ],
        }))
        return null
      },
    })
  },
})
