import { createSignal, onCleanup, onMount, Show } from "solid-js"
import { makeEventListener } from "@solid-primitives/event-listener"
import { createKeyed, usePlugin } from "@openrho/plugin/gui"
import type { FileViewerProps } from "@openrho/plugin/gui/file"
import { Button } from "@openrho/ui/button"
import { Icon } from "@openrho/ui/icon"
import { IconButton } from "@openrho/ui/icon-button"
import { showToast } from "@openrho/ui/toast"
import { getFilename } from "@openrho/util/path"
import { Living } from "../living/contract"
import type { Door, Mounted, Picked } from "./door"
import type ModelEditor from "./index"
import { keep } from "./keep"
import { pickedNote } from "./picked"
import { plain } from "./plain"

/** One chip for what is picked. The same id every time, so a chip that outlived the app is found again. */
const note = "shape-it-picked"

/** ShapeRho's editor on one file, kept the same on the screen and on disk while an agent works on it too. */
export default function Shaping(
  props: FileViewerProps & {
    door: Door
    save(bytes: Uint8Array): Promise<void>
    print(bytes: Uint8Array): Promise<void>
  },
) {
  const ctx = usePlugin<typeof ModelEditor>()
  const name = getFilename(props.path)
  const [trouble, setTrouble] = createSignal<"file" | "save">()
  const [ready, setReady] = createSignal(false)
  const [full, setFull] = createSignal(false)

  let frame!: HTMLDivElement
  let host!: HTMLDivElement
  let editor: Mounted | undefined
  let kept: ReturnType<typeof keep> | undefined
  // A file that came while the editor was still opening.
  let early: Uint8Array | undefined
  let gone = false
  let noted = false

  const theme = () => (document.documentElement.dataset.colorScheme === "dark" ? "dark" : "light")

  // What is picked stands in the chat's next message as a chip, so "make this thicker" says what "this" is.
  const pick = (parts: readonly Picked[]) => {
    const composer = ctx.screen.current()?.composer

    if (noted) composer?.detach(note)
    noted = !!composer && parts.length > 0

    if (!composer || !noted) return
    composer.attach({
      type: "note",
      origin: ctx.id,
      commentID: note,
      icon: "select-element",
      comment: "",
      subtitle: ctx.t("picked", { name }),
      ...pickedNote(props.path, parts),
    })
  }

  onMount(() => {
    // Left over when the app was closed with a part picked.
    ctx.screen.current()?.composer?.detach(note)
    const opened = props.bytes

    const mounted = props.door.mount(host, {
      bytes: opened,
      name,
      theme: theme(),
      background: false,
      download: false,
      printer: false,
      onChange: () => kept?.changed(),
      onPick: pick,
      onError: (title) => showToast({ variant: "error", title }),
    })

    const solid = new CSSStyleSheet()

    solid.replaceSync(plain)
    host.firstElementChild?.shadowRoot?.adoptedStyleSheets.push(solid)

    const scheme = new MutationObserver(() => mounted.setTheme(theme()))

    editor = mounted
    // Any attribute: the person's palette stands there too, and the lines in 3D read it only when told.
    scheme.observe(document.documentElement, { attributes: true })
    onCleanup(() => scheme.disconnect())

    void mounted.ready
      .then(() => {
        if (gone) return
        kept = keep({
          parts: mounted.parts(),
          bytes: opened,
          hands: mounted,
          read: (bytes) => props.door.read(bytes, name),
          write: (parts) => props.door.write(parts),
          save: props.save,
          disk: props.read,
          onTrouble: (next) => !gone && setTrouble(next),
        })
        setReady(true)

        if (early) kept.receive(early)
      })
      .catch(() => !gone && props.onError(ctx.t("problem.format")))
  })

  createKeyed(
    () => props.bytes,
    (bytes) => {
      if (kept) return kept.receive(bytes)

      if (editor) early = bytes
    },
  )

  onCleanup(() => {
    gone = true
    pick([])
    // Closing takes the parts first; the last save then runs without the editor.
    void kept?.close()
    editor?.dispose()
  })

  // The top layer covers the window without moving the editor in the page, which would start it anew.
  const fill = (on: boolean) => {
    if (on) {
      frame.popover = "manual"
      frame.showPopover()
    } else {
      frame.hidePopover()
      frame.removeAttribute("popover")
    }

    setFull(on)
  }

  makeEventListener(window, "keydown", (event) => {
    if (event.key === "Escape" && full() && !event.defaultPrevented) fill(false)
  })

  const print = async () => {
    // What is on the screen is written first, and the file is what goes to the slicer.
    if (!(await kept?.settled())) return showToast({ variant: "error", title: ctx.t("notSaved") })

    await props.print((await props.read?.()) ?? props.bytes)
  }

  return (
    <div ref={frame} data-slot="shaping" class="relative flex min-h-0 flex-1 flex-col">
      <div class="relative flex min-h-0 min-w-0 flex-1">
        <Living />
        <div ref={host} class="relative min-h-0 min-w-0 flex-1" />
      </div>
      <Show when={!ready()}>
        <div class="shape-it-skeleton" role="status" aria-label={ctx.t("loading")} />
      </Show>
      <div class="flex shrink-0 flex-wrap items-center justify-end gap-2 px-3 py-2">
        <Show when={trouble()}>
          {(kind) => (
            <span role="status" class="me-auto text-12-regular text-v2-text-text-muted">
              {ctx.t(kind() === "save" ? "notSaved" : "halfWritten")}
            </span>
          )}
        </Show>
        <Button size="small" variant="submit" disabled={!ready()} onClick={() => void print()}>
          {ctx.t("print.slicer")}
        </Button>
        <IconButton
          size="small"
          variant="ghost"
          icon={<Icon name={full() ? "collapse" : "expand"} />}
          aria-label={ctx.t(full() ? "full.leave" : "full.enter")}
          onClick={() => fill(!full())}
        />
      </div>
    </div>
  )
}
