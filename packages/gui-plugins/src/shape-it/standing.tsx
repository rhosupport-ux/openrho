import { createSignal, onCleanup, onMount, Show } from "solid-js"
import { createKeyed, usePlugin } from "@openrho/plugin/gui"
import type { FileViewerProps } from "@openrho/plugin/gui/file"
import { Button } from "@openrho/ui/button"
import { sizeLabel } from "@openrho/session-ui/turning-model"
import { getFilename } from "@openrho/util/path"
import type ModelEditor from "./index"
import { ModelProblem, readModel } from "./reader"
import { standModel, type Standing } from "./read-model"
import { stand } from "./stand"

/** The finished model on the panel's own ground, turnable, with the one button that opens the editor. */
export default function StandingModel(props: FileViewerProps & { onOpen(): void; onPrint(): void }) {
  const ctx = usePlugin<typeof ModelEditor>()

  // One set of bytes is one drawing; a file read again takes the old one's place once it is ready.
  const [standing, setStanding] = createSignal<Standing>()
  const [shown, setShown] = createSignal(false)

  createKeyed(
    () => props.bytes,
    (bytes) => {
      const gone = new AbortController()

      onCleanup(() => gone.abort())
      void readModel(getFilename(props.path), bytes, gone.signal)
        .then(standModel)
        .then((next) => !gone.signal.aborted && setStanding(next))
        // oxlint-disable-next-line anti-slop/no-unknown-parameters -- the picture and glTF readers reject with an opaque value
        .catch((error: unknown) => {
          if (gone.signal.aborted) return
          props.onError((error instanceof ModelProblem && error.message) || ctx.t("problem.format"))
        })
    },
  )

  return (
    <div data-slot="shape-it" class="relative flex min-h-0 flex-1 flex-col">
      <Show when={standing()} keyed>
        {(standing) => (
          <Drawing
            label={getFilename(props.path)}
            model={standing.model}
            onShown={(size) => {
              setShown(true)
              props.onDetails([sizeLabel(size), ...(standing.parts > 1 ? [ctx.plural("parts", standing.parts)] : [])])
            }}
            onFail={() => props.onError(ctx.t("problem.graphics"))}
          />
        )}
      </Show>
      <Show when={!shown()}>
        <div class="shape-it-skeleton" role="status" aria-label={ctx.t("loading")} />
      </Show>
      <div class="pointer-events-none absolute inset-x-0 bottom-5 flex justify-center gap-2">
        <Button
          class="pointer-events-auto"
          variant="submit"
          size="large"
          disabled={!shown()}
          onClick={() => props.onOpen()}
        >
          {ctx.t("open")}
        </Button>
        <Button
          class="pointer-events-auto"
          variant="neutral"
          size="large"
          disabled={!shown()}
          onClick={() => props.onPrint()}
        >
          {ctx.t("print")}
        </Button>
      </div>
    </div>
  )
}

/** One model on a canvas of its own: a canvas whose drawing was stopped never draws again. */
function Drawing(props: {
  model: Standing["model"]
  label: string
  onShown(size: readonly [number, number, number]): void
  onFail(): void
}) {
  let canvas!: HTMLCanvasElement
  const [shown, setShown] = createSignal(false)

  onMount(() => {
    const drawn = stand(canvas, props.model)

    if (!drawn) return props.onFail()
    onCleanup(() => drawn.stop())
    setShown(true)
    props.onShown(drawn.size)
  })

  return (
    <canvas
      ref={canvas}
      data-shown={shown() || undefined}
      class="absolute inset-0 size-full"
      role="img"
      aria-label={props.label}
    />
  )
}
