import type { OrbBridge } from "../shared"
import { hasGraphicsCard } from "./drawing"
import { createOrbGestures } from "./gestures"
import { createOrb } from "./js/rho1-view.js"
import { createPlainOrb } from "./plain"

declare global {
  interface Window {
    orb: OrbBridge
  }
}

const button = document.querySelector("button")

const canvas = document.querySelector("canvas")

if (!button || !canvas) throw new Error("orb.html is missing its button")

// Asked on a canvas of its own: one that was given a context cannot take another.
const probe = document.createElement("canvas").getContext("webgl2", { failIfMajorPerformanceCaveat: true })

const drawn = hasGraphicsCard(probe)

probe?.getExtension("WEBGL_lose_context")?.loseContext()

const view = drawn ? createOrb(canvas) : createPlainOrb(canvas)

const gestures = createOrbGestures(window.orb.gesture, {
  double: !new URLSearchParams(location.search).has("single"),
})

const point = (event: PointerEvent) => ({ x: event.screenX, y: event.screenY, at: event.timeStamp })

window.orb.onLook((look) => {
  view.visible(look.visible)
  view.state(look.phase)
  view.level(look.level)
  button.setAttribute("aria-label", look.label)
})

button.addEventListener("pointerdown", (event) => {
  if (event.button !== 0) return
  button.setPointerCapture(event.pointerId)
  gestures.down(point(event))
})

button.addEventListener("pointermove", (event) => gestures.move(point(event)))

button.addEventListener("pointerup", (event) => gestures.up(event.timeStamp))

button.addEventListener("pointercancel", gestures.cancel)

// Enter, Space or a screen reader; the pointer already did its work.
button.addEventListener("click", (event) => event.detail === 0 && window.orb.gesture({ type: "talk" }))

button.addEventListener("contextmenu", (event) => {
  event.preventDefault()
  gestures.cancel()
  window.orb.gesture({ type: "off" })
})

window.orb.gesture({ type: "ready" })

// In the orb program a file let go of on the orb opens its chat box with the file in it.
if (new URLSearchParams(location.search).has("single")) {
  const files = (window as Window & { orbFiles?: (files: unknown) => void }).orbFiles
  document.addEventListener("dragover", (event) => event.preventDefault())
  document.addEventListener("drop", (event) => {
    event.preventDefault()
    void Promise.all(
      [...(event.dataTransfer?.files ?? [])].map(async (file) => ({
        name: file.name,
        type: file.type,
        data: new Uint8Array(await file.arrayBuffer()),
      })),
    ).then((dropped) => dropped.length && files?.(dropped))
  })
}
