/** How long a new chat may take to stand on the screen before the log says so. */
const SLOW_MS = 1_500

/** A press that became no click this long after the finger went down never will. */
const CLICK_MS = 1_000

/** What the page looks like at that moment, without a word of any chat. */
const scene = () => ({
  focus: document.hasFocus(),
  visible: document.visibilityState,
  menu: !!document.querySelector('[role="menu"], [role="listbox"]'),
  dialog: !!document.querySelector('[role="dialog"]'),
  inert: getComputedStyle(document.body).pointerEvents === "none",
})

/** Writes to the log when a new chat was asked for and does not come. One such press was seen on Windows, 24 December. */
export function watchNewChat(input: { from: string; opened: boolean; there: () => boolean }) {
  if (!input.opened) return console.warn("new chat: nowhere to open it", { from: input.from, ...scene() })

  setTimeout(() => {
    if (!input.there())
      console.warn(`new chat: not on the screen after ${SLOW_MS} ms`, { from: input.from, ...scene() })
  }, SLOW_MS)
}

/** The New chat button: a press that never becomes a click is written to the log with what lay under the pointer. */
export function createPressWatch() {
  let timer: ReturnType<typeof setTimeout> | undefined

  return {
    down(event: PointerEvent) {
      if (event.button !== 0) return
      clearTimeout(timer)
      const at = { x: event.clientX, y: event.clientY }
      timer = setTimeout(() => {
        const under = document.elementFromPoint(at.x, at.y)
        console.warn("new chat: pressed, but no click came", {
          under: under && `${under.tagName}.${under.getAttribute("class") ?? ""}`.slice(0, 80),
          ...scene(),
        })
      }, CLICK_MS)
    },
    click: () => clearTimeout(timer),
  }
}
