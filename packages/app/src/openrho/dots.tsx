import { onCleanup, onMount } from "solid-js"
import { mount } from "../../vendor/rhobear-design/parts/dot-loading/dot-loading.js"
import drawing from "../../vendor/rhobear-design/parts/place-signs/drawing.js"

type Thing = "file" | "page" | "folder" | "picture" | "part" | "phone"

// SAFETY: the part takes a figure of our own as well as a name; the types read from its source say only the name.
const stand = mount as (
  element: HTMLElement,
  options: { thing: Thing | { d: string[] }; label?: string; delay?: number },
) => { destroy(): void }

/** Our loading screen: what is coming stands in our dots before a calm wave. A wait under 300 ms shows nothing. */
export function DotLoading(props: { thing: Thing; label: string; class?: string }) {
  let box!: HTMLDivElement

  onMount(() => onCleanup(stand(box, { thing: props.thing, label: props.label }).destroy))

  return <div ref={box} data-component="dot-loading" class={props.class} style={{ color: "var(--rb-muted)" }} />
}

/** An empty place: its own sign from the side bar, in the same dots. A picture, not a wait. */
export function DotPlace(props: { sign: keyof typeof drawing.symbols }) {
  let box!: HTMLDivElement

  onMount(() => {
    const d = drawing.symbols[props.sign].big.strokes.map((stroke: { d: string }) => stroke.d)

    onCleanup(stand(box, { thing: { d }, delay: 0 }).destroy)
  })

  return (
    <div
      ref={box}
      data-component="dot-place"
      aria-hidden="true"
      class="h-28 w-full max-w-[260px]"
      style={{ color: "var(--rb-muted)" }}
    />
  )
}
