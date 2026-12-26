import { Button } from "@openrho/ui/button"
import { useI18n } from "@openrho/ui/context/i18n"
import { createEffect, on, Show } from "solid-js"
import { McpAppYes } from "./mcp-app-yes"

/** A key or a click made while the card was still coming up was meant for what was there before, as on the guard's card. */
const SETTLE_MS = 700

/** Asks before a connector's panel runs: who made it, that it is a page of theirs, and what a yes gives. */
export function McpAppAsk(props: {
  sessionID: string
  server: string
  /** The connector as the app names it. */
  name: string
  /** Undefined while the app does not know the connector. Without a host it runs on this computer. */
  maker?: { readonly host?: string }
}) {
  const i18n = useI18n()
  let shown = Infinity

  const said = () => McpAppYes.said(props.sessionID, props.server, props.maker?.host)

  const early = () => performance.now() - shown < SETTLE_MS

  const answer = (yes: boolean) => () => {
    if (!early()) McpAppYes.say(props.sessionID, props.server, props.maker?.host, yes)
  }

  const made = () => {
    if (!props.maker) return i18n.t("ui.mcpApp.makerUnknown")

    return props.maker.host ? i18n.t("ui.mcpApp.maker", { host: props.maker.host }) : i18n.t("ui.mcpApp.makerHere")
  }

  // Tab and a click choose; of the keys only Enter gives, once for each press.
  const key = (event: KeyboardEvent) => {
    if (event.key === " " || (event.key === "Enter" && (event.repeat || early()))) event.preventDefault()
  }

  // The line after a no has a button too, and the second half of a double click must not press it.
  createEffect(on(said, () => (shown = performance.now())))

  return (
    <div data-component="mcp-app">
      <Show
        when={said() === undefined}
        fallback={
          <div data-slot="mcp-app-status" onKeyDown={key}>
            <span>{i18n.t("ui.mcpApp.declined", { server: props.name })}</span>
            <Button size="small" variant="ghost" onClick={answer(true)}>
              {i18n.t("ui.mcpApp.yes")}
            </Button>
          </div>
        }
      >
        <div
          data-slot="mcp-app-ask"
          role="group"
          aria-label={i18n.t("ui.mcpApp.ask", { server: props.name })}
          onKeyDown={key}
        >
          <strong>{i18n.t("ui.mcpApp.ask", { server: props.name })}</strong>
          <span>
            {made()} {i18n.t("ui.mcpApp.gives")}
          </span>
          <div data-slot="mcp-app-answers">
            <Button size="small" variant="neutral" onClick={answer(true)}>
              {i18n.t("ui.mcpApp.yes")}
            </Button>
            <Button size="small" variant="ghost" onClick={answer(false)}>
              {i18n.t("ui.mcpApp.no")}
            </Button>
          </div>
        </div>
      </Show>
    </div>
  )
}
