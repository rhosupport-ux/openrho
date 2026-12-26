import { createEffect, createMemo, createSignal, on, onCleanup, Show } from "solid-js"
import { useDialog } from "@openrho/ui/context/dialog"
import { usePlatform } from "@/runtime/platform/platform"
import { SUPPORT_URL } from "../model"
import { useBuy } from "../buy"
import { goTo } from "../go"
import { useCopy } from "../shared"
import { DialogPasteKey } from "../paste-key"
import { useProviders } from "@/providers/catalog/providers"
import { providerName } from "../who-pays"
import { useT } from "../use-t"
import catalog from "./errors.json"
import { describeError, errorDetails } from "./errors"
import "./errors.css"

export function OpenRhoErrorNotice(props: {
  cause: unknown
  provider?: string
  at?: number
  directory?: string
  retry?: { attempt: number; next: number }
  onRetry?: () => Promise<void> | void
  onStop?: () => void
  onGoOn?: (model: { providerID: string; modelID: string }) => Promise<void> | void
  onChooseModel?: () => void
}) {
  const t = useT()
  const dialog = useDialog()
  const platform = usePlatform()
  const buy = useBuy()
  const clipboard = useCopy()
  const [trying, setTrying] = createSignal(false)
  const [now, setNow] = createSignal(Date.now())

  createEffect(
    on(
      () => props.retry?.next,
      (next) => {
        if (next === undefined) return
        setNow(Date.now())
        const timer = setInterval(() => setNow(Date.now()), 1000)
        onCleanup(() => clearInterval(timer))
      },
    ),
  )

  const providers = useProviders(() => props.directory)

  const name = () => {
    const known = props.provider ? providers.all().get(props.provider) : undefined

    return known && providerName(known)
  }

  const modelName = (id: string) => (props.provider ? providers.all().get(props.provider)?.models[id]?.name : undefined)

  const view = createMemo(() =>
    describeError(props.cause, {
      modelName,
      name: name(),
      provider: props.provider,
      at: props.at,
      retry: props.retry ? { ...props.retry, now: now() } : undefined,
      translate: t,
    }),
  )

  // An older failure has no way on any more: the chat went on after it.
  const button = () => {
    const shown = view().button

    if (shown?.action === "go-on" && !props.onGoOn) return

    if (shown?.action === "choose-model" && !props.onChooseModel) return

    return shown
  }

  const busy = (work: Promise<void> | void) => {
    setTrying(true)
    void Promise.resolve(work).finally(() => setTrying(false))
  }

  const act = () => {
    const action = view().button?.action
    const other = view().other

    if (action === "go-on" && other && props.provider)
      return busy(props.onGoOn?.({ providerID: props.provider, modelID: other }))

    if (action === "choose-model") return props.onChooseModel?.()

    if (action === "change-key") return void dialog.show(() => <DialogPasteKey directory={props.directory} />)

    if (action === "add-credit") return void buy()

    if (action === "see-plans") return goTo("plans")

    if (action === "report") return void platform.openExternal(SUPPORT_URL)
  }

  return (
    <section
      class="rb-app rb-card rb-pad openrho-error"
      data-component="openrho-error"
      data-tone={view().tone}
      role={props.retry || view().tone === "warning" ? "status" : "alert"}
      aria-live={props.retry ? "off" : undefined}
    >
      <div class="openrho-error-copy">
        <strong>{view().message}</strong>
        <Show when={view().quote}>{(quote) => <p class="openrho-error-quote">“{quote()}”</p>}</Show>
        <p>{view().action}</p>
      </div>
      <div class="openrho-error-actions">
        <Show when={button()}>
          {(button) => (
            <button
              type="button"
              class="rb-btn rb-small"
              classList={{ "rb-primary": button().action !== "report" }}
              disabled={trying()}
              onClick={act}
            >
              {button().label}
            </button>
          )}
        </Show>
        <Show when={!props.retry && props.onRetry}>
          {(retry) => (
            <button
              type="button"
              class="rb-btn rb-small"
              classList={{ "rb-primary": !button() || button()?.action === "report" }}
              disabled={trying()}
              onClick={() => busy(retry()())}
            >
              {view().retryLabel ?? t("openrho.panel.retry")}
            </button>
          )}
        </Show>
        <Show when={view().canStop && props.onStop}>
          {(stop) => (
            <button type="button" class="rb-btn rb-small" onClick={() => stop()()}>
              {t(catalog.retry.stopKey)}
            </button>
          )}
        </Show>
        <button
          type="button"
          class="rb-btn rb-small"
          onClick={() =>
            void clipboard.copy(
              errorDetails(props.cause, {
                modelName,
                name: name(),
                provider: props.provider,
                at: props.at,
                retry: props.retry ? { ...props.retry, now: now() } : undefined,
                translate: t,
              }),
            )
          }
        >
          {t(catalog.ui.copyKey)}
        </button>
      </div>
      <div class="openrho-error-details">
        <small>{view().details}</small>
        <span class="rb-grow" />
        <small role="status">{clipboard.message()}</small>
      </div>
    </section>
  )
}
