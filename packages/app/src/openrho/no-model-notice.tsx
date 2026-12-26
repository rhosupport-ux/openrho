import { useDialog } from "@openrho/ui/context/dialog"
import { createSignal, Show } from "solid-js"
import type { ModelSelection } from "@/providers/models/selection"
import { useLanguage } from "@/runtime/i18n/language"
import { SignInButton } from "./account"
import { useArrivingModels, useStuckModels } from "./arriving-models"
import { DialogPasteKey } from "./paste-key"
import "./openrho.css"

/**
 * Over the composer after a message that no model could take: why it did not go, and the ways on. It stays until a
 * model is there, and the message stays in the box.
 */
export function NoModelNotice(props: { directory?: string; selection?: ModelSelection }) {
  const language = useLanguage()
  const dialog = useDialog()
  const models = useArrivingModels(() => props.directory)
  const [reading, setReading] = createSignal(false)
  const signedIn = models.arriving
  const stuck = useStuckModels(models.arriving)

  // The model this chat was on is gone while others are here: picking one is the way on, not a sign-in.
  const gone = () => {
    const key = props.selection?.key()

    return key && !props.selection?.current() && props.selection?.list().length ? key.modelID : undefined
  }

  const again = async () => {
    setReading(true)
    await models.ask()
    setReading(false)
  }

  return (
    <div class="rb-app rb-card rb-pad openrho-refused" data-component="openrho-no-model" role="alert">
      <span class="rb-grow">
        {gone()
          ? language.t("openrho.noModel.gone", { model: gone()! })
          : language.t(
              models.elsewhere()
                ? "openrho.noModel.elsewhere"
                : stuck()
                  ? "openrho.noModel.stuck"
                  : signedIn()
                    ? "openrho.noModel.signedIn"
                    : "openrho.noModel.signedOut",
            )}
      </span>
      <Show when={!gone()}>
        <Show
          when={models.elsewhere() || (signedIn() && !stuck())}
          fallback={<SignInButton label={stuck() ? language.t("openrho.noModel.signInAgain") : undefined} />}
        >
          <button type="button" class="rb-btn rb-primary rb-small" disabled={reading()} onClick={() => void again()}>
            {language.t("openrho.noModel.again")}
          </button>
        </Show>
      </Show>
      <Show when={!models.elsewhere()}>
        <button
          type="button"
          class="rb-btn rb-small"
          onClick={() =>
            void dialog.show(() => <DialogPasteKey directory={props.directory} selection={props.selection} />)
          }
        >
          {language.t("openrho.key.title")}
        </button>
      </Show>
    </div>
  )
}
