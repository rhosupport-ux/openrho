// Whether a picture of a tab would show a saved password. Asked in a world of our own in every frame, so no page learns
// what was looked for. Text is read as the page renders it, through the accessibility tree, which also holds what a page
// writes beside a node and what a closed part of its page shows; a canvas is refused whole, for no text check can read
// what a page draws there.
import type { Cdp } from "../cdp"

const LOOK = `function (...values) {
  const holds = (text) => !!text && values.some((value) => text.includes(value))
  // What a page draws on: a picture of it may carry any text at all.
  const painted = (node) => {
    const box = node.getBoundingClientRect()
    return box.width > 0 && box.height > 0 && node.checkVisibility({ opacityProperty: true, visibilityProperty: true })
  }
  const look = (root) => {
    for (const field of root.querySelectorAll("input,textarea,select")) {
      if (field.type === "hidden" || !field.checkVisibility()) continue
      if (field.type !== "password" && holds(field.value)) return "shown"
      // What the field shows while it is empty, and what a reader hears of it.
      if (holds(field.placeholder) || holds(field.title) || holds(field.getAttribute("aria-label"))) return "shown"
      if (field.selectedOptions && [...field.selectedOptions].some((option) => holds(option.text) || holds(option.label))) return "shown"
    }
    let drawn = ""
    for (const node of root.querySelectorAll("*")) {
      if (node.shadowRoot) {
        if ([...node.shadowRoot.children].some((child) => holds(child.innerText))) return "shown"
        const inside = look(node.shadowRoot)
        if (inside === "shown") return "shown"
        if (inside === "drawn") drawn = "drawn"
      }
      // An image's words stand in for it when it cannot be drawn.
      if (holds(node.getAttribute("alt"))) return "shown"
      if (node instanceof HTMLCanvasElement && painted(node)) drawn = "drawn"
    }
    return drawn
  }
  return holds(document.body?.innerText) ? "shown" : look(document)
}`

/** What a picture would carry: `shown` in the page's text or a field, `drawn` on a canvas, or nothing. */
export type Picture = "shown" | "drawn"

export async function showsPassword(cdp: Cdp, sessions: Iterable<string>, values: readonly string[]): Promise<Picture | undefined> {
  if (!values.length) return undefined

  const holds = (text: string | undefined) => !!text && values.some((value) => text.includes(value))

  const frames = async (sessionID?: string) => {
    const root = (await cdp.send("Page.getFrameTree", {}, sessionID)).frameTree
    const all = (tree: typeof root): string[] => [tree.frame.id, ...(tree.childFrames ?? []).flatMap(all)]

    return all(root).map((frameId) => ({ frameId, sessionID }))
  }

  // A frame that goes meanwhile shows nothing; the tab's own page has to answer.
  const other = await Promise.all([...sessions].map((sessionID) => frames(sessionID).catch(() => [])))

  const found = await Promise.all(
    [...(await frames()), ...other.flat()].map(async ({ frameId, sessionID }, index) => {
      const seen = async () => {
        const world = await cdp.send("Page.createIsolatedWorld", { frameId, worldName: "openrho-picture" }, sessionID)


        const answer = await cdp.send(
          "Runtime.callFunctionOn",
          { executionContextId: world.executionContextId, functionDeclaration: LOOK, arguments: values.map((value) => ({ value })), returnByValue: true },
          sessionID,
        )

        if (answer.exceptionDetails) return "shown"

        if (answer.result.value === "drawn") return "drawn"

        if (answer.result.value === "shown") return "shown"

        return ""
      }

      // Text the page renders: beside a node, inside a closed shadow root, and every word it draws as text. A tree that
      // cannot be read leaves the document's own text to say it.
      const heard = async () => {
        const tree = await cdp.send("Accessibility.getFullAXTree", {}, sessionID).catch(() => undefined)

        return tree?.nodes.some((node) => !node.ignored && (holds(node.name?.value) || holds(node.value?.value))) ? "shown" : ""
      }

      const answer = async () => (await heard()) || (await seen())

      return index === 0 ? answer() : answer().catch(() => "")
    }),
  )

  if (found.includes("shown")) return "shown"

  return found.includes("drawn") ? "drawn" : undefined
}
