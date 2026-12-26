import { Button } from "@openrho/ui/button"
import { Icon } from "@openrho/ui/icon"
import { Loader } from "@openrho/ui/loader"
import { Show } from "solid-js"
import { usePlugin } from "@openrho/plugin/gui"
import type { ComputersController } from "./renderer"

/** Covers a routed chat while its computer is away, so the route underneath keeps its place and its draft. */
function ComputerCover(props: { id: string; computers: ComputersController }) {
  const plugin = usePlugin()
  const entry = () => props.computers.entry(props.id)
  const asking = () => props.computers.asking(props.id)

  return (
    <Show when={entry()}>
      {(computer) => (
        <section
          data-component="computer-cover"
          class="flex h-full min-h-0 flex-col items-center justify-center gap-4 overflow-y-auto bg-v2-background-bg-base px-6 py-8 text-center"
        >
          <Icon name="monitor" size="large" class="text-v2-icon-icon-muted" />
          <div class="flex max-w-sm flex-col items-center gap-2" role="status" aria-live="polite">
            <h2 class="text-16-medium text-v2-text-text-base">{plugin.t("away.title")}</h2>
            <bdi dir="auto" class="max-w-full break-all text-13-regular text-v2-text-text-muted">
              {computer().name}
            </bdi>
            <p class="text-13-regular text-v2-text-text-muted">{plugin.t(`away.${computer().away ?? "lost"}`)}</p>
          </div>
          <Button
            variant="neutral"
            disabled={asking()}
            aria-busy={asking()}
            onClick={() => props.computers.retry(props.id)}
          >
            <Show when={asking()}>
              <Loader class="size-3.5" />
            </Show>
            {asking() ? plugin.t("state.connecting") : plugin.t("action.tryAgain")}
          </Button>
        </section>
      )}
    </Show>
  )
}

export default ComputerCover
