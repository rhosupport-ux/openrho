import type { ConfigEntry } from "@openrho/client/promise"
import { useLanguage } from "@/runtime/i18n/language"
import { useServerSDK } from "@/runtime/server/client"
import { useServerCtx } from "@/runtime/server/runtime"
import { createOptimisticSetting, notifyServerSettingError } from "@/settings/general/controllers"

/** Whether the app chooses skills from what the person says. On unless somebody turned it off. */
export const picks = (entries: readonly ConfigEntry[]) =>
  entries
    .flatMap((entry) => (entry.type === "document" ? [entry.info.pick_skills] : []))
    .findLast((value) => value !== undefined) ?? true

export function createPickSkillsController() {
  const language = useLanguage()
  const sdk = useServerSDK()
  const source = useServerCtx(() => sdk.server)
  const read = async (context: NonNullable<ReturnType<typeof source>>) => picks(await context.sdk.api.config.get())

  const setting = createOptimisticSetting({
    source,
    initial: true,
    initialMeta: undefined,
    load: async (context) => ({ meta: undefined, value: await read(context) }),
    write: async (value, context) => {
      await context.sdk.api.experimental.config.update({ pick_skills: value })
    },
    onError: (failure) => notifyServerSettingError(language, failure),
  })

  return { enabled: setting.value, set: setting.select }
}
