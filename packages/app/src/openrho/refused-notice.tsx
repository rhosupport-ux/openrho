import { useDialog } from "@opencode/ui/context/dialog"
import { Show } from "solid-js"
import type { Refusal } from "@/providers/models/refused"
import type { ModelSelection } from "@/providers/models/selection"
import { useLanguage } from "@/runtime/i18n/language"
import { SignInButton } from "./account"
import { DialogPasteKey } from "./paste-key"
import "./openrho.css"

/**
 * Over a new chat whose model cannot answer, because its provider rejected the key or has no credit and nothing else
 * is connected that works: why, and the two ways on. The chat stays usable, for the person who just topped up.
 */
export function RefusedNotice(props: {
  directory?: string
  /** The provider of the model the chat would use, and what it last refused for. */
  provider?: { id: string; name: string }
  reason: (providerID: string) => Refusal | undefined
  selection?: ModelSelection
}) {
  const language = useLanguage()
  const dialog = useDialog()

  return (
    <Show when={props.provider && props.reason(props.provider.id)}>
      {(reason) => (
        <div class="rb-app rb-card rb-pad openrho-refused" data-component="openrho-refused" role="status">
          <span class="rb-grow">
            {language.t(`openrho.refused.notice.${reason()}`, { provider: props.provider?.name ?? "" })}
          </span>
          <button
            type="button"
            class="rb-btn rb-small"
            onClick={() =>
              void dialog.show(() => <DialogPasteKey directory={props.directory} selection={props.selection} />)
            }
          >
            {language.t("openrho.key.title")}
          </button>
          <SignInButton />
        </div>
      )}
    </Show>
  )
}
