import type { FormInfo } from "@openrho/client/promise"
import { createSignal, onMount } from "solid-js"
import { usePlatform } from "@/runtime/platform/platform"
import { useServerSDK } from "@/runtime/server/client"
import { useData } from "@/runtime/server/current"
import { useLanguage } from "@/runtime/i18n/language"
import { guardCard } from "@/session/requests/card-guard"
import { createElicitationDock } from "@/session/requests/elicitation-controller"
import { Button } from "../kit"
import { Logo } from "../logo"
import { useT } from "../use-t"
import "./guard.css"

type Request = Parameters<typeof createElicitationDock>[0]["request"] extends () => infer R ? R : FormInfo

/** The connector an agent has just added waits for its sign-in: this form names it. */
export const connectorOf = (request: { metadata?: { readonly [key: string]: unknown } }) =>
  typeof request.metadata?.connector === "string" ? request.metadata.connector : undefined

/** One press opens the browser; the card goes by itself once the sign-in is there. */
export function ConnectorSignIn(props: { request: Request; name: string; onSubmit: () => void }) {
  const t = useT()
  const platform = usePlatform()
  const [opened, setOpened] = createSignal(false)

  const dock = createElicitationDock({
    sdk: useServerSDK(),
    forms: useData().session.form,
    language: useLanguage(),
    request: () => props.request,
    onSubmit: props.onSubmit,
  })

  const url = () => {
    const field = props.request.fields.find((item) => item.type === "external")

    return field?.type === "external" ? field.url : undefined
  }

  const open = () => {
    const address = url()

    if (!address) return
    void platform.openExternal(address)
    setOpened(true)
  }

  let box!: HTMLDivElement

  onMount(() => guardCard(box))

  return (
    <div
      ref={box}
      class="rb-app or-guard"
      data-component="openrho-connector-sign-in"
      role="group"
      aria-label={props.name}
    >
      <div class="or-guard-top or-guard-app">
        <Logo name={props.name} />
        <h2>{t("openrho.guard.app.title", { name: props.name })}</h2>
      </div>
      <p class="or-guard-note" aria-live="polite">
        {t(opened() ? "openrho.guard.app.waits" : "openrho.guard.app.text", { name: props.name })}
      </p>
      <div class="or-guard-app-end">
        <Button kind={opened() ? "plain" : "primary"} onClick={open}>
          {t(opened() ? "openrho.guard.app.again" : "openrho.guard.app.open", { name: props.name })}
        </Button>
        <Button kind="plain" disabled={dock.busy()} onClick={dock.dismiss}>
          {t("openrho.guard.app.later")}
        </Button>
      </div>
    </div>
  )
}
