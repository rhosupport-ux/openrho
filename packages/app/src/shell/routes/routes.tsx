import { Route, useLocation, useParams } from "@solidjs/router"
import { createMemo, lazy, Show, Suspense, type ParentProps } from "solid-js"
import { AutomationSourceProvider } from "@/automations/source"
import { KeepComputerAwake } from "@/shell/keep-awake"
import { JobSourceProvider } from "@/jobs/source"
import { QuestionSourceProvider } from "@/openrho/questions/source"
import { Home } from "@/home/route"
import { ServerProvider } from "@/runtime/server/current"
import { useGlobal } from "@/runtime/server/runtime"
import { ServerConnection, useServers } from "@/runtime/server/registry"
import { canUseServer, isServerUnauthorized } from "@/runtime/server/health-machine"
import { SessionPanelFrame, SessionRouteFrame } from "@/session/session-frame"
import { ServerSignedOutPanel } from "@/session/server-unavailable-panel"
import { sessionKeyOpen } from "@/shell/state/helpers"
import { LayoutProvider } from "@/shell/state/layout"
import { SettingsSurfaceProvider } from "@/settings/surface"
import Shell from "@/shell/shell"
import { useTabs } from "@/shell/tabs/tabs"
import { requireServerKey } from "./session"
import { PluginAttachment } from "@/runtime/plugin/root"
import { DisconnectedChat } from "@/servers/marketplace/disconnected"
import { registerServerMarketplace } from "@/servers/marketplace/command"
import { DeferredChat } from "@/shell/loading-fallback"

export const File = lazy(() => import("@openrho/session-ui/file").then((module) => ({ default: module.File })))

const loadSessionRoute = () => Promise.all([import("@/session/route"), File.preload()]).then(([module]) => module)

const DraftRoute = lazy(() => import("@/new-session/route").then((module) => ({ default: module.DraftRoute })))

const SettingsScreen = lazy(() => import("@/settings/shell").then((module) => ({ default: module.SettingsScreen })))

const AutomationsScreen = lazy(() =>
  import("@/automations/route").then((module) => ({ default: module.AutomationsScreen })),
)

const TerminalsScreen = lazy(() => import("@/terminals/route").then((module) => ({ default: module.TerminalsScreen })))

// The dev server and Beta only. Both are fixed at build time, so other builds, prod included, drop the import and never
// contain the lab, its pages or knobs. Beta loads it as its own chunk, only when /components opens.
const Lab =
  import.meta.env.DEV || import.meta.env.VITE_OPENRHO_CHANNEL === "beta" ? lazy(() => import("@/lab/lab")) : undefined

const TargetSessionRouteContent = lazy(() =>
  loadSessionRoute().then((module) => ({ default: module.TargetSessionRouteContent })),
)

export function preloadRoute(url: string) {
  const pathname = url.split(/[?#]/, 1)[0]

  if (pathname === "/new-session") return DraftRoute.preload().then(() => undefined)

  if (pathname === "/settings") return SettingsScreen.preload().then(() => undefined)

  if (pathname === "/automations") return AutomationsScreen.preload().then(() => undefined)

  if (pathname === "/terminals") return TerminalsScreen.preload().then(() => undefined)

  if (/^\/server\/[^/]+\/session\/[^/]+$/.test(pathname))
    return TargetSessionRouteContent.preload().then(() => undefined)

  return Promise.resolve()
}

export function AppRoutes() {
  return (
    <Route component={AppLayout}>
      <Route path="/" component={Home} />
      <Route path="/automations" component={AutomationsScreen} />
      <Route path="/terminals" component={TerminalsScreen} />
      <Route path="/settings" component={SettingsScreen} />
      <Route
        path="/server/:serverKey/session/:id"
        component={() => (
          <SessionRouteFrame>
            <Suspense
              fallback={
                <div class="flex min-h-0 flex-1 px-[var(--shell-inline-inset,8px)] pb-[var(--shell-bottom-inset,8px)] pt-[var(--shell-top-inset,8px)]">
                  <SessionPanelFrame raised>
                    <DeferredChat />
                  </SessionPanelFrame>
                </div>
              }
            >
              <TargetServerRoute>
                <TargetSessionRouteContent />
              </TargetServerRoute>
            </Suspense>
          </SessionRouteFrame>
        )}
      />
      <Route path="/new-session" component={DraftRoute} />
      {Lab && <Route path="/components" component={Lab} />}
    </Route>
  )
}

function TargetServerRoute(props: ParentProps) {
  const params = useParams<{ serverKey: string }>()
  const global = useGlobal()

  const connection = createMemo(() =>
    global.servers.list().find((item) => ServerConnection.key(item) === requireServerKey(params.serverKey)),
  )

  return (
    <Show when={connection()} keyed>
      {(connection) => (
        <ServerProvider
          conn={connection}
          signedOut={
            <div class="flex min-h-0 flex-1 px-[var(--shell-inline-inset,8px)] pb-[var(--shell-bottom-inset,8px)] pt-[var(--shell-top-inset,8px)]">
              <SessionPanelFrame raised>
                <ServerSignedOutPanel conn={connection} />
              </SessionPanelFrame>
            </div>
          }
        >
          {props.children}
        </ServerProvider>
      )}
    </Show>
  )
}

function AppLayout(props: ParentProps) {
  const servers = useServers()
  const global = useGlobal()
  const tabs = useTabs()

  const location = useLocation()
  registerServerMarketplace()

  // Offer the same address when the saved engine needs to be signed in again.
  const signedOut = () => {
    const only = servers.list.length === 1 ? servers.list[0] : undefined

    if (only?.type !== "http") return

    return isServerUnauthorized(global.servers.health[ServerConnection.key(only)]) ? only : undefined
  }

  const disconnected = () => {
    const noEngine = !servers.list.some((conn) => canUseServer(global.servers.health[ServerConnection.key(conn)]))

    if (!noEngine) return false

    if (location.pathname === "/" || location.pathname === "/new-session") return true

    // A cached session can remain readable when its saved engine drops. A deep link without a saved engine
    // has no session view to resume.
    return !servers.list.length && location.pathname.startsWith("/server/")
  }

  // The layout keeps the side tabs of a limited number of sessions, and of every session open in a shell tab. It is
  // told which those are once the saved shell tabs have loaded.
  const open = () => (tabs.restoreReady() ? (key: string) => sessionKeyOpen(key, tabs.store, servers.scope) : undefined)

  return (
    <LayoutProvider open={open}>
      <SettingsSurfaceProvider>
        <PluginAttachment>
          <AutomationSourceProvider>
            <KeepComputerAwake />
            <JobSourceProvider>
              <QuestionSourceProvider>
                <Shell>
                  <Show when={!disconnected()} fallback={<DisconnectedChat server={signedOut()} />}>
                    {props.children}
                  </Show>
                </Shell>
              </QuestionSourceProvider>
            </JobSourceProvider>
          </AutomationSourceProvider>
        </PluginAttachment>
      </SettingsSurfaceProvider>
    </LayoutProvider>
  )
}
