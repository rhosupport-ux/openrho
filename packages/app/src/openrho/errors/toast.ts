import { showToast } from "@/shell/notifications/toast"
import { SUPPORT_URL } from "../model"
import { writeClipboardText } from "../clipboard"
import catalog from "./errors.json"
import { describeError, errorDetails, type ErrorTranslator } from "./errors"

export function showErrorToast(
  cause: unknown,
  options: { title?: string; provider?: string; translate?: ErrorTranslator } = {},
) {
  const translate = options.translate

  const text = (key: string, source: string) => {
    const result = translate?.(key)

    return !result || result === key ? source : result
  }

  const at = Date.now()
  const view = describeError(cause, { provider: options.provider, at, translate })
  const details = errorDetails(cause, { provider: options.provider, at, translate })

  return showToast({
    variant: "error",
    title: options.title ?? view.message,
    description: [
      options.title ? view.message : undefined,
      view.quote ? `"${view.quote}"` : undefined,
      view.action,
      view.details,
    ]
      .filter(Boolean)
      .join(" "),
    duration: 15000,
    actions: [
      {
        label: text(catalog.ui.copyKey, catalog.ui.copy),
        variant: "secondary",
        onClick: () =>
          void writeClipboardText(details).then(
            () => showToast({ variant: "success", title: text(catalog.ui.copiedKey, catalog.ui.copied) }),
            () => showToast({ variant: "error", title: text(catalog.ui.copyFailedKey, catalog.ui.copyFailed) }),
          ),
      },
      ...(view.showReport
        ? [
            {
              label: text(catalog.ui.reportKey, catalog.ui.report),
              variant: "secondary" as const,
              onClick: () => void window.open(SUPPORT_URL, "_blank", "noopener,noreferrer"),
            },
          ]
        : []),
    ],
  })
}
