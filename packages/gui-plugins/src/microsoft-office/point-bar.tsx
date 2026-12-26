import { createSignal, onCleanup, Show, type JSX } from "solid-js"
import { makeEventListener } from "@solid-primitives/event-listener"
import { usePlugin } from "@openrho/plugin/gui"
import { Button } from "@openrho/ui/button"
import { uuid } from "@openrho/util/uuid"
import { pointed, type Pointed } from "./pointed"
import { pointSender } from "./point-send"
import { boxOf, lineAt, type SlideLine } from "./slide-lines"

/**
 * Under a viewer: what is pointed at, a box for what should change there, and Add or Send. It puts the same kind of note
 * into the chat as a comment on a page in the built-in browser does.
 */
export function PointBar(props: {
  label: string | undefined
  part: () => Promise<Pointed> | Pointed
  onClose: () => void
}) {
  const ctx = usePlugin()
  const [text, setText] = createSignal("")

  const sender = pointSender({
    part: () => props.part(),
    session: () => ctx.sessions.current()?.key,
    deliver: (part, comment, send) => {
      const composer = ctx.screen.current()?.composer

      if (!composer) return false
      const commentID = uuid()
      composer.attach({ type: "note", origin: ctx.id, commentID, icon: "select-element", ...part, comment })

      if (send) composer.send(commentID)

      return true
    },
  })

  const close = () => {
    setText("")
    props.onClose()
  }

  const put = async (send: boolean) => {
    if (await sender.put(text().trim(), send)) close()
  }

  return (
    <Show when={props.label}>
      <form
        data-point-bar
        class="flex shrink-0 items-center gap-2 border-t border-v2-border-border-muted px-2 py-1.5"
        onSubmit={(event) => {
          event.preventDefault()
          void put(true)
        }}
      >
        <bdi class="max-w-[35%] shrink-0 truncate text-12-regular text-v2-text-text-muted">{props.label}</bdi>
        <input
          type="text"
          class="h-7 min-w-0 flex-1 rounded-md border border-v2-border-border-muted bg-transparent px-2 text-13-regular text-text-strong outline-none focus-visible:border-v2-border-border-focus"
          aria-label={`${ctx.t("point.placeholder")} ${props.label}`}
          placeholder={ctx.t("point.placeholder")}
          value={text()}
          onInput={(event) => setText(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key !== "Escape") return
            event.stopPropagation()
            sender.cancel()
            close()
          }}
        />
        <Button type="button" size="small" variant="outline" disabled={!text().trim()} onClick={() => void put(false)}>
          {ctx.t("point.add")}
        </Button>
        <Button type="submit" size="small" disabled={!text().trim()}>
          {ctx.t("point.send")}
        </Button>
      </form>
    </Show>
  )
}

/** One slide's lines of words, with the slide's size in the same units. */
type SlideText = { readonly lines: readonly SlideLine[]; readonly width: number; readonly height: number }

/**
 * What is held: its words, its page, and what to mark: the selected words, or a box on the page, in percent and turned
 * by so many degrees.
 */
type Held = { text: string; page: number; range?: Range; box?: [number, number, number, number, number?] }

/**
 * Pages whose words can be pointed at: the words selected on a page, or a line of a slide or the slide itself clicked
 * on. The part is held, and stays marked, after the selection goes, because putting the cursor in the box ends it.
 */
export function PointPages(props: {
  path: string
  slides: boolean
  /** The pages are laid out for the pane, so a page's number says nothing about the document. */
  unnumbered?: boolean
  /** A slide's lines of words, by its index; slides have no text to select. */
  lines?: (index: number) => Promise<SlideText>
  children: JSX.Element
}) {
  let frame!: HTMLDivElement
  let clicks = 0
  const [held, setHeld] = createSignal<Held>()
  let unmark = () => {}

  // The mark on the page and the words held for the box always change together.
  const hold = (next: Held | undefined) => {
    unmark()
    unmark = next ? markOn(next) : () => {}

    setHeld(next)
  }

  const markOn = (now: Held) => {
    if (now.range) {
      const mark = new Highlight(now.range)

      CSS.highlights.set("pointed", mark)

      return () => void (CSS.highlights.get("pointed") === mark && CSS.highlights.delete("pointed"))
    }

    const page = frame.querySelector(`[data-page="${now.page - 1}"]`)

    if (!page || !now.box) return () => {}

    const mark = document.createElement("div")
    const [left, top, width, height, degrees = 0] = now.box

    mark.dataset.pointed = ""
    mark.className = "pointer-events-none absolute rounded-sm border-2 border-[rgb(0_120_215)] bg-[rgb(0_120_215/0.15)]"
    Object.assign(mark.style, {
      left: `${left}%`,
      top: `${top}%`,
      width: `${width}%`,
      height: `${height}%`,
      transform: `rotate(${degrees}deg)`,
    })
    page.append(mark)

    return () => mark.remove()
  }

  onCleanup(() => unmark())

  const pageOf = (node: Node | null) => {
    const element = node instanceof Element ? node : node?.parentElement
    const page = element?.closest<HTMLElement>("[data-page]")

    return page && frame.contains(page) ? { element: page, number: Number(page.dataset.page) + 1 } : undefined
  }

  makeEventListener(document, "selectionchange", () => {
    const selection = document.getSelection()

    if (!selection || selection.isCollapsed) return
    const page = pageOf(selection.anchorNode)
    const text = selection.toString().trim()

    if (page && text) hold({ text, page: page.number, range: selection.getRangeAt(0).cloneRange() })
  })

  // The slide at once, then the line under the pointer as soon as the deck says where its lines stand.
  const point = async (element: HTMLElement, page: number, x: number, y: number) => {
    const click = ++clicks
    const rect = element.getBoundingClientRect()

    hold({ text: "", page, box: [0, 0, 100, 100] })
    const slide = await props.lines?.(page - 1).catch(() => undefined)

    if (!slide || click !== clicks || held()?.page !== page) return

    const line = lineAt(
      slide.lines,
      ((x - rect.left) / rect.width) * slide.width,
      ((y - rect.top) / rect.height) * slide.height,
    )

    if (!line) return

    const box = boxOf(line)

    hold({
      text: line.text,
      page,
      box: [
        (box.left / slide.width) * 100,
        (box.top / slide.height) * 100,
        (box.width / slide.width) * 100,
        (box.height / slide.height) * 100,
        box.degrees,
      ],
    })
  }

  const part = () => {
    const now = held()!

    return pointed(
      props.slides
        ? { kind: "slide", path: props.path, slide: now.page, text: now.text || undefined }
        : { kind: "text", path: props.path, text: now.text, page: props.unnumbered ? undefined : now.page },
    )
  }

  return (
    <div
      ref={frame}
      class="flex min-h-0 flex-1 flex-col"
      onClick={(event) => {
        if (event.target instanceof Element && event.target.closest("[data-point-bar]")) return

        if (!(document.getSelection()?.isCollapsed ?? true)) return
        // SAFETY: a click inside this frame has a node as its target.
        const page = pageOf(event.target as Node)

        // A click without a selection means the slide itself; on a page of words it lets the held words go.
        if (props.slides && page) return void point(page.element, page.number, event.clientX, event.clientY)
        hold(undefined)
      }}
    >
      {props.children}
      <PointBar label={held() && part().label} part={part} onClose={() => hold(undefined)} />
    </div>
  )
}
