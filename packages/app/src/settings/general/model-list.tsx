import type { ConfigEntry } from "@openrho/client/promise"
import { Switch } from "@openrho/ui/switch"
import { useLanguage } from "@/runtime/i18n/language"
import { useServerSDK } from "@/runtime/server/client"
import { useServerCtx } from "@/runtime/server/runtime"
import { SettingsRow } from "@/settings/row"
import { createOptimisticSetting, globalConfigDocuments, notifyServerSettingError } from "./controllers"

/** Whether the list of models renews itself. As the engine reads it: off in any of the person's own files is off. */
export const renewsModels = (entries: readonly ConfigEntry[]) =>
  !globalConfigDocuments(entries).some((entry) => entry.info.model_list_updates === false)

export const ModelListSetting = () => {
  const language = useLanguage()
  const sdk = useServerSDK()
  const source = useServerCtx(() => sdk.server)

  const setting = createOptimisticSetting({
    source,
    initial: true,
    initialMeta: undefined,
    load: async (context) => ({ meta: undefined, value: renewsModels(await context.sdk.api.config.get()) }),
    write: async (value, context) => {
      await context.sdk.api.experimental.config.update({ model_list_updates: value })
    },
    onError: (failure) => notifyServerSettingError(language, failure),
  })

  return (
    <SettingsRow title={language.t("openrho.modelList.title")} description={language.t("openrho.modelList.text")}>
      <div data-action="settings-model-list">
        <Switch checked={setting.value()} onChange={setting.select} hideLabel>
          {language.t("openrho.modelList.title")}
        </Switch>
      </div>
    </SettingsRow>
  )
}
