import { ScrollView } from "@openrho/ui/scroll-view"
import { inOrbBar } from "@/runtime/orb-bar"
import { createMediaQuery } from "@solid-primitives/media"
import { useNavigate, useSearchParams } from "@solidjs/router"
import { createEffect, createMemo, onMount, Show } from "solid-js"
import { useOpenRhoFrame } from "@/openrho/frame"
import { newChatDraft, useChatSide } from "@/openrho/chat-side"
import { homeStart, startFolder } from "@/openrho/home-start"
import { usePlatform } from "@/runtime/platform/platform"
import { isServerFailed } from "@/runtime/server/health-machine"
import { useGlobal } from "@/runtime/server/runtime"
import { useTabs } from "@/shell/tabs/tabs"
import { useLayout } from "@/shell/state/layout"
import { useSettings } from "@/settings/model"
import { useProjectNavigation } from "@/shell/project-navigation"
import { createProviderTip, ProviderTip } from "@/providers/connect/tip"
import { ServerProvider } from "@/runtime/server/current"
import { ServerConnection, useServers } from "@/runtime/server/registry"
import { ProjectLanding } from "./projects/landing"
import { createHomeController } from "./model"
import { HomeHarnessBanner } from "./harness-banner"
import { createHomeProjectsController } from "./projects/controller"
import { HomeUtilityNav } from "./projects/view"
import { HomeProjects } from "./projects/region"
import { createHomeScrollController } from "./scroll"
import { createHomeSessionSearchController } from "./sessions/search"
import { createHomeSessionsController } from "./sessions/controller"
import { HomeSessions } from "./sessions/region"

export function Home() {
  const settings = useSettings()

  const projectNavigation = useProjectNavigation()
  const start = createStart()

  return (
    <Show when={settings.ready() && start().show === "home"}>
      <Show when={projectNavigation()} fallback={<HomeOverview />}>
        <ProjectLanding />
      </Show>
    </Show>
  )
}

/** Opens the new chat when the start address is one; says whether the project list shows instead. */
function createStart() {
  const [search] = useSearchParams<{ chats?: string }>()
  const openrho = useOpenRhoFrame()
  const side = useChatSide()
  const platform = usePlatform()
  const layout = useLayout()
  const servers = useServers()
  const global = useGlobal()
  const tabs = useTabs()

  const server = createMemo(() => {
    const picked = layout.home.selection().server

    return servers.visible.find((item) => ServerConnection.key(item) === picked) ?? servers.visible[0]
  })

  const start = createMemo(() => {
    const conn = server()
    const key = conn && ServerConnection.key(conn)
    const ctx = key && global.serverCtx(key)
    const connected = !!ctx && ctx.sdk.connection.status() === "connected"

    return homeStart({
      // The orb's bar is narrow and always starts in a chat with no folder.
      frame: inOrbBar || openrho(),
      all: search.chats === "all",
      ready: tabs.ready() && tabs.recentReady() && layout.ready() && servers.hydrated() && (!openrho() || side.known()),
      loading:
        !!key &&
        !isServerFailed(global.servers.health[key]) &&
        !(connected && ctx.sync.project.ready() && servers.projects.forServer(key).legacy() === undefined),
      desktop: platform.platform === "desktop",
      project: ctx ? startFolder(ctx.projects, layout.home.selection().directory) : undefined,
      fallback: connected ? ctx.data.location.info()?.directory : undefined,
      side: inOrbBar ? "chat" : openrho() ? side.side() : "code",
    })
  })

  createEffect(() => {
    const next = start()
    const conn = server()

    if (next.show !== "chat" || !conn) return
    void tabs.startChat(
      newChatDraft(inOrbBar ? "chat" : openrho() ? side.side() : "code", ServerConnection.key(conn), next.directory),
    )
  })

  return start
}

function HomeOverview() {
  const layout = useLayout()
  const settings = useSettings()
  const home = createHomeController()
  const navigate = useNavigate()

  const projects = createHomeProjectsController(home, {
    automations: { open: () => navigate("/automations") },
  })

  const sessions = createHomeSessionsController(home)
  const search = createHomeSessionSearchController(home, sessions, settings.appearance.homeSearch)

  onMount(() => {
    // Without a search dialog, Home's search field starts focused.
    if (layout.home.searchFocus.take() || settings.appearance.homeSearch()) search.query.focus()
  })

  return (
    <HomeView
      projects={projects}
      sessions={sessions}
      search={search}
      searchInline={settings.appearance.homeSearch()}
      // The sidebar already lists sessions in side tabs, List and Sessions, so Home drops its project column and picks
      // the project from the search field instead. Top tabs have no sidebar and keep Home's column.
      projectScope={settings.appearance.homeSearch() && settings.appearance.tabLayout() === "vertical"}
      providerTip
    />
  )
}

export function HomeView(props: {
  projects: ReturnType<typeof createHomeProjectsController>
  sessions: ReturnType<typeof createHomeSessionsController>
  search: ReturnType<typeof createHomeSessionSearchController>
  /** The navigation prototype's project picker, at the end of the search field in place of the projects column. */
  projectScope?: boolean
  /** Search filters the list in place rather than opening a results panel. */
  searchInline?: boolean
  providerTip?: boolean
}) {
  const mobile = createMediaQuery("(max-width: 767px)")
  // Between md and lg the projects column has no room beside the sessions, so the picker moves into the search field.
  const tablet = createMediaQuery("(min-width: 768px) and (max-width: 1023px)")
  const scoped = () => props.projectScope || tablet()

  const scroll = createHomeScrollController(props.search.result.groups)

  return (
    <div
      data-slot="home-panel"
      class={`
        mx-[var(--shell-inline-inset,8px)] mb-[var(--shell-bottom-inset,8px)] mt-[var(--shell-top-inset,8px)] flex min-h-0 flex-1 flex-col self-stretch overflow-hidden rounded-[10px]
        bg-v2-background-bg-base shadow-[var(--v2-elevation-raised)]
      `}
    >
      <Show when={mobile() && !props.projectScope}>
        <div class="relative z-40 -mb-3 shrink-0 px-3 pt-3">
          <HomeProjects projects={props.projects} scroll={scroll} dropdown />
        </div>
      </Show>
      <div class="relative flex min-h-0 flex-1 flex-col">
        <ScrollView
          class="isolate min-h-0 flex-1 [container-type:size]"
          thumbContainer={scroll.viewport.thumbTrack()}
          thumbHoverTarget={scroll.viewport.hoverTarget()}
          viewportRef={scroll.viewport.setViewport}
          onScroll={(event) => scroll.viewport.update(event.currentTarget.scrollTop)}
        >
          <div
            class={
              scoped()
                ? "mx-auto grid min-h-full w-full max-w-[768px] grid-rows-[minmax(0,1fr)] px-3 lg:px-6"
                : `
            mx-auto grid min-h-full w-full max-w-[1056px] grid-rows-[auto_minmax(0,1fr)] gap-4 px-3
            max-md:grid-rows-[minmax(0,1fr)] lg:grid-cols-[256px_minmax(0,720px)] lg:grid-rows-1 lg:gap-8 lg:px-6
          `
            }
          >
            <Show when={!mobile() && !scoped()}>
              <HomeProjects projects={props.projects} scroll={scroll} />
            </Show>
            <div class="flex min-h-0 min-w-0 flex-col">
              <HomeHarnessOffer />
              <HomeSessions
                sessions={props.sessions}
                search={props.search}
                scroll={scroll}
                searchScope={
                  scoped() ? (
                    <HomeProjects
                      projects={props.projects}
                      dropdown
                      scope
                      // A pick from the column clears the search by pressing outside it, but this picker is inside the
                      // field. Inline search filters the list in place, so the query carries over to the new project.
                      onPick={props.searchInline ? undefined : props.search.query.close}
                    />
                  ) : undefined
                }
                searchInline={props.searchInline}
              />
            </div>
          </div>
        </ScrollView>
        <Show when={props.providerTip}>
          <HomeProviderTip />
        </Show>
      </div>
      <div class="hidden shrink-0 px-3 py-2 md:block lg:hidden" classList={{ "!hidden": props.projectScope }}>
        <HomeUtilityNav
          class="flex"
          onOpenSettings={props.projects.utility.settings}
          onOpenHelp={props.projects.utility.help}
          automations={props.projects.utility.automations}
          language={props.projects.copy.language}
        />
      </div>
    </div>
  )
}

// Home sits outside any server's context, so the tip reads the current server's default Location.
function HomeProviderTip() {
  const servers = useServers()
  const server = createMemo(() => servers.list.find(servers.current))

  return (
    <Show when={server()} keyed>
      {(conn) => (
        <ServerProvider conn={conn}>
          <HomeProviderTipContent />
        </ServerProvider>
      )}
    </Show>
  )
}

// The same for the harness import offer: it belongs to the machine the server runs on.
function HomeHarnessOffer() {
  const servers = useServers()
  const server = createMemo(() => servers.list.find(servers.current))

  return (
    <Show when={server()} keyed>
      {(conn) => (
        <ServerProvider conn={conn}>
          <HomeHarnessBanner />
        </ServerProvider>
      )}
    </Show>
  )
}

function HomeProviderTipContent() {
  const tip = createProviderTip(() => undefined)

  return (
    <>
      <div
        aria-hidden="true"
        data-visible={tip.visible()}
        class="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-v2-background-bg-base from-40% to-transparent opacity-0 transition-opacity duration-[250ms] ease-[cubic-bezier(0.215,0.61,0.355,1)] data-[visible=true]:opacity-100 motion-reduce:transition-none"
      />
      <ProviderTip tip={tip} />
    </>
  )
}
