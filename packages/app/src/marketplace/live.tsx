import { ClientError } from "@openrho/client"
import { createEffect, createResource, createSignal, on, onCleanup, onMount } from "solid-js"
import { RHOBEAR } from "@/openrho/account"
import { useIntegrations } from "@/providers/catalog/integrations"
import { useMcpController } from "@/providers/connect/mcp"
import { usePlatform } from "@/runtime/platform/platform"
import { useServerSDK } from "@/runtime/server/client"
import { useData } from "@/runtime/server/current"
import { runtimeConfig, serverName, type Listing } from "./catalog"
import {
  apps,
  CONNECT_WAIT_MS,
  connect,
  connectPatch,
  stateOf,
  type ConnectState,
  type Patch,
  type Server,
} from "./connect-apps"
import { ownership } from "./ownership"
import { addedPublic, findPublic, type Found } from "./public-list"
import { connector, familiesPatch, readFamilies, type Family } from "./plugins-model"
import { createYourApps } from "./your-apps-live"
import { yourApps as everyApp, type AppState, type YourApp } from "./your-apps-model"

const [composio] = apps

/** A server as a settings file holds it; a local one also names the program to run. */
type SavedServer = { type: string; url?: string; command?: string[] }

/** What the page can do with a server connected; without one it only shows what there is. */
export type PluginsRuntime = {
  ready: () => boolean
  error: () => string | undefined
  retry: () => void
  /** Drops a change's error when its page is left; the settings stay as they are. */
  clearError: () => void
  state: (app: Server) => ConnectState
  local: (item: Listing) => ConnectState
  busy: () => string | undefined
  /** The person's own apps, each connected by itself. */
  apps: {
    state: (app: YourApp) => AppState
    connect: (app: YourApp) => void
    reopen: (app: YourApp) => void
    cancel: (app: YourApp) => void
    disconnect: (app: YourApp) => void
    /** Why an app was not connected, in words for the person. */
    error: () => string | undefined
  }
  connect: (app: Server) => Promise<void>
  /** A page of the public list, or nothing while it isn't answering. */
  find: (query: string, category: string | undefined, offset: number) => Promise<Found | undefined>
  added: () => Server[]
  remove: (app: Server) => Promise<void>
  /** Signed in to RHOBEAR on this computer, which our connector then uses. */
  signedIn: () => boolean
  family: (family: Family) => ConnectState
  addFamily: (family: Family) => Promise<void>
  removeFamily: (family: Family) => Promise<void>
  addLocal: (item: Listing) => Promise<void>
  removeLocal: (item: Listing) => Promise<void>
}

/** What the connectors pages do with the server this window is on, seen from `at` (its default folder when omitted). */
export function createPlugins(name: string, at?: () => string | undefined, shown: readonly YourApp[] = everyApp) {
  const sdk = useServerSDK()
  const data = useData()
  const controller = useMcpController(at)
  const integrations = useIntegrations(() => undefined)
  const signedIn = () => !!integrations.list().find((row) => row.id === RHOBEAR)?.connections.length
  const [busy, setBusy] = createSignal<string>()
  const [error, setError] = createSignal<string>()

  const directory = () =>
    sdk.connection.status() === "connected" ? (at?.() ?? data.location.default().directory) : undefined

  const scope = (dir: string) => JSON.stringify([name, dir])

  // The app's own copy of the server list, shared with the rest of the window.
  const list = () => {
    const dir = directory()

    return dir ? data.location.mcp.server.list({ directory: dir }) : undefined
  }

  const [unread, setUnread] = createSignal(false)

  const load = () => {
    const dir = directory()

    if (!dir) return
    setUnread(false)
    void data.location.mcp.server.sync({ directory: dir }).catch(() => setUnread(true))
  }

  createEffect(load)
  createEffect(() => {
    const dir = directory()
    const entries = list()

    if (dir && entries) ownership.observe(scope(dir), [...entries])
  })

  async function saved(dir: string) {
    const documents = await sdk.api.config.get({ location: { directory: dir } })
    const servers = documents.map((entry) => (entry.type === "document" ? entry.info.mcp?.servers : undefined))

    return {
      entries: documents,
      // SAFETY: config.get's documents hold the server configs its schema defines, which is this shape.
      servers: Object.assign({}, ...servers) as Record<string, SavedServer>,
      rules: documents.flatMap((entry) => (entry.type === "document" ? (entry.info.permissions ?? []) : [])),
      families: readFamilies(documents.flatMap((entry) => (entry.type === "document" ? [entry] : []))),
    }
  }

  const [settings, { refetch }] = createResource(directory, async (dir) => {
    try {
      return { ok: true as const, value: await saved(dir) }
    } catch {
      return { ok: false as const }
    }
  })

  // `latest` keeps the buttons as they were while a change is read back, instead of blanking the page.
  const current = () => {
    const result = settings.latest

    return result?.ok ? result.value : undefined
  }

  const found = (server: string) => list()?.find((entry) => entry.name === server)

  /** One change at a time. False when it did not get through: the words for why are in the error. */
  async function change(server: string, work: (dir: string) => Promise<void>) {
    const dir = directory()

    if (!dir || !current() || !list()) return false

    if (busy()) {
      setError("Another change is still being made here. Try again when it is done.")

      return false
    }

    setBusy(server)
    setError(undefined)
    const location = { directory: dir }

    try {
      await work(dir)

      return true
    } catch (cause) {
      // The client's own failures are codes ("UnexpectedStatus: 500"), not words for a person.
      if (cause instanceof ClientError) setError("That didn’t go through. Try again.")
      else setError(cause instanceof Error ? cause.message : "That didn’t work.")

      return false
    } finally {
      data.location.mcp.server.invalidate(location)
      data.location.mcp.resource.invalidate(location)
      await Promise.allSettled([
        data.location.mcp.server.sync(location),
        data.location.mcp.resource.sync(location),
        Promise.resolve(refetch()),
      ])
      setBusy(undefined)
    }
  }

  const owned = (dir: string, server: string) => {
    const entry = found(server)

    return !!entry && ownership.owns(scope(dir), entry)
  }

  /** The settings entry the bundled listing writes, not someone else's under the marketplace's reserved name. */
  const bundled = (item: Listing, server: SavedServer | undefined) => {
    const config = runtimeConfig(item)

    if (!config || !server || server.type !== config.type) return false

    if (config.type === "remote") return server.url === config.url

    return JSON.stringify(server.command) === JSON.stringify(config.command)
  }

  /** How a local connector's runtime status reads on its page. */
  const listed = (server: string): ConnectState => {
    const status = found(server)?.status.status

    return status === "connected" || status === "pending" || status === "failed" ? status : "off"
  }

  const state = (app: Server) => stateOf(app, current()?.servers[app.server], found(app.server)?.status.status)
  // The families that are added: none when the connector is not ours or not there.
  const added = () => (["off", "taken"].includes(state(connector)) ? [] : current()!.families.added)
  const written = () => current()!.families.written

  // A project's settings outrank ours: say so when they undo what was just asked.
  const confirm = async (family: Family, wanted: boolean) => {
    const dir = directory()!
    const read = await saved(dir)

    if (!read.servers[connector.server]) return

    if (read.families.added.includes(family) !== wanted)
      setError(`This project’s own settings keep ${family.name} ${wanted ? "off" : "on"}.`)
  }

  const add = (app: Server, patch: Patch) =>
    change(app.server, async (dir) => {
      const location = { directory: dir }

      const opened = await connect(
        app,
        {
          save: (next) => sdk.api.experimental.config.update(next),
          status: async () =>
            (await sdk.api.mcp.list({ location })).data.find((entry) => entry.name === app.server)?.status.status,
          signIn: async (status) => {
            data.location.mcp.server.invalidate(location)
            await data.location.mcp.server.sync(location)

            return controller.controller().toggle(app.server, true, status)
          },
          wait: () => new Promise((resolve) => setTimeout(resolve, CONNECT_WAIT_MS)),
        },
        patch,
      )

      if (!opened) throw new Error(`${app.name} did not answer. Check your connection and try again.`)
    })

  const remove = (app: Server, patch: Patch) =>
    change(app.server, async (dir) => {
      const location = { directory: dir }
      const integrationID = found(app.server)?.integrationID
      const signIn = integrationID ? await sdk.api.integration.get({ integrationID, location }) : undefined
      // The server goes first: a settings write that fails must not leave it there, signed out.
      await sdk.api.experimental.config.update(patch)

      // A project's settings can keep it defined: then its sign-in must stay too.
      const left = (await saved(dir)).servers[app.server]

      if (left) return

      // Then its sign-in: removing it must not leave a live token behind.
      await Promise.all(
        (signIn?.data?.connections ?? []).flatMap((item) =>
          item.type === "credential" ? [sdk.api.credential.remove({ credentialID: item.id })] : [],
        ),
      )
    })

  // A hosted connector can stand in a project's settings or another global file, not only the one we write: take it
  // out of every file it stands in. Only ours: a person's own connector under the same name stays. Its sign-in goes
  // only once ours is gone from all of them.
  const removeHosted = (app: Server) =>
    change(app.server, async (dir) => {
      const location = { directory: dir }
      const integrationID = found(app.server)?.integrationID
      const signIn = integrationID ? await sdk.api.integration.get({ integrationID, location }) : undefined
      // Ours is the one at our address.
      const ours = (server: SavedServer | undefined) => server?.url === app.url

      const files = (await saved(dir)).entries.filter(
        (entry) => entry.type === "document" && ours(entry.info.mcp?.servers?.[app.server]),
      )

      // One file refusing the write must not stop the others, and must not hide why ours stays.
      for (const path of files.flatMap((entry) => (entry.path ? [entry.path] : [])))
        await sdk.api.experimental.config
          .takeOut({ path, kind: "connector", id: app.server })
          .catch(() => undefined)

      // A file we cannot write still defines it: it was not removed, so say so and keep its sign-in.
      if (ours((await saved(dir)).servers[app.server]))
        throw new Error("This connector is set in a settings file OpenRho cannot change, so it stays.")

      // Then its sign-in: removing it must not leave a live token behind.
      await Promise.all(
        (signIn?.data?.connections ?? []).flatMap((item) =>
          item.type === "credential" ? [sdk.api.credential.remove({ credentialID: item.id })] : [],
        ),
      )
    })

  const platform = usePlatform()
  // Why an app was not connected. It stands beside the apps: the page's own line is far above them, out of sight.
  const [appsError, setAppsError] = createSignal<string>()

  const yourApps = createYourApps({
    apps: shown,
    joined: () => state(composio) === "connected",
    join: async () => {
      if (state(composio) === "taken") {
        setAppsError(`Something else here already uses the name ${composio.name}. Remove it above, then connect.`)

        return false
      }

      await add(composio, connectPatch(composio))
      const failed = error()

      if (!failed) return true
      console.warn(`[your apps] ${failed}`)
      setError(undefined)
      setAppsError(`${composio.name} did not open. Check your internet, then try again.`)

      return false
    },
    ask: async (slugs, start) => {
      const dir = directory()

      if (!dir) return

      return (
        await sdk.api.experimental.mcp.app.connections({
          server: composio.server,
          location: { directory: dir },
          apps: [...slugs],
          start,
        })
      ).data
    },
    open: (url) => platform.openExternal(url),
    note: (app, step) => console.info(`[your apps] ${app}: ${step}`),
  })

  const asking = (work: () => Promise<void>) =>
    void work().catch(() => setAppsError(`${composio.name} didn’t answer. Try again.`))

  const pressed = (work: () => Promise<void>) => {
    setAppsError(undefined)
    asking(work)
  }

  createEffect(
    on(yourApps.connector.joined, (joined) => {
      if (!joined) return
      asking(yourApps.refresh)
      asking(yourApps.joined)
    }),
  )
  onMount(() => {
    const back = () => asking(yourApps.returned)
    window.addEventListener("focus", back)
    onCleanup(() => window.removeEventListener("focus", back))
  })

  const runtime: PluginsRuntime = {
    apps: {
      state: (app) => yourApps.state(app),
      error: appsError,
      connect: (app) => pressed(() => yourApps.connect(app)),
      reopen: (app) => pressed(() => yourApps.reopen(app)),
      cancel: yourApps.cancel,
      disconnect: yourApps.disconnect,
    },
    ready: () => !!current() && !!list(),
    error: () =>
      error() ?? (unread() || settings.latest?.ok === false ? "Couldn’t read what’s already added." : undefined),
    retry: () => {
      setError(undefined)
      load()
      void refetch()
    },
    clearError: () => setError(undefined),
    busy,
    state,
    find: findPublic,
    signedIn,
    added: () => addedPublic(current()?.servers ?? {}, current()?.rules ?? []),
    family: (family) => {
      const server = state(connector)

      if (server === "off" || server === "taken") return server

      return added().includes(family) ? server : "off"
    },
    addFamily: async (family: Family) => {
      // The project's settings can only be blamed for a change that was saved.
      if (await add(connector, familiesPatch([...written().filter((item) => item !== family), family])))
        await confirm(family, true)
    },
    removeFamily: async (family: Family) => {
      const rest = written().filter((item) => item !== family)

      const saved = rest.length
        ? await change(connector.server, () => sdk.api.experimental.config.update(familiesPatch(rest)))
        : await remove(connector, familiesPatch(rest))

      if (saved) await confirm(family, false)
    },
    // A local add is saved with the person's other connectors; a runtime-only one is ours only in this window.
    local: (item) => {
      const dir = directory()
      const server = serverName(item)
      const written = current()?.servers[server]

      // In the settings it is ours when it is the bundled config; a different one under our name is someone else's.
      if (written) return bundled(item, written) ? listed(server) : "taken"

      if (!found(server) || !dir) return "off"

      return owned(dir, server) ? listed(server) : "taken"
    },
    connect: async (app) => {
      await add(app, connectPatch(app))
    },
    remove: async (app) => {
      await removeHosted(app)
    },
    addLocal: async (item: Listing) => {
      await change(serverName(item), async (dir) => {
        const config = runtimeConfig(item)

        if (!config) return
        const server = serverName(item)
        const { disabled: _, ...own } = config
        const written = (await saved(dir)).servers[server]

        // Never overwrite a server the person set up, even under our reserved name.
        if (written && !bundled(item, written)) throw new Error("This name is already in your settings.")

        // Saving the same settings again starts nothing, so one that failed is started here, its own entry untouched.
        if (written && listed(server) === "failed") {
          await sdk.api.experimental.mcp.connect({ server, location: { directory: dir } })

          return
        }

        // Saved where the person's other connectors are, as the Connectors page's own add does: the server starts
        // from the settings, a reload keeps it, and saving lifts the "off" Connectors' Toggle leaves behind.
        await sdk.api.experimental.config.save({ entry: { kind: "connector", id: server, config: own } })
      })
    },
    removeLocal: async (item: Listing) => {
      await change(serverName(item), async (dir) => {
        const server = serverName(item)

        const files = (await saved(dir)).entries.filter(
          (entry) => entry.type === "document" && bundled(item, entry.info.mcp?.servers?.[server]),
        )

        // One file refusing the write must not stop the others, and must not hide why ours stays.
        for (const path of files.flatMap((entry) => (entry.path ? [entry.path] : [])))
          await sdk.api.experimental.config
            .takeOut({ path, kind: "connector", id: server })
            .catch(() => undefined)

        // A file we cannot write still defines it: it was not removed, so say so.
        if (bundled(item, (await saved(dir)).servers[server]))
          throw new Error("This connector is set in a settings file OpenRho cannot change, so it stays.")

        // A runtime-only add from this window has no file: remove it from the running server.
        if (!files.length && owned(dir, server)) {
          await sdk.api.experimental.mcp.remove({ server, location: { directory: dir } })
          ownership.release(scope(dir), server)
        }
      })
    },
  }

  return {
    runtime,
    sdk,
    data,
    controller,
    directory,
    list,
    entries: () => current()?.entries ?? [],
    /** Reads the settings and the connectors again. */
    reload: async () => {
      const dir = directory()

      if (!dir) return
      const location = { directory: dir }
      data.location.mcp.server.invalidate(location)
      data.location.mcp.resource.invalidate(location)
      data.location.config.invalidate(location)
      await Promise.allSettled([
        data.location.mcp.server.sync(location),
        data.location.mcp.resource.sync(location),
        Promise.resolve(refetch()),
      ])
    },
    /** What the settings say of our connector's parts after this one is added or taken off. */
    familyPatch: (family: Family) => familiesPatch([...written().filter((item) => item !== family), family]),
  }
}
