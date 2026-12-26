import { Plugin, Slot } from "@openrho/plugin/gui"
import { createSignal, Show } from "solid-js"
import { Pages } from "./contract"
import en from "./en"
import { main } from "./main"

/** One button above the page beside the chat, there only while a page made here is on screen. */
const setup: Plugin.Setup = (ctx) => {
  const pages = ctx.main(Pages)
  const [busy, setBusy] = createSignal(false)

  const failed = (title: "failed" | "unopened") => (error: unknown) =>
    void ctx.toast.show({
      title: ctx.t(title),
      description: error instanceof Error ? error.message : String(error),
      variant: "error",
    })

  const save = async () => {
    setBusy(true)
    try {
      const result = await pages.save()
      if (result === "none") ctx.toast.show({ title: ctx.t("none") })
    } catch (error) {
      failed("failed")(error)
    } finally {
      setBusy(false)
    }
  }

  ctx.add(Slot, {
    at: "session.panel.end",
    render: () => (
      // A note would cover the page, and the app hides a covered page: this row would go with it.
      <Show when={(pages.state() ?? "none") !== "none"}>
        <Show when={pages.state() === "saved"}>
          <ctx.ui.Button size="small" onClick={() => void pages.open().catch(failed("unopened"))}>
            {ctx.t("open")}
          </ctx.ui.Button>
        </Show>
        <ctx.ui.Button size="small" busy={busy()} onClick={() => void save()}>
          {ctx.t("save")}
        </ctx.ui.Button>
      </Show>
    ),
  })
}

export default Plugin.define({ i18n: { en }, setup, main })
