import type { useLanguage } from "@/runtime/i18n/language"
import type { Platform } from "@/runtime/platform/platform"
import { showToast } from "@/shell/notifications/toast"

/** Something left a settings file: say so, and where the file as it was lies, for who wants to see it. */
export function saidGone(language: ReturnType<typeof useLanguage>, platform: Platform, name: string, copy?: string) {
  const reveal = platform.revealPath

  showToast({
    title: language.t("openrho.conn.removed", { name }),
    description: copy && language.t("openrho.conn.removed.text"),
    actions:
      copy && reveal
        ? [
            {
              label: language.t("openrho.conn.removed.show"),
              onClick: () => void reveal(copy).catch(() => undefined),
            },
          ]
        : undefined,
  })
}
