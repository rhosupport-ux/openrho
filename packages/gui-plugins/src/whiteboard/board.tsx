import { createMemo, onCleanup, onMount, Show } from "solid-js"
import { createKeyed, usePlugin } from "@openrho/plugin/gui"
import type { FileViewerProps } from "@openrho/plugin/gui/file"
import { Living } from "../living/contract"
import { readScene } from "./scene"
import { mountWhiteboard, type WhiteboardHandle } from "./view"

/**
 * The plain element React mounts into. Solid owns the panel; React owns everything inside this one element, so the
 * app's own renderer never sees React's JSX.
 */
export default function WhiteboardBoard(props: FileViewerProps) {
  const ctx = usePlugin()
  let host: HTMLDivElement | undefined
  let board: WhiteboardHandle | undefined

  // The living color stands behind a plain white board only; a board color somebody chose stays as it is.
  const plain = createMemo(() => (readScene(props.bytes).appState.viewBackgroundColor ?? "#ffffff") === "#ffffff")

  onMount(() => {
    if (!host) return

    board = mountWhiteboard(host, {
      bytes: props.bytes,
      save: props.save,
      read: props.read,
      openLink: (href) => {
        // Only http, https and mail get this far (`scene.ts`), and the person's own browser or mail opens them.
        ctx.system.openExternal(href)
      },
      words: {
        loading: ctx.t("loading"),
        name: ctx.t("name"),
        notSaved: ctx.t("notSaved"),
        problem: ctx.t("problem.format"),
      },
    })
  })

  // A reloaded file reaches the same React board, so its place and zoom stay where the person left them.
  createKeyed(
    () => props.bytes,
    (bytes) => board?.setBytes(bytes),
  )

  onCleanup(() => board?.dispose())

  return (
    <div class="relative flex min-h-0 flex-1 flex-col">
      <Show when={plain()}>
        <Living />
      </Show>
      <div
        ref={host}
        data-slot="whiteboard"
        data-living={plain() || undefined}
        class="relative flex min-h-0 flex-1 flex-col"
      />
    </div>
  )
}
