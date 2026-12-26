import type { View, WebContents } from "electron"
import type { Shown } from "./contract"

/** The page that is on screen in a window and was made here: the app serves those, and only those, as `oc-preview`. */
export function shown(view: View): WebContents | undefined {
  if (!view.getVisible()) return
  const contents = "webContents" in view ? (view.webContents as WebContents | undefined) : undefined
  if (contents && !contents.isDestroyed() && contents.getURL().startsWith("oc-preview://")) return contents
  // The last child is on top.
  for (const child of view.children.toReversed()) {
    const found = shown(child)
    if (found) return found
  }
}

/** A PDF saved from a page, and which page that was: the same tab may hold another one by now. */
export interface Saved {
  readonly page: string
  readonly file: string
}

/** What a window shows, from the page on its screen and the PDF last saved from that tab. */
export function state(url: string | undefined, saved: Saved | undefined): Shown {
  if (url === undefined) return "none"
  return saved?.page === address(url) ? "saved" : "page"
}

/** The page without the slide it is on. */
export function address(url: string) {
  return url.split("#", 1)[0]!
}

/** The page's title as a file name every system takes. */
export function fileName(title: string) {
  const name = title
    .replace(/[\p{Cc}<>:"/\\|?*]+/gu, " ")
    .replace(/\s+/g, " ")
    .slice(0, 80)
    .replace(/^[. ]+|[. ]+$/g, "")
  return `${name && !/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(name) ? name : "Page"}.pdf`
}
