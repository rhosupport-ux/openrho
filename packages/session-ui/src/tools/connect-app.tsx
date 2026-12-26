import { useI18n } from "@openrho/ui/context/i18n"
import { Option, Schema } from "effect"
import { createMemo, Show } from "solid-js"
import { useData } from "../context"
import type { ToolProps } from "./tool-renderer"

const names = new Map([
  ["gmail", "Gmail"],
  ["googlecalendar", "Google Calendar"],
  ["googledrive", "Google Drive"],
  ["slack", "Slack"],
  ["github", "GitHub"],
  ["notion", "Notion"],
  ["canva", "Canva"],
])

const decodeInput = Schema.decodeUnknownOption(Schema.Struct({ app: Schema.String }))

const decodeMeta = Schema.decodeUnknownOption(Schema.Struct({ status: Schema.Literals(["connected", "skipped"]) }))

/** A job that needs one of the person's apps: the host's card while it waits, then one line saying how it ended. */
export function ConnectAppTool(props: ToolProps & { id?: string }) {
  const data = useData()
  const i18n = useI18n()
  const waiting = () => props.status !== "completed" && props.status !== "error"

  const app = createMemo(() => {
    const slug = Option.getOrUndefined(decodeInput(props.input))?.app ?? ""

    return names.get(slug) ?? slug
  })

  const said = () => {
    if (waiting()) return i18n.t("ui.connectApp.waiting", { app: app() })

    return Option.getOrUndefined(decodeMeta(props.metadata))?.status === "connected"
      ? i18n.t("ui.connectApp.connected", { app: app() })
      : i18n.t("ui.connectApp.skipped", { app: app() })
  }

  return (
    <Show
      when={waiting() ? data.connectApp?.({ callID: props.id }) : undefined}
      fallback={
        <p data-component="transcript-connect-app" class="text-13-regular text-v2-text-text-faint">
          {said()}
        </p>
      }
    >
      {(card) => card()}
    </Show>
  )
}
