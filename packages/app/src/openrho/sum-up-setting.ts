import { useServerSDK } from "@/runtime/server/client"
import { useLanguage } from "@/runtime/i18n/language"
import { useServerCtx } from "@/runtime/server/runtime"
import { createOptimisticSetting, notifyServerSettingError } from "@/settings/general/controllers"
import { sumUpKey, sumUpSettings, type Point, type Settings, type SumUpModel } from "./sum-up"

type Choices = Settings & {
  /** What was chosen here: only that is written, never a line that stands in a folder's own settings. */
  readonly chosen?: Readonly<Record<string, number | null>>
}

/** When chats are summed up, model by model, in the settings file of the computer the chats run on. */
export function createSumUpSetting() {
  const language = useLanguage()
  const sdk = useServerSDK()
  const source = useServerCtx(() => sdk.server)
  const read = async (context: NonNullable<ReturnType<typeof source>>): Promise<Choices> =>
    sumUpSettings(await context.sdk.api.config.get())

  const setting = createOptimisticSetting({
    source,
    initial: {} as Choices,
    initialMeta: undefined,
    load: async (context) => ({ meta: undefined, value: await read(context) }),
    write: async (value, context) => {
      await context.sdk.api.experimental.config.update({ compaction: { at: value.chosen ?? {} } })
    },
    onError: (failure) => notifyServerSettingError(language, failure),
  })

  return {
    settings: (): Settings => setting.value(),
    choose: (model: SumUpModel, point: Point) => {
      const { buffer, at, chosen } = setting.value()
      const key = sumUpKey(model)
      const others = Object.fromEntries(Object.entries(at ?? {}).filter(([name]) => name !== key))

      setting.select({
        buffer,
        at: point.at === undefined ? others : { ...others, [key]: point.at },
        chosen: { ...chosen, [key]: point.at ?? null },
      })
    },
  }
}
