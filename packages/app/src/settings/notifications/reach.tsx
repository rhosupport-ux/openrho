import type { NoticeRules } from "@openrho/schema/notice-rules"
import { Button } from "@openrho/ui/button"
import { Select } from "@openrho/ui/select"
import { Switch } from "@openrho/ui/switch"
import { For, onCleanup, onMount, Show, type Component } from "solid-js"
import { useAgentName } from "@/openrho/agent-name"
import { useLanguage } from "@/runtime/i18n/language"
import { formatServerError } from "@/runtime/server/errors"
import { usePlatform } from "@/runtime/platform/platform"
import { useGlobal } from "@/runtime/server/runtime"
import { createSoundPreviewController } from "@/settings/general/behavior"
import { soundOptions } from "@/settings/general/controllers"
import { SettingsList } from "@/settings/list"
import { useSettings } from "@/settings/model"
import { SettingsRow } from "@/settings/row"
import { playSoundById } from "@/shell/notifications/sound"
import { callSound, type NoticeRulesStore } from "@/shell/notifications/rules"
import { showToast } from "@/shell/notifications/toast"
import "./reach.css"

const ownSound = { id: "own", label: "settings.reach.sound.own" } as const

const sounds = [ownSound, ...soundOptions]

const answers = [
  { id: "call", label: "settings.reach.agent.call" },
  { id: "notes", label: "settings.reach.agent.notes" },
  { id: "off", label: "settings.reach.agent.off" },
  { id: "ask", label: "settings.reach.agent.ask" },
] as const

const clock = (minute: number) =>
  `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`

const minuteOf = (text: string) => {
  const [hour, minute] = text.split(":").map(Number)

  return hour * 60 + minute
}

/** How agents may reach the person. The orb changes the same rules, which the engine on this computer keeps. */
export const Reach: Component = () => {
  const store = useGlobal().noticeRules
  // A yes taken back under What May It Do is told to nobody.
  onMount(store.refetch)

  return <Show when={store.rules()}>{(rules) => <ReachRows rules={rules()} set={store.set} />}</Show>
}

const ReachRows: Component<{ rules: NoticeRules.Rules; set: NoticeRulesStore["set"] }> = (props) => {
  const language = useLanguage()
  const agentName = useAgentName()
  const platform = usePlatform()
  const settings = useSettings()
  const preview = createSoundPreviewController(playSoundById)
  onCleanup(preview.stop)

  /** Whether it was saved. */
  const change = (next: Parameters<NoticeRulesStore["set"]>[0]) =>
    props.set(next).then(
      () => true,
      (error: Error) => {
        showToast({
          variant: "error",
          title: language.t("common.requestFailed"),
          description: formatServerError(error, language.t),
        })

        return false
      },
    )

  const quiet = (next: Partial<NoticeRules.Quiet>) => change((api) => api.quiet({ ...props.rules.quiet, ...next }))

  const kindRow = (kind: NoticeRules.Kind) => {
    const rule = () => props.rules.kinds[kind]
    const title = () => language.t(`settings.reach.${kind}.title`)

    return (
      <SettingsRow title={title()} description={language.t(`settings.reach.${kind}.description`)}>
        <div data-action={`settings-reach-${kind}`} class="flex items-center gap-2">
          {/* A note makes no sound: it waits in For You. */}
          <Show when={kind === "call"}>
            <Select
              aria-label={language.t("settings.reach.sound", { name: title() })}
              options={sounds}
              current={sounds.find((option) => option.id === rule().sound) ?? ownSound}
              value={(option) => option.id}
              label={(option) => language.t(option.label)}
              onHighlight={(option) =>
                preview.play(option && !["own", "none"].includes(option.id) ? option.id : undefined)
              }
              onSelect={(option) => {
                if (option)
                  void change((api) =>
                    api.kind({ kind, on: rule().on, sound: option.id === ownSound.id ? undefined : option.id }),
                  )
              }}
              disabled={!rule().on}
              placement="bottom-end"
              gutter={6}
            />
          </Show>
          <Switch
            hideLabel
            checked={rule().on}
            onChange={(on) => void change((api) => api.kind({ ...rule(), kind, on }))}
          >
            {title()}
          </Switch>
        </div>
      </SettingsRow>
    )
  }

  const time = (end: "from" | "to") => (
    <input
      type="time"
      class="rb-input settings-reach-time"
      aria-label={language.t(`settings.reach.quiet.${end}`)}
      value={clock(props.rules.quiet[end])}
      disabled={!props.rules.quiet.on}
      // Half a time is no time yet, and an emptied field keeps the one before.
      onChange={async (event) => {
        const field = event.currentTarget

        if (field.value && !(await quiet({ [end]: minuteOf(field.value) }))) field.value = clock(props.rules.quiet[end])
      }}
    />
  )

  return (
    <div class="settings-section">
      <h3 class="settings-section-title">{language.t("settings.general.section.reach")}</h3>
      <SettingsList>
        <SettingsRow
          title={language.t("settings.reach.quiet.title")}
          description={language.t("settings.reach.quiet.description")}
        >
          <div data-action="settings-reach-quiet" class="flex items-center gap-2">
            {time("from")}
            <span aria-hidden="true">–</span>
            {time("to")}
            <Switch hideLabel checked={props.rules.quiet.on} onChange={(on) => void quiet({ on })}>
              {language.t("settings.reach.quiet.title")}
            </Switch>
          </div>
        </SettingsRow>
        {kindRow("call")}
        {/* A browser shows none while its page is in front. */}
        <Show when={platform.platform === "desktop"}>
          <SettingsRow
            title={language.t("settings.reach.test.title")}
            description={language.t("settings.reach.test.description")}
          >
            <Button
              variant="neutral"
              onClick={() => {
                const sound = callSound(props.rules, settings.sounds)
                preview.play(sound === "none" ? undefined : sound)
                void platform.notify(language.t("openrho.ring"), language.t("settings.reach.test.words"), undefined, {
                  inFront: true,
                })
              }}
            >
              {language.t("settings.reach.test.action")}
            </Button>
          </SettingsRow>
        </Show>
        {kindRow("note")}
        <For each={props.rules.agents}>
          {(item) => (
            <SettingsRow
              title={agentName(item.agent)}
              description={language.t(`settings.reach.agent.${item.ring}.words`)}
            >
              <Select
                aria-label={agentName(item.agent)}
                options={[...answers]}
                current={answers.find((option) => option.id === item.ring)}
                value={(option) => option.id}
                label={(option) => language.t(option.label)}
                onSelect={(option) => {
                  if (option)
                    void change((api) =>
                      api.agent({ agent: item.agent, ring: option.id === "ask" ? undefined : option.id }),
                    )
                }}
                placement="bottom-end"
                gutter={6}
              />
            </SettingsRow>
          )}
        </For>
      </SettingsList>
      <Show when={!props.rules.agents.length}>
        <span class="text-11-regular text-v2-text-text-muted">{language.t("settings.reach.agent.first")}</span>
      </Show>
    </div>
  )
}
