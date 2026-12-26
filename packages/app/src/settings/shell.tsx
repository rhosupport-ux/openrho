import { useDialog } from "@openrho/ui/context/dialog"
import { createEffect, createMemo, For, on, onCleanup, onMount, Show, Switch, Match, type Accessor } from "solid-js"
import { createStore } from "solid-js/store"
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import { useTabs } from "@/shell/tabs/tabs"
import { useGlobal, useServerCtx } from "@/runtime/server/runtime"
import { ServerConnection } from "@/runtime/server/registry"
import type { LocalProject } from "@/shell/state/layout"
import { DialogServer } from "@/servers/connect/dialog"
import { LocationProvider } from "@/workspaces/location"
import { SettingsGeneral } from "./general/general"
import { SettingsAppearance } from "./appearance/appearance"
import { experimentalSettingsAvailable, SettingsExperimental } from "./experimental/experimental"
import { SettingsKeybinds } from "./keybinds/keybinds"
import { SettingsNotifications } from "./notifications/notifications"
import { SettingsVoice } from "./voice/voice"
import { SettingsProviders } from "./providers/providers"
import { SettingsModels } from "./models/models"
import { SettingsRoles } from "./roles/roles"
import { SettingsSecrets } from "./secrets/secrets"
import { GuardSettings } from "@/openrho/guard/allowed"
import { SettingsServerGeneral, SettingsServerList } from "./servers/servers"
import { SettingsServerSwitcher } from "./servers/switcher"
import { SettingsServerUnavailable } from "./servers/unavailable"
import { useSettingsServers, useSettingsServersLoaded } from "./servers/inventory"
import { serverPagesConnection } from "./servers/machine"
import { SettingsWorkspaces } from "./workspaces/workspaces"
import { SettingsMemoryDisk } from "./memory-disk/memory-disk"
import { useWorkspacesPrefetch } from "./workspaces/queries"
import { SettingsProjects } from "./workspaces/projects"
import { SettingsAbout } from "./about/about"
import { SettingsMeet } from "./meet/meet"
import { SettingsServerDataScope } from "./server-scope"
import { SettingsNavigation, SettingsPanel, type SettingsNavGroup } from "./navigation"
import { SettingsProjectGeneral } from "./workspaces/project"
import { ProjectLanguageServers } from "./workspaces/project-language-servers"
import { useSettings } from "./model"
import { createEnvSecretsEnabled } from "@/secrets/enabled"
import { useSettingsSurface } from "./surface"
import { reach } from "@/runtime/server/reach"
import { settingsViewRedirect } from "./route"
import { pageIcons, pageLabels } from "./pages"
import { PluginSettingsPages } from "@/runtime/plugin/settings-page-view"
import { useOpenRhoFrame } from "@/openrho/frame"
import "@/settings/settings.css"

const rootClientTabs = [
  { value: "general", icon: pageIcons.general, label: "settings.tab.preferences" },
  { value: "appearance", icon: pageIcons.appearance, label: "openrho.look" },
  { value: "notifications", icon: pageIcons.notifications, label: "settings.tab.notifications" },
  { value: "shortcuts", icon: pageIcons.shortcuts, label: "settings.tab.shortcuts" },
  { value: "voice", icon: pageIcons.voice, label: "settings.tab.voice" },
  { value: "memory-disk", icon: pageIcons["memory-disk"], label: "openrho.memoryDisk.title" },
] as const

const serverTabs = [
  { value: "guard", icon: pageIcons.guard, label: "openrho.guard.tab" },
  { value: "providers", icon: pageIcons.providers, label: "settings.providers.title" },
  { value: "models", icon: pageIcons.models, label: "settings.models.title" },
  { value: "roles", icon: pageIcons.roles, label: "settings.roles.title" },
  { value: "secrets", icon: pageIcons.secrets, label: "settings.tab.secrets" },
  { value: "projects", icon: pageIcons.projects, label: "settings.tab.projects" },
  { value: "workspaces", icon: pageIcons.workspaces, label: "settings.tab.workspaces" },
] as const

// The heading of each per-server page, which its unreachable state keeps.
const serverPages = {
  guard: { title: "openrho.guard.tab", description: "openrho.guard.tab.text" },
  providers: { title: "settings.providers.title", description: "settings.providers.description" },
  models: { title: "settings.models.title", description: "settings.models.description" },
  roles: { title: "settings.roles.title", description: "settings.roles.description" },
  secrets: { title: "settings.secrets.title", description: "settings.secrets.description" },
  projects: { title: "settings.projects.title", description: "settings.projects.description" },
  workspaces: { title: "settings.tab.workspaces", description: "settings.workspaces.description" },
} as const

const OPENRHO_FIRST = [
  "general",
  "appearance",
  "voice",
  "notifications",
  "shortcuts",
  "guard",
  "projects",
  "workspaces",
  "secrets",
  "experimental",
  "about",
  "meet",
]

const experimentalTab = [
  { value: "experimental", icon: pageIcons.experimental, label: "settings.tab.experimental" },
] as const

const aboutTab = [
  { value: "about", icon: pageIcons.about, label: "settings.tab.about" },
  { value: "meet", icon: pageIcons.meet, label: "openrho.meet" },
] as const

const nestedProjectTabs = [
  { value: "general", icon: pageIcons.projects, label: "settings.general.section.general" },
  { value: "workspaces", icon: pageIcons.workspaces, label: "settings.tab.workspaces" },
  { value: "languages", icon: pageIcons.languages, label: pageLabels.languages },
] as const

export function SettingsScreen() {
  const surface = useSettingsSurface()
  const dialog = useDialog()
  const servers = useSettingsServers()
  const loaded = useSettingsServersLoaded()
  const global = useGlobal()
  let root: HTMLDivElement | undefined

  onMount(() => {
    root?.focus({ preventScroll: true })
    onCleanup(surface.search.attach(root!))
  })
  createEffect(() => surface.search.sync(surface.view()))
  createEffect(
    on(
      createMemo(() => surface.view().type),
      () =>
        queueMicrotask(() => {
          const target = surface.search.expanded()
            ? root?.querySelector<HTMLInputElement>(".settings-search input")
            : root

          target?.focus({ preventScroll: true })
        }),
      { defer: true },
    ),
  )

  const connection = (key: string) => servers().find((item) => item.key === key)

  const project = (server: ServerConnection.Any, directory: string) =>
    global
      .serverCtx(ServerConnection.key(server))
      ?.projects.list()
      .find((item) => item.worktree === directory)

  const targetServer = createMemo(() => {
    const view = surface.view()

    if (view.type !== "project") return undefined
    const server = connection(view.server)

    return server && serverPagesConnection(server.availability)
  })

  const targetProject = createMemo(() => {
    const view = surface.view()
    const server = targetServer()

    if (view.type !== "project" || !server) return undefined

    return project(server, view.project)
  })

  createEffect(() => {
    const next = settingsViewRedirect({
      view: surface.view(),
      loaded: loaded(),
      servers: servers().map((item) => ({ key: item.key, availability: item.availability.status })),
    })

    if (next) surface.replace(next)
  })

  return (
    <div
      ref={root}
      data-testid="settings-screen"
      data-focus-scope
      class="settings-screen"
      tabIndex={-1}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || event.defaultPrevented || dialog.active) return
        event.preventDefault()
        surface.search.escape()
      }}
    >
      <Switch>
        <Match when={surface.view().type === "root"}>
          <RootSettings />
        </Match>
        <Match when={surface.view().type === "project"}>
          <Show when={targetServer()} keyed>
            {(server) => (
              <Show when={targetProject()}>{(project) => <ProjectSettings server={server} project={project()} />}</Show>
            )}
          </Show>
        </Match>
      </Switch>
    </div>
  )
}

function RootSettings() {
  const language = useLanguage()
  const platform = usePlatform()
  const dialog = useDialog()
  const settings = useSettings()
  const surface = useSettingsSurface()
  const inventory = useSettingsServers()
  const openrho = useOpenRhoFrame()

  const [state, setState] = createStore<{ worktreeFilterReset: number; modelProvider: string | undefined }>({
    worktreeFilterReset: 0,
    modelProvider: undefined,
  })

  const multiple = createMemo(() => inventory().length > 1)

  // The selected server while its pages can load; an unreachable one shows its pages' unavailable state instead.
  const reachable = createMemo(() => {
    const entry = surface.server()

    return entry && serverPagesConnection(entry.availability)
  })

  const prefetchWorkspaces = useWorkspacesPrefetch(reachable)
  const activeDirectory = useSettingsDirectory(reachable)
  const reachableCtx = useServerCtx(reachable)
  const envSecrets = createEnvSecretsEnabled(() => reachableCtx()?.data)
  createEffect(() => {
    const view = surface.view()

    if (view.type !== "root") return

    if (view.tab === "experimental" && !experimentalSettingsAvailable) surface.open("general")

    if (view.tab === "roles" && !settings.general.modelRoles()) surface.open("models")

    // Wait for the server's flags, so a cold link to Secrets does not bounce while they load.
    if (view.tab === "secrets" && reachableCtx()?.data.location.flags.list() !== undefined && !envSecrets())
      surface.open("general")
  })

  const selectServer = (server: ServerConnection.Any) => surface.selectServer(ServerConnection.key(server))

  const addServer = () => void dialog.push(() => <DialogServer mode="add" onSave={selectServer} />)

  const pluginTabs = (include: (page: { id: string; group?: "about" }) => boolean) =>
    surface.plugins
      .pages()
      .filter((item) => include(item.value))
      .map((item) => ({ value: item.value.id, icon: item.value.icon ?? "extensions", label: item.value.title }))

  const visibleServerTabs = createMemo(() =>
    serverTabs.filter(
      (item) =>
        // A computer opened through the account's door keeps no settings here: its pages would read refused routes.
        reach(surface.server()?.key ?? "").settings &&
        (item.value !== "roles" || settings.general.modelRoles()) &&
        (item.value !== "secrets" || envSecrets()),
    ),
  )

  // OpenRho's own order, words only: what a person sets first, then the parts that also stand on pages of their own.
  const openrhoGroups = (groups: SettingsNavGroup[]): SettingsNavGroup[] => {
    const items = groups.flatMap((group) => group.items).map((item) => ({ ...item, icon: undefined }))
    const first = OPENRHO_FIRST.flatMap((value) => items.filter((item) => item.value === value))

    return [{ items: first }, { items: items.filter((item) => !first.includes(item)) }]
  }

  const groups = createMemo<SettingsNavGroup[]>(() => {
    const all: SettingsNavGroup[] = [
      {
        items: rootClientTabs.flatMap((item) =>
          item.value !== "voice" || (platform.platform === "desktop" && platform.voice)
            ? [{ ...item, label: language.t(item.label) }]
            : [],
        ),
      },
      {
        items: [
          ...visibleServerTabs().map((item) => ({
            ...item,
            label: language.t(item.label),
            onPrefetch: item.value === "workspaces" ? prefetchWorkspaces : undefined,
          })),
          {
            value: "servers",
            icon: pageIcons.servers,
            label: language.t(multiple() ? "settings.tab.servers" : pageLabels.servers),
          },
          // Pairing is a built-in plugin page, but it belongs with Servers rather than with other plugins' pages.
          ...pluginTabs((page) => page.id === "pairing"),
        ],
      },
      { items: pluginTabs((page) => !page.group && page.id !== "pairing") },
      {
        items: [
          ...pluginTabs((page) => page.group === "about"),
          ...(experimentalSettingsAvailable
            ? experimentalTab.map((item) => ({ ...item, label: language.t(item.label) }))
            : []),
          ...aboutTab.map((item) => ({ ...item, label: language.t(item.label) })),
        ],
      },
    ]

    return (openrho() ? openrhoGroups(all) : all).filter((group) => group.items.length > 0)
  })

  const change = (value: string) => {
    if (value === "workspaces") setState("worktreeFilterReset", (current) => current + 1)
    surface.select(value)
  }

  return (
    <SettingsNavigation
      value={surface.view().tab}
      groups={groups()}
      backLabel={language.t("settings.backToApp")}
      hideBack={platform.settingsWindow}
      onBack={() => surface.close()}
      onChange={change}
    >
      <SettingsPanel value="general">
        <SettingsGeneral />
      </SettingsPanel>
      <SettingsPanel value="appearance">
        <SettingsAppearance />
      </SettingsPanel>
      <SettingsPanel value="notifications">
        <SettingsNotifications />
      </SettingsPanel>
      <SettingsPanel value="shortcuts">
        <SettingsKeybinds active={surface.view().tab === "shortcuts"} />
      </SettingsPanel>
      <SettingsPanel value="voice">
        <SettingsVoice />
      </SettingsPanel>
      {/* The page asks an engine, so it stands on the server Settings has selected, like that server's own pages. */}
      <SettingsPanel value="memory-disk">
        <Show
          when={reachable()}
          keyed
          fallback={
            <Show when={surface.server()}>
              {(entry) => (
                <SettingsServerUnavailable
                  entry={entry()}
                  title={language.t("openrho.memoryDisk.title")}
                  description={language.t("openrho.memoryDisk.lead")}
                  headerAction={<SettingsServerSwitcher />}
                  onManage={() => surface.openServers(entry().key)}
                  onServerChange={selectServer}
                />
              )}
            </Show>
          }
        >
          {(server) => (
            <SettingsServerDataScope server={server}>
              <SettingsMemoryDisk />
            </SettingsServerDataScope>
          )}
        </Show>
      </SettingsPanel>
      <PluginSettingsPages />
      <SettingsPanel value="experimental">
        <SettingsExperimental />
      </SettingsPanel>
      <SettingsPanel value="about" class="settings-about">
        <SettingsAbout active={surface.view().tab === "about"} />
      </SettingsPanel>
      <SettingsPanel value="meet">
        <SettingsMeet />
      </SettingsPanel>
      <Show
        when={reachable()}
        keyed
        fallback={
          <Show when={surface.server()}>
            {(entry) => (
              <For each={visibleServerTabs()}>
                {(item) => (
                  <SettingsPanel value={item.value}>
                    <SettingsServerUnavailable
                      entry={entry()}
                      title={language.t(serverPages[item.value].title)}
                      description={language.t(serverPages[item.value].description)}
                      headerAction={<SettingsServerSwitcher />}
                      onManage={() => surface.openServers(entry().key)}
                      onServerChange={selectServer}
                    />
                  </SettingsPanel>
                )}
              </For>
            )}
          </Show>
        }
      >
        {(server) => (
          <SettingsServerDataScope server={server}>
            <SettingsPanel value="providers">
              <SettingsProviders
                directory={undefined}
                headerAction={<SettingsServerSwitcher />}
                onSelectProvider={(providerID) => {
                  setState("modelProvider", providerID)
                  surface.select("models")
                }}
              />
            </SettingsPanel>
            <SettingsPanel value="models">
              <SettingsModels
                active={surface.view().tab === "models"}
                directory={activeDirectory()}
                showTitleModel={!settings.general.modelRoles()}
                provider={state.modelProvider}
                headerAction={<SettingsServerSwitcher />}
                onConsumeTarget={() => setState("modelProvider", undefined)}
              />
            </SettingsPanel>
            <Show when={settings.general.modelRoles()}>
              <SettingsPanel value="roles">
                <SettingsRoles directory={activeDirectory()} headerAction={<SettingsServerSwitcher />} />
              </SettingsPanel>
            </Show>
            <SettingsPanel value="guard">
              <GuardSettings headerAction={<SettingsServerSwitcher />} />
            </SettingsPanel>
            <SettingsPanel value="secrets">
              <SettingsSecrets headerAction={<SettingsServerSwitcher />} />
            </SettingsPanel>
            <SettingsPanel value="projects">
              <SettingsProjects
                server={server}
                active={surface.view().tab === "projects"}
                headerAction={<SettingsServerSwitcher />}
                onOpenProject={(project) =>
                  surface.openProject({
                    server: ServerConnection.key(server),
                    project: project.worktree,
                  })
                }
              />
            </SettingsPanel>
            <SettingsPanel value="workspaces">
              <SettingsWorkspaces
                activeDirectory={activeDirectory()}
                resetProjectFilter={() => state.worktreeFilterReset}
                headerAction={<SettingsServerSwitcher />}
              />
            </SettingsPanel>
          </SettingsServerDataScope>
        )}
      </Show>
      <SettingsPanel value="servers">
        <Show
          when={multiple() ? undefined : inventory()[0]}
          fallback={
            <SettingsServerList
              servers={inventory()}
              selected={surface.server()?.key}
              onAddServer={addServer}
              onServerChange={selectServer}
            />
          }
        >
          {(entry) => <SettingsServerGeneral entry={entry()} onAddServer={addServer} />}
        </Show>
      </SettingsPanel>
    </SettingsNavigation>
  )
}

function ProjectSettings(props: { server: ServerConnection.Any; project: LocalProject }) {
  const language = useLanguage()
  const surface = useSettingsSurface()
  const activeDirectory = useSettingsDirectory(() => props.server)

  const prefetchWorkspaces = useWorkspacesPrefetch(
    () => props.server,
    () => props.project.id,
  )

  const groups: SettingsNavGroup[] = [
    {
      items: nestedProjectTabs.map((item) => ({
        ...item,
        label: language.t(item.label),
        onPrefetch: item.value === "workspaces" ? prefetchWorkspaces : undefined,
      })),
    },
  ]

  return (
    <SettingsServerDataScope server={props.server} directory={props.project.worktree}>
      <LocationProvider directory={props.project.worktree}>
        <SettingsNavigation
          value={surface.view().tab}
          groups={groups}
          backLabel={language.t("settings.backToProjects")}
          onBack={() => surface.back()}
          onChange={(value) => surface.select(value)}
        >
          <SettingsPanel value="general">
            <SettingsProjectGeneral
              server={props.server}
              project={props.project}
              onOpenServer={() => surface.openServers(ServerConnection.key(props.server))}
            />
          </SettingsPanel>
          <SettingsPanel value="workspaces">
            <SettingsWorkspaces projectID={props.project.id} activeDirectory={activeDirectory()} />
          </SettingsPanel>
          <SettingsPanel value="languages">
            <ProjectLanguageServers />
          </SettingsPanel>
        </SettingsNavigation>
      </LocationProvider>
    </SettingsServerDataScope>
  )
}

function useSettingsDirectory(server: Accessor<ServerConnection.Any | undefined>) {
  const surface = useSettingsSurface()
  const tabs = useTabs()
  const serverCtx = useServerCtx(server)

  return createMemo(() => {
    const current = server()

    if (!current) return undefined
    const key = ServerConnection.key(current)
    const route = surface.route()

    if (route.type === "session" && route.server === key)
      return serverCtx()?.data.session.get(route.sessionId)?.location.directory

    if (route.type !== "draft") return undefined
    const draft = tabs.store.find((item) => item.type === "draft" && item.draftID === route.draftID)

    return draft?.type === "draft" && draft.server === key ? draft.directory : undefined
  })
}
