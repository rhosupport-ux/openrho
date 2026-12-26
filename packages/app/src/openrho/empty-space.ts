/** What has a menu of its own on a right click, the system's or ours. */
const OWN_MENU = [
  "a, button, input, textarea, select, label, summary, [contenteditable]:not([contenteditable='false'])",
  "img, svg, picture, video, audio, canvas, iframe, webview, object, embed, pre, code",
  "[role='button'], [role='link'], [role='tab'], [role='option'], [role='textbox'], [role='separator']",
  "[role='dialog'], [role='alertdialog'], [role='menu'], [role='listbox']",
  ".openrho-chat-row, [data-component='terminal']",
].join()

/** Whether a right click landed on nothing: no words, nothing to press, nothing marked, and nobody took it. */
export function onEmptySpace(event: MouseEvent) {
  if (event.defaultPrevented || document.getSelection()?.isCollapsed === false) return false
  // Editors and files stand in a shadow root, which hides what was really hit.
  const path = event.composedPath().filter((node) => node instanceof Element)
  const hit = path[0]

  if (!hit || path.some((node) => node.matches(OWN_MENU))) return false

  return ![...hit.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && !!node.textContent?.trim())
}
