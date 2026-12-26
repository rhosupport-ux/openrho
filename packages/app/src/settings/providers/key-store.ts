import type { CredentialStore } from "@openrho/client/promise"
import type { useLanguage } from "@/runtime/i18n/language"

type Translate = ReturnType<typeof useLanguage>["t"]

/** What Settings says about where the provider keys are kept; nothing while the server has not said. */
export function keyStoreText(store: CredentialStore | undefined, t: Translate) {
  if (!store) return undefined

  if (store.store === "system" && !store.reason) return t("settings.providers.store.system")

  // Sealed and shut: never "saved readable" of keys nobody can read.
  if (store.store === "system" && store.reason) return t(`settings.providers.store.shut.${store.reason}`)

  // Each reason says what to do about it: "no key store" is not true of a locked one.
  if (store.reason === "missing-tool")
    return `${t("settings.providers.store.plain")} ${t("settings.providers.store.missingTool")}`

  return t(`settings.providers.store.plain.${store.reason}`)
}
