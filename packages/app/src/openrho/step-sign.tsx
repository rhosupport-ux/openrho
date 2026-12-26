import { createEffect, createSignal, on, onCleanup, onMount } from "solid-js"
import { observeReducedMotion, prefersReducedMotion } from "@openrho/ui/motion"
import { mount, type Step } from "../../vendor/rhobear-design/parts/step-signs/step-signs.js"
import "../../vendor/rhobear-design/parts/step-signs/step-signs.css"

/** The design's own signs, and the list of questions, which takes the sign of the other list, what is to do. */
export type Sign = Step | "questions"

/**
 * The hand-drawn sign of what the agent does in this moment, beside the words that say it. It moves only while the step
 * runs; a finished one is still, in the words' ink.
 */
export function StepSign(props: { step: Sign; running?: boolean; size?: number }) {
  let place!: HTMLSpanElement
  let sign: ReturnType<typeof mount> | undefined
  // Read at every update, as the state symbol does, so turning Reduce motion on also reaches a sign already moving.
  const [motion, setMotion] = createSignal(0)

  const options = () => ({
    step: props.step === "questions" ? "todo" : props.step,
    running: props.running ?? false,
    size: props.size ?? 16,
    still: prefersReducedMotion(),
  })

  onMount(() => {
    sign = mount(place, options())
  })
  createEffect(
    on([() => props.step, () => props.running, () => props.size, motion], () => sign?.update(options()), {
      defer: true,
    }),
  )
  onCleanup(observeReducedMotion(() => setMotion((count) => count + 1)))
  onCleanup(() => sign?.destroy())

  return <span ref={place} class="openrho-step-sign" aria-hidden="true" />
}
