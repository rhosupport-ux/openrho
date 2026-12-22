import { useDialog } from "@opencode/ui/context/dialog"
import { Show } from "solid-js"
import type { allRefused, Refusal } from "@/providers/models/refused"
import type { ModelSelection } from "@/providers/models/selection"
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import { RHOBEAR, SignInButton } from "./account"
import { accountMeter, API_URL } from "./model"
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
  const platform = usePlatform()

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
          {/* Out of credit on RHOBEAR is a person who is signed in already. */}
          <Show when={props.provider?.id === RHOBEAR && reason() === "credit"} fallback={<SignInButton />}>
            <button type="button" class="rb-btn rb-primary rb-small" onClick={() => platform.openExternal(API_URL)}>
              {language.t("openrho.meter.add")}
            </button>
          </Show>
        </div>
      )}
    </Show>
  )
}

/**
 * At the box when no model is picked because every provider on this computer refused: which ones, before anything is
 * sent, and the ways on. `held` is a message waiting for one that works.
 */
export function AllRefusedNotice(props: {
  directory?: string
  selection?: ModelSelection
  refused: ReturnType<typeof allRefused>
  held: boolean
}) {
  const language = useLanguage()
  const dialog = useDialog()
  const platform = usePlatform()

  // The account's own provider is named with what it has left.
  const name = (row: { id: string; name: string }) =>
    row.id === RHOBEAR && accountMeter(row.name) ? "RHOBEAR" : row.name

  const text = () => {
    if (props.refused.every((row) => row.reason === "key"))
      return language.plural("openrho.refused.all.keys", props.refused.length, {
        providers: props.refused.map(name).join(", "),
      })

    return language.t("openrho.refused.all.mixed", {
      providers: props.refused.map((row) => `${name(row)} (${language.t(`openrho.refused.${row.reason}`)})`).join(", "),
    })
  }

  return (
    <div class="rb-app rb-card rb-pad openrho-refused" data-component="openrho-all-refused" role="status">
      <span class="rb-grow">
        {text()} {props.held && language.t("openrho.refused.all.held")}
      </span>
      <Show
        when={props.refused.some((row) => row.id === RHOBEAR && row.reason === "credit")}
        fallback={<SignInButton label={language.t("openrho.signIn.action")} />}
      >
        <button type="button" class="rb-btn rb-primary rb-small" onClick={() => platform.openExternal(API_URL)}>
          {language.t("openrho.meter.add")}
        </button>
      </Show>
      <button
        type="button"
        class="rb-btn rb-small"
        onClick={() =>
          void dialog.show(() => <DialogPasteKey directory={props.directory} selection={props.selection} />)
        }
      >
        {language.t("openrho.key.title")}
      </button>
    </div>
  )
}
