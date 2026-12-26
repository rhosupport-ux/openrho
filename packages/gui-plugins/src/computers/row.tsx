import { Button } from "@openrho/ui/button"
import { Loader } from "@openrho/ui/loader"
import { Show } from "solid-js"
import { usePlugin, type ServerRow } from "@openrho/plugin/gui"
import type { ComputersController } from "./renderer"

export default function ComputerRow(props: { row: ServerRow; id: string; computers: ComputersController }) {
  const plugin = usePlugin()
  const entry = () => props.computers.entry(props.id)
  const asking = () => props.computers.asking(props.id)

  return (
    <Show when={entry()}>
      {(computer) => (
        <div class="settings-servers-row">
          <div class="settings-servers-lead">
            <props.row.Indicator
              health={computer().state === "ready" ? props.row.health() : { healthy: false }}
              connecting={asking()}
            />
            <div class="settings-servers-copy">
              <span class="flex min-w-0 items-center gap-1">
                <bdi class="settings-servers-name truncate" dir="auto">
                  {computer().name}
                </bdi>
                <span class="shrink-0 rounded-[3px] border border-v2-border-border-base px-1 py-0.5 text-[9px] leading-none text-v2-text-text-muted">
                  {plugin.t("label")}
                </span>
              </span>
              <Show when={computer().away}>
                {(away) => <span class="settings-servers-meta">{plugin.t(`away.${away()}`)}</span>}
              </Show>
            </div>
          </div>
          <div class="settings-servers-actions">
            <Show when={computer().away || asking()}>
              <Button
                size="small"
                variant="ghost-muted"
                disabled={asking()}
                aria-busy={asking()}
                onClick={() => props.computers.retry(props.id)}
              >
                <Show when={asking()}>
                  <Loader class="size-3.5" />
                </Show>
                {asking() ? plugin.t("state.connecting") : plugin.t("action.tryAgain")}
              </Button>
            </Show>
          </div>
        </div>
      )}
    </Show>
  )
}
