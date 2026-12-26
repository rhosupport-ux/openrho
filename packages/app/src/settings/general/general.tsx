import { YouSettings } from "./you"
import { useOpenRhoFrame } from "@/openrho/frame"
import { Component, Show, createMemo } from "solid-js"
import { createMediaQuery } from "@solid-primitives/media"
import { Select } from "@openrho/ui/select"
import { Switch } from "@openrho/ui/switch"
import { Icon } from "@openrho/ui/icon"
import { TimelineDetailControl } from "@/settings/timeline-detail"
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import { ExternalLink } from "@/runtime/platform/external-link"
import { PluginSettingsSections } from "@/runtime/plugin/settings-page-view"
import {
  type BackgroundActivity,
  type FollowUpBehavior,
  type QuestionSubmitKey,
  type TimelineWidth,
  type WorkspaceDefaultDestination,
  useSettings,
} from "@/settings/model"
import { formatKeybind } from "@/shell/commands/command"
import { SettingsList } from "@/settings/list"
import { SettingsRow } from "@/settings/row"
import { createShellOptions } from "./behavior"
import { createOptimisticSetting, type SearchSettingsController, type ShellSettingsController } from "./controllers"
import { NavigationSettingsSection } from "@/shell/navigation/settings-page"
import { createLivePanelsController } from "./live-panels"
import { InterfaceModeSetting } from "./interface-mode"
import { NextAsksSetting } from "./next-asks"
import { ModelListSetting } from "./model-list"
import { LocalAccount } from "@/openrho/shared"
import { SUPPORT_URL } from "../../openrho/model"
import "@/settings/settings.css"

const WorkspaceDestinationSetting: Component = () => {
  const language = useLanguage()
  const settings = useSettings()

  const options = createMemo((): { value: WorkspaceDefaultDestination; label: string }[] => [
    { value: "last-used", label: language.t("settings.workspaces.default.lastUsed") },
    { value: "local", label: language.t("settings.workspaces.default.local") },
    { value: "new", label: language.t("settings.workspaces.default.new") },
  ])

  return (
    <SettingsRow
      title={language.t("settings.workspaces.default.title")}
      description={language.t("settings.workspaces.default.description")}
    >
      <Select
        data-action="settings-workspace-destination"
        options={options()}
        current={options().find((option) => option.value === settings.workspaces.defaultDestination())}
        value={(option) => option.value}
        label={(option) => option.label}
        placement="bottom-end"
        gutter={6}
        onSelect={(option) => option && settings.workspaces.setDefaultDestination(option.value)}
      />
    </SettingsRow>
  )
}

export const SearchServiceSetting: Component<{ controller: SearchSettingsController }> = (props) => {
  const language = useLanguage()

  const options = createMemo(() => [
    { id: "", name: language.t("settings.general.row.websearch.ours") },
    // Anything else listed is something the person connected themselves.
    ...props.controller.providers().filter((provider) => provider.id !== "rhobear"),
    { id: "off", name: language.t("settings.general.row.websearch.off") },
  ])

  return (
    <SettingsRow
      title={language.t("settings.general.row.websearch.title")}
      description={language.t("settings.general.row.websearch.description", {
        price: language.t("ui.tool.searchWeb.price"),
      })}
    >
      <Select
        data-action="settings-websearch"
        options={options()}
        current={options().find((option) => option.id === props.controller.current()) ?? options()[0]}
        placement="bottom-end"
        gutter={6}
        value={(option) => option.id}
        label={(option) => option.name}
        onSelect={(option) => option && props.controller.select(option.id)}
      />
    </SettingsRow>
  )
}

export const ShellSetting: Component<{ controller: ShellSettingsController }> = (props) => {
  const language = useLanguage()

  const options = createMemo(() =>
    createShellOptions({
      shells: props.controller.shells(),
      current: props.controller.current(),
    }),
  )

  return (
    <SettingsRow
      title={language.t("settings.general.row.shell.title")}
      description={language.t("settings.general.row.shell.description")}
    >
      <Select
        data-action="settings-shell"
        options={options()}
        current={options().find((option) => option.value === props.controller.current()) ?? options()[0]}
        placement="bottom-end"
        gutter={6}
        value={(option) => option.id}
        label={(option) => {
          if (option.id === "auto") return language.t("settings.general.row.shell.autoDefault")

          if (!option.terminalOnly) return option.name

          return `${option.name} (${language.t("settings.general.row.shell.terminalOnly")})`
        }}
        onSelect={(option) => option && props.controller.select(option.value)}
      />
    </SettingsRow>
  )
}

const FollowUpBehaviorSetting: Component = () => {
  const language = useLanguage()
  const settings = useSettings()

  const options = createMemo((): { value: FollowUpBehavior; label: string }[] => [
    { value: "queue", label: language.t("settings.general.row.followUpBehavior.queue") },
    { value: "steer", label: language.t("settings.general.row.followUpBehavior.steer") },
  ])

  return (
    <SettingsRow
      title={language.t("settings.general.row.followUpBehavior.title")}
      description={language.t("settings.general.row.followUpBehavior.description", {
        keybind: formatKeybind("mod+enter", language.t),
      })}
    >
      <Select
        data-action="settings-follow-up-behavior"
        options={options()}
        current={options().find((option) => option.value === settings.general.followUpBehavior())}
        value={(option) => option.value}
        label={(option) => option.label}
        placement="bottom-end"
        gutter={6}
        onSelect={(option) => option && settings.general.setFollowUpBehavior(option.value)}
      />
    </SettingsRow>
  )
}

const QuestionSubmitKeySetting: Component = () => {
  const language = useLanguage()
  const settings = useSettings()

  const options = createMemo((): { value: QuestionSubmitKey; label: string }[] => [
    { value: "enter", label: formatKeybind("enter", language.t) },
    { value: "mod+enter", label: formatKeybind("mod+enter", language.t) },
  ])

  return (
    <SettingsRow
      title={language.t("settings.general.row.questionSubmitKey.title")}
      description={language.t("settings.general.row.questionSubmitKey.description", {
        keybind: formatKeybind(settings.general.questionSubmitKey() === "enter" ? "shift+enter" : "enter", language.t),
      })}
    >
      <Select
        data-action="settings-question-submit-key"
        options={options()}
        current={options().find((option) => option.value === settings.general.questionSubmitKey())}
        value={(option) => option.value}
        label={(option) => option.label}
        placement="bottom-end"
        gutter={6}
        onSelect={(option) => option && settings.general.setQuestionSubmitKey(option.value)}
      />
    </SettingsRow>
  )
}

const BackgroundActivitySetting = () => {
  const language = useLanguage()
  const settings = useSettings()

  const options = createMemo((): { value: BackgroundActivity; label: string }[] => [
    { value: "off", label: language.t("settings.timeline.row.backgroundActivity.off") },
    { value: "left", label: language.t("settings.timeline.row.backgroundActivity.left") },
    { value: "center", label: language.t("settings.timeline.row.backgroundActivity.center") },
    { value: "right", label: language.t("settings.timeline.row.backgroundActivity.right") },
  ])

  return (
    <SettingsRow
      title={language.t("settings.timeline.row.backgroundActivity.title")}
      description={language.t("settings.timeline.row.backgroundActivity.description")}
    >
      <Select
        data-action="settings-background-activity"
        aria-label={language.t("settings.timeline.row.backgroundActivity.title")}
        options={options()}
        current={options().find((option) => option.value === settings.general.backgroundActivity())}
        value={(option) => option.value}
        label={(option) => option.label}
        placement="bottom-end"
        gutter={6}
        onSelect={(option) => option && settings.general.setBackgroundActivity(option.value)}
      />
    </SettingsRow>
  )
}

const TimelineWidthSetting = () => {
  const language = useLanguage()
  const settings = useSettings()

  const options = createMemo((): { value: TimelineWidth; label: string }[] => [
    { value: "focused", label: language.t("settings.timeline.row.width.focused") },
    { value: "comfortable", label: language.t("settings.timeline.row.width.comfortable") },
    { value: "wide", label: language.t("settings.timeline.row.width.wide") },
  ])

  return (
    <SettingsRow
      title={language.t("settings.timeline.row.width.title")}
      description={language.t("settings.timeline.row.width.description")}
    >
      <Select
        data-action="settings-timeline-width"
        aria-label={language.t("settings.timeline.row.width.title")}
        options={options()}
        current={options().find((option) => option.value === settings.general.timelineWidth())}
        value={(option) => option.value}
        label={(option) => option.label}
        placement="bottom-end"
        gutter={6}
        onSelect={(option) => option && settings.general.setTimelineWidth(option.value)}
      />
    </SettingsRow>
  )
}

export const SettingsGeneral: Component = () => {
  const language = useLanguage()
  const platform = usePlatform()
  const settings = useSettings()
  const openrho = useOpenRhoFrame()
  const mobile = createMediaQuery("(max-width: 767px)")
  const desktop = createMemo(() => platform.platform === "desktop")
  const linux = createMemo(() => platform.platform === "desktop" && platform.os === "linux")

  const pinchZoom = createOptimisticSetting({
    source: () => (desktop() && "getPinchZoomEnabled" in platform) || undefined,
    initial: false,
    initialMeta: undefined,
    load: async () => ({ value: (await platform.getPinchZoomEnabled?.()) ?? false, meta: undefined }),
    write: (checked) => platform.setPinchZoomEnabled?.(checked),
  })

  const spellcheck = createOptimisticSetting({
    source: () => (desktop() && "getSpellcheckEnabled" in platform) || undefined,
    initial: true,
    initialMeta: undefined,
    load: async () => ({ value: (await platform.getSpellcheckEnabled?.()) ?? true, meta: undefined }),
    write: (checked) => platform.setSpellcheckEnabled?.(checked),
  })

  const smoothScrolling = createOptimisticSetting({
    source: () => (linux() && "getSmoothScrollingEnabled" in platform) || undefined,
    initial: true,
    initialMeta: undefined,
    load: async () => ({ value: (await platform.getSmoothScrollingEnabled?.()) ?? true, meta: undefined }),
    write: (checked) => platform.setSmoothScrollingEnabled?.(checked),
  })

  const keepServiceRunning = createOptimisticSetting({
    source: () => (desktop() && "getKeepServiceRunning" in platform) || undefined,
    initial: true,
    initialMeta: undefined,
    load: async () => ({ value: (await platform.getKeepServiceRunning?.()) ?? true, meta: undefined }),
    write: (checked) => platform.setKeepServiceRunning?.(checked),
  })

  const keepComputerAwake = createOptimisticSetting({
    source: () => (desktop() && "getKeepComputerAwake" in platform) || undefined,
    initial: true,
    initialMeta: undefined,
    load: async () => ({ value: (await platform.getKeepComputerAwake?.()) ?? true, meta: undefined }),
    write: (checked) => platform.setKeepComputerAwake?.(checked),
  })

  const livePanels = createLivePanelsController()

  const GeneralSection = () => (
    <div class="settings-section">
      <h3 class="settings-section-title">
        {language.t(openrho() ? "openrho.you.work.how" : "settings.general.section.general")}
      </h3>
      <SettingsList>
        {/* OpenRho's frame draws the one sidebar there is, so none of these layouts would show. */}
        <Show when={!openrho() && !settings.general.newNavigation()}>
          <InterfaceModeSetting />
        </Show>

        <WorkspaceDestinationSetting />

        <SettingsRow
          title={language.t("settings.general.row.showCustomAgents.title")}
          description={language.t("settings.general.row.showCustomAgents.description")}
        >
          <div data-action="settings-show-custom-agents">
            <Switch
              checked={settings.general.showCustomAgents()}
              onChange={(checked) => settings.general.setShowCustomAgents(checked)}
            />
          </div>
        </SettingsRow>

        <FollowUpBehaviorSetting />

        <Show when={openrho()}>
          <SettingsRow title={language.t("openrho.you.made")} description={language.t("openrho.you.made.text")}>
            <div data-action="settings-open-made-files">
              <Switch
                hideLabel
                checked={settings.general.openMadeFiles()}
                onChange={(checked) => settings.general.setOpenMadeFiles(checked)}
              >
                {language.t("openrho.you.made")}
              </Switch>
            </div>
          </SettingsRow>
          <LocalAccount own>
            <NextAsksSetting />
          </LocalAccount>
        </Show>

        {/* The list belongs to the engine on this computer, so it is asked there. */}
        <LocalAccount own>
          <ModelListSetting />
        </LocalAccount>

        <SettingsRow
          title={language.t("settings.general.row.sharedSidePanel.title")}
          description={language.t("settings.general.row.sharedSidePanel.description")}
        >
          <div data-action="settings-shared-side-panel">
            <Switch
              checked={settings.general.sharedSidePanel()}
              onChange={(checked) => settings.general.setSharedSidePanel(checked)}
            />
          </div>
        </SettingsRow>

        <Show when={!settings.general.questionComposer()}>
          <QuestionSubmitKeySetting />
        </Show>

        <Show when={desktop()}>
          <SettingsRow
            title={language.t("settings.general.row.pinchZoom.title")}
            description={language.t("settings.general.row.pinchZoom.description")}
          >
            <div data-action="settings-pinch-zoom">
              <Switch checked={pinchZoom.value()} onChange={pinchZoom.select} />
            </div>
          </SettingsRow>
          <SettingsRow
            title={language.t("settings.general.row.spellcheck.title")}
            description={language.t("settings.general.row.spellcheck.description")}
          >
            <div data-action="settings-spellcheck">
              <Switch checked={spellcheck.value()} onChange={spellcheck.select} />
            </div>
          </SettingsRow>
          <SettingsRow
            title={language.t("settings.general.row.keepServiceRunning.title")}
            description={language.t("settings.general.row.keepServiceRunning.description")}
          >
            <div data-action="settings-keep-service-running">
              <Switch checked={keepServiceRunning.value()} onChange={keepServiceRunning.select} />
            </div>
          </SettingsRow>
          <SettingsRow
            title={language.t("settings.general.row.keepComputerAwake.title")}
            description={language.t("settings.general.row.keepComputerAwake.description")}
          >
            <div data-action="settings-keep-computer-awake">
              <Switch checked={keepComputerAwake.value()} onChange={keepComputerAwake.select} />
            </div>
          </SettingsRow>
          <Show when={livePanels.available()}>
            <SettingsRow
              title={language.t("settings.general.row.livePanels.title")}
              description={language.t("settings.general.row.livePanels.description")}
            >
              <div data-action="settings-live-panels">
                <Switch checked={livePanels.enabled()} onChange={livePanels.set} hideLabel>
                  {language.t("settings.general.row.livePanels.title")}
                </Switch>
              </div>
            </SettingsRow>
          </Show>
        </Show>

        <Show when={linux()}>
          <SettingsRow
            title={language.t("settings.general.row.smoothScrolling.title")}
            description={language.t("settings.general.row.smoothScrolling.description")}
          >
            <div data-action="settings-smooth-scrolling">
              <Switch checked={smoothScrolling.value()} onChange={smoothScrolling.select} />
            </div>
          </SettingsRow>
        </Show>

        <PluginSettingsSections page="general" section="general" />

        <Show when={mobile() && !openrho()}>
          <SettingsRow
            title={language.t("settings.general.row.mobileTitlebarBottom.title")}
            description={language.t("settings.general.row.mobileTitlebarBottom.description")}
          >
            <div data-action="settings-mobile-titlebar-bottom">
              <Switch
                checked={settings.general.mobileTitlebarPosition() === "bottom"}
                onChange={(checked) => settings.general.setMobileTitlebarPosition(checked ? "bottom" : "top")}
              />
            </div>
          </SettingsRow>
        </Show>
      </SettingsList>
    </div>
  )

  return (
    <>
      <div class="settings-tab-header">
        <div class="settings-tab-header-row">
          <div class="flex flex-col gap-1">
            <h2 class="settings-tab-title">{language.t("settings.tab.preferences")}</h2>
            <span class="text-11-regular text-v2-text-text-muted">
              {language.t(openrho() ? "openrho.you.text" : "settings.preferences.description")}
            </span>
          </div>
          <div class="settings-tab-header-actions">
            <ExternalLink
              data-action="settings-help-feedback"
              href={SUPPORT_URL}
              class="inline-flex items-center gap-1.5 text-13-regular text-v2-text-text-muted no-underline hover:text-v2-text-text-base hover:underline"
            >
              {language.t("settings.helpFeedback")}
              <Icon name="arrow-up-right" size="small" />
            </ExternalLink>
          </div>
        </div>
      </div>
      <div class="settings-tab-body settings-tab-body--sectioned">
        <YouSettings />
        <GeneralSection />

        <Show when={settings.general.newNavigation()}>
          <NavigationSettingsSection />
        </Show>

        <section class="settings-section" aria-label={language.t("settings.timeline.title")}>
          <h3 class="settings-section-title">{language.t("settings.timeline.title")}</h3>
          <SettingsList>
            {/* OpenRho's chats place each step themselves (openrho/view-mode.ts) and never read this one. */}
            <Show when={!openrho()}>
              <div class="border-b-[0.5px] border-v2-border-border-base py-5">
                <TimelineDetailControl
                  value={settings.general.timelineDetail()}
                  onChange={settings.general.setTimelineDetail}
                />
              </div>
            </Show>
            <TimelineWidthSetting />
            <BackgroundActivitySetting />
            <SettingsRow
              title={language.t("settings.timeline.row.foldUserMessages.title")}
              description={language.t("settings.timeline.row.foldUserMessages.description")}
            >
              <div data-action="settings-fold-user-messages">
                <Switch
                  checked={settings.general.foldUserMessages()}
                  onChange={(checked) => settings.general.setFoldUserMessages(checked)}
                  hideLabel
                >
                  {language.t("settings.timeline.row.foldUserMessages.title")}
                </Switch>
              </div>
            </SettingsRow>
            <SettingsRow
              title={language.t("settings.timeline.row.turnDiffs.title")}
              description={language.t("settings.timeline.row.turnDiffs.description")}
            >
              <div data-action="settings-show-turn-diffs">
                <Switch
                  checked={settings.general.showTurnDiffs()}
                  onChange={(checked) => settings.general.setShowTurnDiffs(checked)}
                />
              </div>
            </SettingsRow>
            <SettingsRow
              title={language.t("settings.timeline.row.wrapCodeBlocks.title")}
              description={language.t("settings.timeline.row.wrapCodeBlocks.description")}
            >
              <div data-action="settings-wrap-code-blocks">
                <Switch
                  checked={settings.general.wrapCodeBlocks()}
                  onChange={(checked) => settings.general.setWrapCodeBlocks(checked)}
                />
              </div>
            </SettingsRow>
          </SettingsList>
        </section>

        <PluginSettingsSections page="general" />
      </div>
    </>
  )
}
