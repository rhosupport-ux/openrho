import type { BubbleBridge } from "../shared"

declare global {
  interface Window {
    bubble: BubbleBridge
  }
}

const find = (selector: string) => {
  const found = document.querySelector<HTMLElement>(selector)

  if (!found) throw new Error(`bubble.html is missing ${selector}`)

  return found
}

const card = find("#card")

const parts = { open: find("#open"), close: find("#close"), name: find("#name"), what: find("#what"), detail: find("#detail"), more: find("#more") }

const write = (part: HTMLElement, words: string) => {
  part.textContent = words
  part.hidden = !words
}

const seen = { id: "" }

window.bubble.onNote(({ note, more, side, close }) => {
  seen.id = note.id
  // The chat's name leads; news about no chat has only its title.
  write(parts.name, note.message || note.title)
  write(parts.what, note.message ? note.title : "")
  write(parts.detail, note.detail)
  write(parts.more, more)
  parts.close.setAttribute("aria-label", close)
  card.dataset.side = side
  card.toggleAttribute("data-asks", note.asks)
  window.bubble.gesture({ type: "height", height: document.body.scrollHeight })
})

parts.open.addEventListener("click", () => window.bubble.gesture({ type: "open", id: seen.id }))

parts.close.addEventListener("click", () => window.bubble.gesture({ type: "close" }))

window.bubble.gesture({ type: "ready" })
