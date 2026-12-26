import { createEffect, createSignal, on, onCleanup, onMount } from "solid-js"
import { observeReducedMotion, prefersReducedMotion } from "@openrho/ui/motion"
import { mount, type SymbolState } from "../../vendor/rhobear-design/parts/state-symbols/state-symbols.js"
import "../../vendor/rhobear-design/parts/state-symbols/state-symbols.css"

/**
 * The hand-drawn symbol of what a chat or agent is doing (line 112). It draws itself when its row is pointed at; the words
 * beside it, or `label` where there are none, carry the meaning. Not known draws nothing.
 */
export function StateSymbol(props: { state: SymbolState | "unknown"; size?: number; label?: string }) {
  let place!: HTMLSpanElement
  let symbol: ReturnType<typeof mount> | undefined
  const size = () => props.size ?? 16
  // A row is mounted before its chat works, so the setting is read at every update, not once at mount; this counts its
  // changes so that turning Reduce motion on also reaches a symbol that is already moving.
  const [motion, setMotion] = createSignal(0)

  onMount(() => {
    symbol = mount(place, { state: props.state, size: size(), still: prefersReducedMotion() })
  })
  createEffect(
    on(
      [() => props.state, size, motion],
      ([state, size]) => symbol?.update({ state, size, still: prefersReducedMotion() }),
      { defer: true },
    ),
  )
  onCleanup(observeReducedMotion(() => setMotion((count) => count + 1)))
  onCleanup(() => symbol?.destroy())

  return (
    <span
      ref={place}
      class="openrho-state-symbol"
      role={props.label ? "img" : undefined}
      aria-label={props.label}
      aria-hidden={props.label ? undefined : "true"}
    />
  )
}
