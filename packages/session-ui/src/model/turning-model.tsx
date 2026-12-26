import { createSignal, onCleanup, onMount, Show } from "solid-js"
import { Loader } from "@openrho/ui/loader"

export { isModelFile, sizeLabel } from "./stl"

/**
 * An STL file, shown turning. With `hands` it can be dragged round and come closer. The 3D engine loads only when a
 * model shows. A file that cannot be drawn leaves `fallback` in its place.
 */
export default function TurningModel(props: {
  load: (signal: AbortSignal) => Promise<ArrayBuffer | undefined>
  label: string
  hands?: boolean
  class?: string
  fallback?: string
  onShown?: (model: { triangles: number; size: readonly number[] }) => void
  /** "no-drawing": the file is fine, this machine cannot draw 3D. */
  onFail?: (why: "no-shape" | "no-drawing") => void
}) {
  let canvas!: HTMLCanvasElement
  const [state, setState] = createSignal<"loading" | "shown" | "failed">("loading")

  onMount(() => {
    const gone = new AbortController()
    let stop = () => {}

    onCleanup(() => {
      gone.abort()
      stop()
    })

    void Promise.all([import("./turning"), props.load(gone.signal)])
      .then(([engine, bytes]) => {
        if (gone.signal.aborted) return
        const model = bytes ? engine.turnModel(canvas, bytes, { hands: props.hands }) : "no-shape"

        if (model === "no-shape" || model === "no-drawing") {
          setState("failed")
          props.onFail?.(model)

          return
        }

        stop = model.stop
        setState("shown")
        props.onShown?.(model)
      })
      .catch(() => {
        if (gone.signal.aborted) return
        setState("failed")
        props.onFail?.("no-shape")
      })
  })

  return (
    <div class={`relative flex min-h-0 min-w-0 items-center justify-center ${props.class ?? ""}`} data-slot="model">
      <canvas ref={canvas} class="absolute inset-0 size-full" role="img" aria-label={props.label} />
      <Show when={state() === "loading"}>
        <Loader />
      </Show>
      <Show when={state() === "failed"}>
        <span class="relative px-2 text-center text-12-regular text-v2-text-text-muted">
          {props.fallback ?? props.label}
        </span>
      </Show>
    </div>
  )
}
