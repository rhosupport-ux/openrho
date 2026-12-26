import { Show, type Component } from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"
import type { SecretPaste } from "./paste"

/** The line under the box about the keys covered in it: where they went, and the way back for a text that was no key. */
export const SecretNoticeLine: Component<{ paste: SecretPaste }> = (props) => {
  const language = useLanguage()

  const message = () => {
    const value = props.paste.notice()

    if (value.type === "none") return

    if (value.type === "unreachable") return language.t("composer.secret.unreachable")

    if (value.type === "gone") return language.t("composer.secret.gone", { names: value.names.join(", ") })

    return [
      language.t(value.names.length > 1 ? "composer.secret.covered.many" : "composer.secret.covered"),
      ...(value.other ? [language.t("composer.secret.other", { name: value.other })] : []),
      ...(value.held ? [language.t("composer.secret.held")] : []),
    ].join(" ")
  }

  return (
    <Show when={message()}>
      {(text) => (
        <div
          data-component="secret-notice"
          role="status"
          class="flex flex-wrap items-center gap-x-2 gap-y-1 px-1 pt-2 text-[12px] leading-[16px] text-v2-text-text-muted"
        >
          <span>{text()}</span>
          <Show when={props.paste.notice().type !== "gone"}>
            <button
              type="button"
              class="text-v2-text-text-base underline underline-offset-2"
              onClick={() => props.paste.undo()}
            >
              {language.t("composer.secret.undo")}
            </button>
          </Show>
        </div>
      )}
    </Show>
  )
}
