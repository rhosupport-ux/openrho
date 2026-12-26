import { createSignal } from "solid-js"
import type { Panel } from "./panel-model"

const [asked, setAsked] = createSignal<{ panel: Panel }>()

let wanted: string | undefined

/** Opens a place of the left bar from anywhere in the window; the shell answers it. `what` is the page inside it. */
export const goTo = (panel: Panel, what?: string) => {
  wanted = what
  setAsked({ panel })
}

export const askedPlace = asked

/** The page a place was asked to open at, once. */
export const takeWhat = () => {
  const what = wanted
  wanted = undefined

  return what
}
