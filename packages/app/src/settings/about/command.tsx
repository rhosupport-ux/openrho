import { createEffect, createSignal, Show } from "solid-js"
import { Button, Line, List } from "@/openrho/kit"
import { useT } from "@/openrho/use-t"
import { usePlatform, type CommandLinkStatus } from "@/runtime/platform/platform"

type View =
  | { readonly type: "loading" }
  | { readonly type: "ready"; readonly status: CommandLinkStatus }
  | { readonly type: "busy"; readonly status: CommandLinkStatus; readonly action: "add" | "remove" }
  | { readonly type: "failed" }

/** The command in the terminal: one line, with Add It or Remove It. Nothing when no desktop is behind the window. */
export function CommandLine(props: { active: boolean }) {
  const t = useT()
  const platform = usePlatform()
  const [view, setView] = createSignal<View>({ type: "loading" })

  const status = () => {
    const current = view()

    return current.type === "ready" || current.type === "busy" ? current.status : undefined
  }

  const busy = (action: "add" | "remove") => {
    const current = view()

    return current.type === "busy" && current.action === action
  }

  const read = () => {
    const call = platform.commandLinkStatus

    if (!call) return

    void call().then(
      (value) => setView(value ? { type: "ready", status: value } : { type: "failed" }),
      () => setView({ type: "failed" }),
    )
  }

  // Only while About is on screen: on Windows the answer comes from PowerShell, which a first start does not need.
  createEffect(() => {
    if (props.active) read()
  })

  const run = (action: "add" | "remove") => {
    const current = status()
    const call = action === "add" ? platform.addCommandLink : platform.removeCommandLink

    if (!current || !call) return

    setView({ type: "busy", status: current, action })
    void call().then(
      (value) => setView(value ? { type: "ready", status: value } : { type: "failed" }),
      // Nothing changed on the disk; say what was true before the press.
      () => setView({ type: "ready", status: current }),
    )
  }

  const title = (value: CommandLinkStatus) => {
    if (value.state === "works") return t("openrho.about.command.works", { command: value.command })

    if (value.state === "own") return t("openrho.about.command.own", { command: value.command })

    if (value.state === "other") return t("openrho.about.command.other")

    if (value.state === "removed") return t("openrho.about.command.removed")

    return t("openrho.about.command.notYet")
  }

  const detail = (value: CommandLinkStatus) => {
    if (value.state === "other") return <code class="font-mono" dir="ltr">{value.blocked}</code>

    if (value.state === "works" || value.state === "own") return <code class="font-mono" dir="ltr">{value.path}</code>

    if (value.state === "removed") return t("openrho.about.command.removed.text")

    if (!value.line) return undefined

    return (
      <>
        <span>{t("openrho.about.command.path")} </span>
        <code class="font-mono" dir="ltr">{value.line}</code>
      </>
    )
  }

  // A link that is there but not on PATH needs the person's own line; otherwise Add It does the work.
  const canAdd = (value: CommandLinkStatus) =>
    value.state === "removed" || (value.state === "not-yet" && (value.fix === "add" || !value.path))

  const canTake = (value: CommandLinkStatus) =>
    value.state === "works" || (value.state === "not-yet" && value.fix === "path" && !!value.path)

  return (
    <Show when={status()}>
      {(value) => (
        <List>
          <Line
            title={title(value())}
            detail={detail(value())}
            bad={value().state === "other"}
            end={
              <>
                <Show when={canAdd(value())}>
                  <Button small busy={busy("add")} onClick={() => void run("add")}>
                    {t("openrho.about.command.add")}
                  </Button>
                </Show>
                <Show when={canTake(value())}>
                  <Button small busy={busy("remove")} onClick={() => void run("remove")}>
                    {t("openrho.about.command.take")}
                  </Button>
                </Show>
              </>
            }
          />
        </List>
      )}
    </Show>
  )
}
