// The orb's bar is this app in a small window of the orb's own (`?orb`): the same chat box and answers, nothing else
// around them. The orb owns the window; this page only says how tall its chat box is and when it wants to go.
import "./orb-bar.css"

declare global {
  interface Window {
    orbBar?: { height(px: number): void; close(): void }
  }
}

export const inOrbBar = typeof location !== "undefined" && new URLSearchParams(location.search).has("orb")

export function startOrbBar() {
  if (!inOrbBar) return
  document.documentElement.dataset.orbBar = ""
  reportHeight()
  // Escape closes what is open in the page first; only an Escape nobody took puts the bar away.
  window.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !event.defaultPrevented) window.orbBar?.close()
  })
}

// The chat box grows with what is typed, and a menu or a picker opens above it: the orb's window follows both. While
// one is open it asks for all the room there is, and the orb caps it at the height of the chat.
function reportHeight() {
  let watched: Element | undefined
  let said = 0
  const say = () => {
    // The app keeps shut drawers in the page: only what is open and can be seen counts.
    // With no model yet the app asks for one in a card of its own, which needs the whole chat's room too.
    const open = [
      ...document.querySelectorAll(
        '[role="menu"], [role="listbox"], [role="dialog"], [data-component="openrho-sign-in"]',
      ),
    ].some((item) => !item.closest("[data-closed]") && item.checkVisibility({ visibilityProperty: true }))
    const px = open ? 10_000 : (watched?.getBoundingClientRect().height ?? 0)
    if (px === said) return
    said = px
    window.orbBar?.height(px)
  }
  const sizes = new ResizeObserver(say)
  new MutationObserver(() => {
    const box = document.querySelector('.or-dock, [data-slot="new-session-composer"], [data-slot="composer-morph"]') ?? undefined
    if (box !== watched) {
      if (watched) sizes.unobserve(watched)
      watched = box
      if (box) sizes.observe(box)
    }
    say()
  }).observe(document.documentElement, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["data-closed", "data-expanded"],
  })
}
