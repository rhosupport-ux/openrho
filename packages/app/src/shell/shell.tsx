import { Title } from "@solidjs/meta"
import { createEffect, createMemo, createSignal, on, Show, Suspense, type ParentProps } from "solid-js"
import { createStore } from "solid-js/store"
import { createMediaQuery } from "@solid-primitives/media"
import { ResizeHandle } from "@openrho/ui/resize-handle"
import { useDialog } from "@openrho/ui/context/dialog"
import { prefersReducedMotion } from "@openrho/ui/motion"
import { Titlebar } from "@/shell/titlebar/titlebar"
import { useTitlebarItems } from "@/runtime/plugin/titlebar-items"
import { usePlatform } from "@/runtime/platform/platform"
import { ToastRegion } from "@/shell/notifications/toast"
import { createTipToasts } from "@/tips/model"
import { useDeepLinks } from "@/shell/deep-links/deep-links"
import { UploadToastHost } from "@/composer/attachments/uploads"
import { useSettingsSurface } from "@/settings/surface"
import { useSettingsCommand } from "@/settings/command"
import { useSettings } from "@/settings/model"
import { PluginServerCover } from "@/runtime/plugin/server-shell"
import { PluginSlot } from "@/runtime/plugin/render"
import { COMMAND_SEARCH_ID, useCommand } from "@/shell/commands/command"
import { useLanguage } from "@/runtime/i18n/language"
import {
  CollapsedSidebarToggle,
  collapsedSidebarToggleEnd,
  measureSidebarToggles,
  paintCollapsedSlots,
} from "@/shell/sidebar-toggle"
import { createPanelMotion, guardClosingFocus, panelOpacity, setPanelResizing } from "@/shell/panel-motion"
import { createSidebarPeek } from "@/shell/sidebar-peek"
import { windowDragEnabled } from "@/session/header/drag-area"
import { useLayout } from "@/shell/state/layout"
import { useTheme } from "@openrho/ui/theme/context"
import { useGlobal } from "@/runtime/server/runtime"
import { WINDOWS_CONTROLS_WIDTH, windowControls } from "@/openrho/window-controls"
import { OpenRhoSidebar } from "@/openrho/sidebar"
import { OpenRhoUpdating, useOpenRhoUpdate } from "@/openrho/update"
import { AutoClearFolderCopies } from "@/settings/memory-disk/auto-clear"
import { askedPlace } from "@/openrho/go"
import { registerTerminalCommands } from "@/terminals/commands"
import { askedSettingsPage } from "@/openrho/settings-door"
import { OpenRhoPanel } from "@/openrho/panels"
import { OpenSkill, UsedSkills } from "@/openrho/skills/used"
import { UserMessageNote } from "@openrho/session-ui/message"
import type { Panel } from "@/openrho/panel-model"
import "@/openrho/steps"
import "@/openrho/credit-card"
import { createDrawer, DrawerButton } from "@/openrho/drawer"
import { OpenRhoChatTools, OpenRhoChatTop, OpenRhoFrame } from "@/openrho/frame"
import { whileFrame } from "@/openrho/frame-scope"
import { useChatSide } from "@/openrho/chat-side"
import { sideOf } from "@/openrho/chat-side-model"
import { useTabs } from "@/shell/tabs/tabs"
import { createSessionInbox } from "@/shell/titlebar/inbox-model"
import { DeferredLoading } from "@/shell/loading-fallback"

type SidebarPose = { closed: number; peek: number | undefined }

export const sidebarToggleCommand = { id: "sidebar.toggle", keybind: "mod+shift+b" }

export default function Layout(props: ParentProps) {
  const platform = usePlatform()

  if (platform.settingsWindow) return <SettingsWindowShell>{props.children}</SettingsWindowShell>

  return <MainShell>{props.children}</MainShell>
}

const settingsMacTitlebarHeight = 42

const settingsWindowsTitlebarHeight = 44

const settingsMinTitlebarZoom = 0.25

function SettingsWindowShell(props: ParentProps) {
  // The same Settings as in the main window, at every width: OpenRho's words, page order and type.
  const openrho = () => true
  const platform = usePlatform()
  const command = useCommand()
  const language = useLanguage()

  const mac = createMemo(() => platform.platform === "desktop" && platform.os === "macos")
  // Linux draws its window controls as Windows does.
  const windows = createMemo(
    () => platform.platform === "desktop" && (platform.os === "windows" || platform.os === "linux"),
  )
  const customTitlebar = createMemo(() => windowDragEnabled(platform))
  const zoom = () => platform.webviewZoom?.() ?? 1
  const titlebarZoom = () => (windows() ? Math.max(zoom(), settingsMinTitlebarZoom) : zoom())
  const windowsControlsWidth = () => `${WINDOWS_CONTROLS_WIDTH / Math.max(titlebarZoom(), 1)}px`

  createEffect(() => {
    if (!mac()) return
    void platform.setTrafficLightsPosition?.({ x: 14, y: 14 })
  })

  command.register("settings-window", () => [
    {
      id: "settings.window.close",
      title: language.t("desktop.menu.closeWindow"),
      category: language.t("command.category.settings"),
      keybind: "mod+w",
      hidden: true,
      onSelect: () => {
        if (platform.platform === "desktop") {
          void platform.runDesktopMenuAction?.("window.close")

          return
        }

        window.close()
      },
    },
  ])

  return (
    <div
      data-slot="settings-window-shell"
      class="relative bg-v2-background-bg-deep flex-1 min-h-0 min-w-0 flex flex-col select-none [&_input]:select-text [&_textarea]:select-text [&_[contenteditable]]:select-text"
      style={{
        "--shell-inline-inset": "8px",
        "--shell-top-inset": customTitlebar() ? "0px" : "8px",
        "--shell-bottom-inset": "8px",
      }}
    >
      <Title>{`${language.t("sidebar.settings")} · OpenRho`}</Title>
      <Show when={customTitlebar()}>
        <header
          data-slot="settings-window-titlebar"
          class="shrink-0 relative flex items-center bg-v2-background-bg-deep select-none"
          classList={{
            "justify-center px-24": mac(),
            "justify-start ps-3.5": windows(),
          }}
          style={{
            height: mac() ? `${settingsMacTitlebarHeight / zoom()}px` : undefined,
            "min-height": windows()
              ? `env(titlebar-area-height, ${settingsWindowsTitlebarHeight / Math.min(titlebarZoom(), 1)}px)`
              : undefined,
            width: windows() ? `env(titlebar-area-width, calc(100vw - ${windowsControlsWidth()}))` : undefined,
            "max-width": windows() ? `env(titlebar-area-width, calc(100vw - ${windowsControlsWidth()}))` : undefined,
            "margin-right": windows() ? "auto" : undefined,
          }}
          data-tauri-drag-region
        >
          <span class="pointer-events-none truncate text-[13px] font-medium leading-[var(--line-height-compact)] text-v2-text-text-muted">
            {language.t("sidebar.settings")}
          </span>
        </header>
      </Show>
      <main
        class="flex-1 min-h-0 min-w-0 overflow-x-hidden flex flex-col items-start contain-content"
        classList={{ "rb-app": openrho() }}
      >
        <OpenRhoFrame.Provider value={openrho}>
          <PluginServerCover>
            <Suspense fallback={<DeferredLoading />}>{props.children}</Suspense>
          </PluginServerCover>
        </OpenRhoFrame.Provider>
      </main>
      <ToastRegion />
    </div>
  )
}

// The settings the frame's links and account button open. OpenRho's titlebar registered it with its settings button,
// which the frame hides; a route that registers its own still takes over while it is mounted.
function FrameSettingsCommand() {
  useSettingsCommand()

  return null
}

function MainShell(props: ParentProps) {
  const platform = usePlatform()
  const settings = useSettingsSurface()
  const preferences = useSettings()
  const command = useCommand()
  const language = useLanguage()
  const dialog = useDialog()
  const layout = useLayout()
  const mobile = createMediaQuery("(max-width: 767px)")
  const global = useGlobal()

  createTipToasts()

  useDeepLinks()

  const [state, setState] = createStore<{
    tabsMount: HTMLElement | undefined
    tabsAside: HTMLElement | undefined
    tabsPanel: HTMLElement | undefined
  }>({
    tabsMount: undefined,
    tabsAside: undefined,
    tabsPanel: undefined,
  })

  // A layout chosen before OpenRho's frame came must not leave its spaces and keys behind.
  const tabLayout = () => (openrho() ? "horizontal" : preferences.appearance.tabLayout())
  const verticalTabs = () => tabLayout() !== "horizontal" && !mobile()
  const theme = useTheme()
  // OpenRho's frame at every width; in a phone-width window its side bar is a drawer.
  const openrho = () => true
  const drawer = createDrawer(mobile)
  const mac = () => platform.platform === "desktop" && platform.os === "macos"
  // The chats OpenRho's sidebar and strip read. Made only while the frame shows; the frame replaces the titlebar's
  // tabs, so it is then the window's only inbox.
  const inbox = whileFrame(openrho, () => createSessionInbox({ archived: true }))
  const side = useChatSide()
  const tabs = useTabs()

  // The switch follows the chat on screen: opening one of the other side from anywhere (search, a notice) turns it.
  createEffect(() => {
    if (!openrho()) return
    const route = layout.route()

    if (route.type === "draft") {
      const draft = tabs.store.find((tab) => tab.type === "draft" && tab.draftID === route.draftID)

      if (draft?.type === "draft") side.follow(draft.chat ? "chat" : "code")

      return
    }

    if (route.type !== "session") return

    // The chat's own agent says its side, so an old chat opened from search turns the switch too.
    const agent = global.serverCtx(route.server)?.data.session.get(route.sessionId)?.agent

    if (agent) side.follow(sideOf(agent), { server: route.server, sessionId: route.sessionId })
  })
  const update = useOpenRhoUpdate()
  // The frame hides the titlebar, so what add-ons put there shows in the sidebar.
  const titlebarItems = useTitlebarItems()
  const [panel, setPanel] = createSignal<Panel>()
  const panelVisible = () => openrho() && !!panel()

  const closePanel = () => {
    drawer.close()
    setPanel(undefined)
  }

  // A skill named under a message opens on the Skills page; any other way in starts at the list.
  const [skill, setSkill] = createSignal<string>()
  // Choosing the place that is open starts it again, at its list.
  const [visit, setVisit] = createSignal(0)

  const navigate = (to: Panel) => {
    setSkill(undefined)
    setVisit((count) => count + 1)
    drawer.close()
    setPanel(to)
  }

  createEffect(on(askedPlace, (asked) => asked && openrho() && navigate(asked.panel), { defer: true }))
  // A link in a chat that names a page of Settings opens it, as a place of the left bar opens.
  createEffect(on(askedSettingsPage, (view) => view && settings.replace(view), { defer: true }))

  const openSkill = () =>
    openrho()
      ? (id: string) => {
          setSkill(id)
          setPanel("skills")
        }
      : undefined

  createEffect(on([() => layout.route(), settings.requests], closePanel, { defer: true }))
  createEffect(() => {
    if (!openrho()) closePanel()
  })

  const [chatTools, setChatTools] = createSignal<HTMLElement>()

  const sessionID = () => {
    const route = layout.route()

    return route.type === "session" ? route.sessionId : undefined
  }

  const organizedSidebar = () => tabLayout() === "vertical" && preferences.general.sidebarOrganize() !== "list"

  const toggleSidebar = () => preferences.appearance.setSidebarOpen(!preferences.appearance.sidebarOpen())

  // How far closed the docked sidebar is, and how far in its peek has it, undefined while it isn't peeking.
  const sidebar: SidebarPose = {
    closed: preferences.appearance.sidebarOpen() ? 0 : 1,
    peek: undefined,
  }

  let peekSurface: HTMLDivElement | undefined
  let peekAction: HTMLElement | null | undefined

  // The docked sidebar and its peek are one sidebar, shown as far in as whichever has it further.
  const sidebarHidden = () => (sidebar.peek === undefined ? sidebar.closed : Math.min(sidebar.closed, 1 - sidebar.peek))

  // A peek slides the contents in its own box, where docking slides them by sizing the aside. Reduced motion fades
  // them in place instead.
  const paintSidebarContents = () => {
    const mount = state.tabsMount

    if (!mount) return
    const peeking = sidebar.peek !== undefined
    const hidden = sidebarHidden()
    const fade = peeking && prefersReducedMotion()
    const rtl = document.documentElement.dir === "rtl"
    const shift = peeking && !fade && hidden > 0 ? `translateX(${(rtl ? 100 : -100) * hidden}%)` : ""
    const opacity = fade ? (hidden === 0 ? "" : `${1 - hidden}`) : panelOpacity(hidden)
    mount.style.opacity = opacity
    mount.style.transform = shift

    if (peekSurface) {
      // Lifted while it floats, and settling as a dock lands. It fades with the contents, so its hairline and shadow,
      // which reach past its end edge, leave with them rather than lingering at the window's edge.
      peekSurface.style.opacity = peeking ? `${sidebar.closed * Number(opacity || 1)}` : ""
      peekSurface.style.transform = shift
    }

    // Step the header action past the floating toggle until a dock carries the toggle to the header's end.
    if (peeking && peekAction === undefined)
      peekAction = mount.querySelector<HTMLElement>('[data-slot="sidebar-header"][data-has-action] > :first-child')

    if (peekAction)
      peekAction.style.transform = peeking
        ? `translateX(calc(${(rtl ? -1 : 1) * sidebar.closed} * (${collapsedSidebarToggleEnd}px - var(--sidebar-inset-start))))`
        : ""

    if (!peeking) peekAction = undefined
  }

  const sidebarMotion = createPanelMotion({
    open: preferences.appearance.sidebarOpen,
    // The aside's real width moves main's edge with the sidebar's; its contents keep their width, pinned to that edge.
    paint: (closed) => {
      sidebar.closed = closed
      const aside = state.tabsAside

      if (aside) aside.style.width = `${layout.tabsSidebar.width() * (1 - closed)}px`

      // Dims the contents, background included, as they leave and brightens them as they arrive.
      paintSidebarContents()
      paintCollapsedSlots(closed)
    },
    // The contents slide by their own width, which a peek widens past the docked sidebar's.
    measure: () =>
      measureSidebarToggles((state.tabsMount?.offsetWidth ?? layout.tabsSidebar.width()) * sidebarHidden()),
    // A dock from a peek already shows the sidebar, so reduced motion has nothing to fade in.
    element: () => (peek.handedOff() ? undefined : state.tabsPanel),
    distance: () => layout.tabsSidebar.width(),
  })

  const peek = createSidebarPeek({
    enabled: verticalTabs,
    available: () => verticalTabs() && !preferences.appearance.sidebarOpen() && !sidebarMotion.present(),
    open: preferences.appearance.sidebarOpen,
    aside: () => state.tabsAside,
    panel: () => state.tabsPanel,
    paint: (shown) => {
      sidebar.peek = shown
      paintSidebarContents()
    },
    whenDocked: sidebarMotion.whenSettled,
  })

  guardClosingFocus({
    root: () => state.tabsAside,
    closing: () => !preferences.appearance.sidebarOpen() && sidebarMotion.present(),
    // The toggle that reopens the sidebar, outside it.
    target: () =>
      [...document.querySelectorAll<HTMLElement>('button[aria-controls="vertical-tabs-sidebar"]')].find(
        (button) => !state.tabsAside?.contains(button),
      ),
  })

  command.register("sidebar", () =>
    verticalTabs()
      ? [
          {
            ...sidebarToggleCommand,
            title: language.t("command.sidebar.toggle"),
            category: language.t("command.category.view"),
            onSelect: toggleSidebar,
          },
        ]
      : [],
  )
  // Every surface has a palette: routes with their own register under the same key, and the newest wins.
  command.register("palette", () => [
    {
      id: "command.palette",
      title: language.t("command.palette"),
      hidden: true,
      onSelect: async () => {
        const { DialogCommandPalette } = await import("@/shell/commands/dialog")
        void dialog.show(() => <DialogCommandPalette />)
      },
    },
  ])
  registerTerminalCommands()

  command.register("commands", () => [
    {
      id: COMMAND_SEARCH_ID,
      title: language.t("command.commands.search"),
      category: language.t("command.category.view"),
      onSelect: async () => {
        const { DialogCommandSearch } = await import("@/shell/commands/command-search")
        void dialog.show(() => <DialogCommandSearch />)
      },
    },
  ])
  const bottomTitlebar = () => !openrho() && mobile() && preferences.general.mobileTitlebarPosition() === "bottom"
  const dragInset = () => windowDragEnabled(platform) && !mobile()

  return (
    <div
      class="relative bg-v2-background-bg-deep flex-1 min-h-0 min-w-0 flex flex-col select-none [&_input]:select-text [&_textarea]:select-text [&_[contenteditable]]:select-text"
      style={{
        // Mobile panels only need clearance for their outer border.
        "--shell-inline-inset": mobile() ? "1px" : "8px",
        "--session-header-inset-end": verticalTabs() ? "10px" : "12px",
        "--sidebar-inset-start": "11px",
        "--sidebar-inset-end": "3px",
        "--sidebar-divider-bleed": tabLayout() === "inbox" || organizedSidebar() ? "var(--shell-inline-inset)" : "0px",
        // A bottom mobile titlebar leaves main's top edge to the safe area. Native Windows chrome supplies the gap;
        // retain outer-outline clearance.
        "--shell-top-inset": bottomTitlebar()
          ? "0px"
          : platform.platform === "desktop" && (platform.os === "windows" || platform.os === "linux")
            ? "1px"
            : "8px",
        "--shell-bottom-inset": bottomTitlebar()
          ? "8px"
          : "max(0px, calc(8px - var(--safe-area-inset-bottom, env(safe-area-inset-bottom, 0px))))",
      }}
    >
      <OpenRhoUpdating update={update} />
      <AutoClearFolderCopies />
      {/* OpenRho draws its own sidebar (builds-2); the titlebar stays mounted, hidden, for its commands and keys. */}
      <div class="contents" classList={{ hidden: openrho() }}>
        <Titlebar
          update={update}
          verticalTabs={verticalTabs() && !openrho() ? { mount: state.tabsMount } : undefined}
        />
      </div>
      <div
        class="relative flex flex-1 min-h-0 min-w-0 flex-row"
        classList={{ "rb-app": openrho() }}
        data-component={openrho() ? "openrho-shell" : undefined}
        data-theme={theme.mode() === "dark" ? "night" : "light"}
        data-narrow={mobile() ? "" : undefined}
        data-drawer={drawer.open() ? "" : undefined}
        style={windowControls(platform)}
      >
        <Show when={inbox()}>
          {(inbox) => (
            <>
              <FrameSettingsCommand />
              <OpenRhoSidebar
                inbox={inbox()}
                macInset={mac()}
                hidden={mobile() && !drawer.open()}
                panel={panel()}
                navigate={navigate}
                closePanel={closePanel}
                update={update}
                items={titlebarItems}
              />
            </>
          )}
        </Show>
        {/* Settings is a screen of its own, with its own way back. */}
        <Show when={mobile() && inbox() && !settings.active()}>
          <DrawerButton drawer={drawer} />
        </Show>
        {/* The empty inset above the panels moves the window, as the titlebar does. */}
        <Show when={dragInset()}>
          <div
            data-slot="shell-drag-inset"
            aria-hidden="true"
            class="absolute inset-x-0 top-0 h-[var(--shell-top-inset,8px)]"
            data-tauri-drag-region
          />
        </Show>
        <Show when={verticalTabs() && !openrho()}>
          <aside
            id="vertical-tabs-sidebar"
            data-slot="vertical-tabs-sidebar"
            data-focus-scope
            data-state={preferences.appearance.sidebarOpen() ? "open" : "closed"}
            data-peek={peek.shown() ? "" : undefined}
            style={{
              "--sidebar-peek-width": peek.shown()
                ? `calc(${layout.tabsSidebar.width()}px + var(--shell-inline-inset, 8px))`
                : `${layout.tabsSidebar.width()}px`,
            }}
            ref={(element) => setState("tabsAside", element)}
            class="relative z-10 h-full min-h-0 shrink-0"
          >
            {/* Skipped rather than display: none or inert, so neither direction restyles the sidebar's contents and
                  a reopen reuses their layout. */}
            <div
              ref={(element) => setState("tabsPanel", element)}
              data-slot="vertical-tabs-panel"
              data-floating-overlay={peek.shown() ? "" : undefined}
              class="absolute inset-0 overflow-clip [contain:layout_style_paint] [overflow-clip-margin:var(--sidebar-divider-bleed,0px)]"
              classList={{
                "z-20": organizedSidebar(),
                "[content-visibility:hidden]": !sidebarMotion.present() && !peek.shown(),
              }}
            >
              {/* Under a peek's contents, so they dim over the sidebar's own background, as when docking, rather than
                  showing the content beneath through them. */}
              <div
                ref={peekSurface}
                data-slot="vertical-tabs-peek-surface"
                aria-hidden="true"
                class="pointer-events-none absolute inset-y-0 end-0 bg-v2-background-bg-deep shadow-[var(--v2-elevation-floating)]"
                style={{ width: "var(--sidebar-peek-width)" }}
              />
              <div
                ref={(element) => setState("tabsMount", element)}
                data-slot="vertical-tabs-mount"
                class="absolute inset-y-0 end-0 contain-strict [overflow-clip-margin:var(--sidebar-divider-bleed,0px)] will-change-[opacity] flex min-h-0 flex-col bg-v2-background-bg-deep ps-[var(--sidebar-inset-start)] pe-[var(--sidebar-inset-end)] pb-[var(--shell-bottom-inset,8px)] pt-[var(--shell-top-inset,8px)]"
                style={{
                  width: "var(--sidebar-peek-width)",
                  "padding-bottom": "max(10px, var(--safe-area-inset-bottom, env(safe-area-inset-bottom, 0px)))",
                }}
              />
            </div>
            {/* Takes the pointer while the sidebar closes, without restyling its contents. */}
            <div
              class="absolute inset-0 z-20"
              classList={{ hidden: preferences.appearance.sidebarOpen() || !sidebarMotion.present() }}
            />
            <Show when={preferences.appearance.sidebarOpen()}>
              <ResizeHandle
                direction="horizontal"
                size={layout.tabsSidebar.width()}
                min={136}
                max={640}
                onResize={layout.tabsSidebar.resize}
                onDraggingChange={setPanelResizing}
              />
            </Show>
          </aside>
        </Show>
        {/* Size containment collapses percentage-height descendants in WebKit. */}
        <main
          class="flex-1 min-h-0 min-w-0 flex flex-col items-start contain-content"
          inert={drawer.open() || undefined}
          // Hidden on one axis alone makes the other scroll. A panel fills this box and would be dragged out of it by
          // whatever is taller beneath, so nothing scrolls here while one is open.
          classList={{ "overflow-x-hidden": !panelVisible(), "overflow-clip": panelVisible() }}
          style={{
            "padding-top": bottomTitlebar() ? "env(safe-area-inset-top, 0px)" : "0px",
            // A docked composer touch bar takes over the safe area.
            "padding-bottom":
              bottomTitlebar() || settings.active()
                ? "0px"
                : "var(--shell-safe-area-bottom, var(--safe-area-inset-bottom, env(safe-area-inset-bottom, 0px)))",
            "--settings-bottom-inset": bottomTitlebar()
              ? "40px"
              : "var(--safe-area-inset-bottom, env(safe-area-inset-bottom, 0px))",
          }}
        >
          {/* Under an open panel the chat stays laid out (terminals and editors keep their size), only inert. */}
          <div style={{ display: "contents" }} inert={panelVisible() || undefined}>
            <Show when={openrho() && layout.route().type === "draft"}>
              <header class="rb-chat-status openrho-panel-header" data-tauri-drag-region>
                <h1 class="openrho-panel-title">{language.t("openrho.newChat")}</h1>
                <span class="rb-grow" />
                <div ref={setChatTools} data-slot="openrho-chat-tools" class="openrho-chat-tools" />
              </header>
            </Show>
            <Show when={layout.route().type === "session" && inbox()}>
              {(inbox) => (
                <OpenRhoChatTop
                  inbox={inbox()}
                  macInset={mac()}
                  sessionID={sessionID()}
                  tools={setChatTools}
                  openRunning={() => navigate("running")}
                />
              )}
            </Show>
            <OpenSkill.Provider value={openSkill}>
              <UserMessageNote.Provider value={(message) => <UsedSkills message={message} />}>
                <OpenRhoFrame.Provider value={openrho}>
                  <OpenRhoChatTools.Provider value={chatTools}>
                    <PluginServerCover>
                      <Suspense fallback={<DeferredLoading />}>{props.children}</Suspense>
                    </PluginServerCover>
                  </OpenRhoChatTools.Provider>
                </OpenRhoFrame.Provider>
              </UserMessageNote.Provider>
            </OpenSkill.Provider>
          </div>
          <Show when={panelVisible() && inbox()}>
            {(inbox) => (
              <Show when={panel()}>
                {(active) => (
                  <OpenRhoPanel
                    panel={active()}
                    inbox={inbox()}
                    close={closePanel}
                    navigate={navigate}
                    skill={skill()}
                    visit={visit()}
                    macInset={mac()}
                  />
                )}
              </Show>
            )}
          </Show>
        </main>
        <Show when={!openrho()}>
          <CollapsedSidebarToggle />
        </Show>
      </div>
      {/* On touch devices the active composer moves its actions here: the bottom edge, or the top of the keyboard.
          Last in order, so it stays below a bottom titlebar (also order-last, but earlier in the DOM). */}
      <div data-slot="composer-touch-bar-mount" class="order-last shrink-0" />
      <PluginSlot at="window.bottom" input={{}} />
      <ToastRegion overBox={openrho() && !panelVisible()} />
      <UploadToastHost />
    </div>
  )
}
