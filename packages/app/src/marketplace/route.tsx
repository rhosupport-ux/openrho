import { A } from "@solidjs/router"
import { createMemo, createResource, createSignal, For, Show } from "solid-js"
import { Button } from "@opencode/ui/button"
import { Icon } from "@opencode/ui/icon"
import { Switch } from "@opencode/ui/switch"
import { TextInput } from "@opencode/ui/text-input"
import { ServerProvider, useData } from "@/runtime/server/current"
import { useServerSDK } from "@/runtime/server/client"
import { ServerConnection, serverName as connectionName, useServers } from "@/runtime/server/registry"
import { useGlobal } from "@/runtime/server/runtime"
import { ExternalLink } from "@/runtime/platform/external-link"
import { catalog, categories, configSnippet, filterCatalog, hostedIntegrationID, runtimeConfig, serverName, type Category, type Listing } from "./catalog"
import { ownership } from "./ownership"
import "./marketplace.css"

type RuntimeStatus = "connected" | "pending" | "disabled" | "failed" | "needs_auth"
type Action = "add" | "remove" | "on" | "off"
type Runtime = {
  target: () => string
  ready: () => boolean
  error: () => string | undefined
  status: (item: Listing) => RuntimeStatus | undefined
  configured: (item: Listing) => boolean
  taken: (item: Listing) => boolean
  busy: () => boolean
  act: (item: Listing, action: Action) => Promise<void>
  retry: () => void
}

export function MarketplaceScreen() {
  const servers = useServers()
  const global = useGlobal()
  const current = createMemo(() => servers.list.find(servers.current))
  const available = createMemo(() => {
    const conn = current()
    return conn && global.serverCtx(ServerConnection.key(conn)) ? conn : undefined
  })

  return (
    <Show when={available()} keyed fallback={<MarketplaceView />}>
      {(conn) => (
        <ServerProvider conn={conn} signedOut={<MarketplaceView />}>
          <ConnectedMarketplace target={connectionName(conn)} scope={ServerConnection.key(conn)} />
        </ServerProvider>
      )}
    </Show>
  )
}

function ConnectedMarketplace(props: { target: string; scope: string }) {
  const sdk = useServerSDK()
  const data = useData()
  const [busy, setBusy] = createSignal(false)
  const [error, setError] = createSignal<string>()
  const directory = () => sdk.connection.status() === "connected" ? data.location.default().directory : undefined
  const scope = (dir: string) => JSON.stringify([props.scope, dir])

  async function inventory(dir: string) {
    const location = { directory: dir }
    const [result, documents, hosted] = await Promise.all([sdk.api.mcp.list({ location }), sdk.api.config.get({ location }), hostedIDs])
    ownership.observe(scope(dir), result.data)
    return {
      servers: result.data,
      hosted,
      configured: new Set(documents.flatMap((entry) => entry.type === "document" ? Object.keys(entry.info.mcp?.servers ?? {}) : [])),
    }
  }

  const [snapshot, { refetch }] = createResource(directory, async (dir) => {
    try {
      return { ok: true as const, value: await inventory(dir) }
    } catch {
      return { ok: false as const }
    }
  })
  const current = () => {
    const result = snapshot()
    return result?.ok ? result.value : undefined
  }
  const ready = () => !!directory() && !snapshot.loading && !!current()
  const entry = (item: Listing) => current()?.servers.find((entry) => entry.name === serverName(item))
  const owned = (item: Listing) => {
    const found = entry(item)
    const dir = directory()
    return !!found && !!dir && ownership.owns(scope(dir), found, current()?.hosted.get(serverName(item)))
  }
  // A same-named entry Marketplace did not add is not the pinned package: no status, no controls.
  const status = (item: Listing) => owned(item) ? entry(item)?.status.status : undefined
  const taken = (item: Listing) => !!entry(item) && !owned(item)
  const configured = (item: Listing) => current()?.configured.has(serverName(item)) ?? false

  const act = async (item: Listing, action: Action) => {
    const dir = directory()
    const config = runtimeConfig(item)
    if (!dir || !config || !ready() || busy()) return
    setBusy(true)
    setError(undefined)
    const location = { directory: dir }
    const server = serverName(item)
    try {
      // Do not overwrite or remove a user's configured server, even if it has our reserved name.
      const fresh = await inventory(dir)
      if (fresh.configured.has(server)) throw new Error("This name is already in your configuration. Manage it in Extensions.")
      const existing = fresh.servers.find((entry) => entry.name === server)
      if (action === "add") {
        if (existing) throw new Error("This name is used by another server. Manage it in Extensions.")
        await sdk.api.experimental.mcp.add({ server, location, config })
        ownership.claim(scope(dir), server)
      } else {
        if (!existing) throw new Error("This server is no longer present. Refresh the Marketplace.")
        if (!ownership.owns(scope(dir), existing, fresh.hosted.get(server))) throw new Error("This name is used by another server, not the pinned package. Manage it in Extensions.")
        if (action === "remove") {
          await sdk.api.experimental.mcp.remove({ server, location })
          ownership.release(scope(dir), server)
        }
        if (action === "on") await sdk.api.experimental.mcp.connect({ server, location })
        if (action === "off") await sdk.api.experimental.mcp.disconnect({ server, location })
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The runtime request failed.")
    } finally {
      data.location.mcp.server.invalidate(location)
      data.location.mcp.resource.invalidate(location)
      await Promise.allSettled([data.location.mcp.server.sync(location), data.location.mcp.resource.sync(location), Promise.resolve(refetch())])
      setBusy(false)
    }
  }

  return <MarketplaceView runtime={{
    target: () => props.target,
    ready,
    error: () => error() ?? (snapshot()?.ok === false ? "Could not load the server's extensions." : undefined),
    status,
    configured,
    taken,
    busy,
    act,
    retry: () => { setError(undefined); void refetch() },
  }} />
}

// The credential ID the runtime will give each hosted listing's entry, so Marketplace can recognise its own.
const hostedIDs = Promise.all(catalog.map(async (item) => [serverName(item), await hostedIntegrationID(item)] as const)).then(
  (pairs) => new Map(pairs.filter((pair): pair is readonly [string, string] => !!pair[1])),
)

export function MarketplaceView(props: { runtime?: Runtime }) {
  const [query, setQuery] = createSignal("")
  const [category, setCategory] = createSignal<Category>("All")
  const [selected, setSelected] = createSignal<Listing>()
  const filtered = createMemo(() => filterCatalog(query(), category()))
  const label = (item: Listing) => {
    if (!runtimeConfig(item)) return "Manual setup"
    if (props.runtime?.configured(item)) return "In configuration"
    if (props.runtime?.taken(item)) return "Name in use"
    const status = props.runtime?.status(item)
    if (status === "disabled") return "Off"
    if (status === "connected") return "On"
    if (status === "pending") return "Connecting"
    if (status === "failed") return "Connection failed"
    if (status === "needs_auth") return "Sign-in required"
    return "Runtime setup"
  }

  return (
    <main class="marketplace" data-testid="marketplace-screen">
      <div class="marketplace-inner">
        <header class="marketplace-header">
          <div>
            <A href="/" class="marketplace-link">Home</A>
            <h1>Marketplace</h1>
            <p>Find open-source tools and official hosted connectors that extend your OpenRho harness.</p>
          </div>
          <A href="/settings" class="marketplace-link">Manage extensions</A>
        </header>
        <div class="marketplace-notice">
          <strong>{props.runtime?.target() || "Browse catalog"}</strong>
          <p>Runtime additions are temporary. Review the source and pinned version before enabling third-party code. Permanent installation is manual.</p>
          <Show when={!props.runtime?.ready()}>
            <p>Connect an OpenRho server to use runtime controls. You can browse without a connection.</p>
          </Show>
          <Show when={props.runtime?.error()}>
            <p role="alert">{props.runtime?.error()}</p>
            <Button size="small" variant="neutral" disabled={props.runtime?.busy()} onClick={() => props.runtime?.retry()}>Refresh</Button>
          </Show>
        </div>
        <Show when={selected()} keyed fallback={
          <>
            <TextInput type="search" class="w-full" value={query()} onInput={(event) => setQuery(event.currentTarget.value)} placeholder="Search tools, authors or capabilities" aria-label="Search Marketplace" leadingIcon={<Icon name="magnifying-glass" />} />
            <nav class="marketplace-categories" aria-label="Marketplace categories">
              <For each={categories}>{(item) =>
                <button type="button" class="marketplace-category" aria-pressed={category() === item} onClick={() => setCategory(item)}>{item}</button>
              }</For>
            </nav>
            <div class="marketplace-count" role="status">{filtered().length} {filtered().length === 1 ? "listing" : "listings"}</div>
            <Show when={filtered().length > 0} fallback={
              <section class="marketplace-empty"><h2>No matching tools</h2><p>Try a different search or category.</p><Button variant="neutral" onClick={() => { setQuery(""); setCategory("All") }}>Clear filters</Button></section>
            }>
              <div class="marketplace-grid">
                <For each={filtered()}>{(item) =>
                  <article class="marketplace-card">
                    <div class="marketplace-tags"><span>{item.category}</span><span>{label(item)}</span></div>
                    <h2>{item.name}</h2>
                    <p>{item.author} · {item.license}</p>
                    <p class="marketplace-description">{item.description}</p>
                    <p class="marketplace-version">{item.url ? `Hosted by ${item.author}` : `Pinned: ${item.version}`}</p>
                    <div class="marketplace-actions">
                      <ExternalLink href={item.source} class="marketplace-link">{item.url ? "Documentation" : "Source repository"}</ExternalLink>
                      <Button size="small" variant="neutral" onClick={() => setSelected(item)}>Details</Button>
                    </div>
                  </article>
                }</For>
              </div>
            </Show>
          </>
        }>
          {(item) =>
            <section class="marketplace-detail" aria-label={item.name + " details"}>
              <Button size="small" variant="ghost-muted" onClick={() => setSelected(undefined)}>Back to catalog</Button>
              <div class="marketplace-card">
                <div class="marketplace-tags"><span>{item.category}</span><span>{label(item)}</span></div>
                <h2>{item.name}</h2>
                <p>{item.description}</p>
                <dl class="marketplace-meta">
                  <div><dt>Author</dt><dd>{item.author}</dd></div>
                  <div><dt>Licence</dt><dd>{item.license}</dd></div>
                  <Show when={item.url} fallback={<>
                    <div><dt>Pinned version</dt><dd>{item.version}</dd></div>
                    <div><dt>Source</dt><dd><ExternalLink href={item.source} class="marketplace-link">View pinned repository</ExternalLink></dd></div>
                  </>}>
                    {(url) => <>
                      <div><dt>Endpoint</dt><dd>{url()}</dd></div>
                      <div><dt>Source</dt><dd><ExternalLink href={item.source} class="marketplace-link">View {item.author}'s documentation</ExternalLink></dd></div>
                    </>}
                  </Show>
                </dl>
                <h3>Setup</h3>
                <p>{item.setup}</p>
                <Show when={configSnippet(item)} fallback={<p>Automatic add, removal and on/off controls are not available for this listing. Use the upstream setup instructions.</p>}>
                  {(snippet) => <>
                    <p>{item.url
                      ? `Add creates a disabled runtime entry on the server above. Turning it on connects to ${item.author}'s hosted server, which asks you to sign in. Remove disconnects it for this runtime.`
                      : "Add creates a disabled runtime entry on the server above. Turning it on runs the pinned third-party package with that server's permissions. Remove stops it for this runtime; it does not uninstall files."}</p>
                    <div class="marketplace-actions">
                      <Show when={props.runtime?.status(item)} fallback={
                        <Button variant="neutral" disabled={!props.runtime?.ready() || props.runtime?.busy() || props.runtime?.configured(item) || props.runtime?.taken(item)} onClick={() => void props.runtime?.act(item, "add")}>Add</Button>
                      }>
                        {(status) => <>
                          <Switch checked={status() !== "disabled"} disabled={!props.runtime?.ready() || props.runtime?.busy() || props.runtime?.configured(item) || status() === "pending"} onChange={(enabled) => void props.runtime?.act(item, enabled ? "on" : "off")}>
                            {status() === "disabled" ? "Off" : "On / Off"}
                          </Switch>
                          <Button variant="danger" disabled={!props.runtime?.ready() || props.runtime?.busy() || props.runtime?.configured(item)} onClick={() => void props.runtime?.act(item, "remove")}>Remove</Button>
                        </>}
                      </Show>
                    </div>
                    <Show when={props.runtime?.configured(item)}><p>This name is already in your configuration. Manage it from Extensions.</p></Show>
                    <Show when={!props.runtime?.configured(item) && props.runtime?.taken(item)}><p>Another server already uses this name. It is not the pinned package, so Marketplace leaves it alone. Manage it from Extensions.</p></Show>
                    <h3>Permanent configuration</h3>
                    <p>Merge this disabled entry into your existing configuration if you want it to survive restarts. Marketplace does not write the file.</p>
                    <pre class="marketplace-code">{snippet()}</pre>
                  </>}
                </Show>
              </div>
            </section>
          }
        </Show>
      </div>
    </main>
  )
}
