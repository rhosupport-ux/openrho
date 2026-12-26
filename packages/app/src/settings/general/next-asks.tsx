import type { ConfigEntry } from "@openrho/client/promise"
import { Switch } from "@openrho/ui/switch"
import { useLanguage } from "@/runtime/i18n/language"
import { useServerSDK } from "@/runtime/server/client"
import { useServerCtx } from "@/runtime/server/runtime"
import { SettingsRow } from "@/settings/row"
import { createOptimisticSetting, notifyServerSettingError } from "./controllers"

/** Whether the empty page suggests what to ask next. On unless somebody turned it off. */
export const suggestsNext = (entries: readonly ConfigEntry[]) =>
  entries
    .flatMap((entry) => (entry.type === "document" ? [entry.info.next_asks] : []))
    .findLast((value) => value !== undefined) ?? true

export const NextAsksSetting = () => {
  const language = useLanguage()
  const sdk = useServerSDK()
  const source = useServerCtx(() => sdk.server)

  const setting = createOptimisticSetting({
    source,
    initial: true,
    initialMeta: undefined,
    load: async (context) => ({ meta: undefined, value: suggestsNext(await context.sdk.api.config.get()) }),
    write: async (value, context) => {
      await context.sdk.api.experimental.config.update({ next_asks: value })
    },
    onError: (failure) => notifyServerSettingError(language, failure),
  })

  return (
    <SettingsRow
      title={language.t("openrho.you.suggestNext.title")}
      description={language.t("openrho.you.suggestNext.text")}
    >
      <div data-action="settings-next-asks">
        <Switch checked={setting.value()} onChange={setting.select} />
      </div>
    </SettingsRow>
  )
}
