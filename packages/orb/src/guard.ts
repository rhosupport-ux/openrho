import type { BrowserWindow } from "electron"
import { resolveExternalURL } from "../../desktop/src/main/files/external-url"
import { wirePanelNetwork } from "../../desktop/src/main/windows/panel-network"

const PAGE_MAY = new Set(["clipboard-sanitized-write", "notifications"])

/**
 * The bar shows chat answers, and a link in one must never open inside Rho: the page would have no address bar, and
 * Electron grants whatever it asks unless told otherwise. The app's own rules (`windows/security.ts`), for the engine's
 * pages: outside links go to the person's browser, and only the bar's own page may use the microphone.
 */
export function guard(win: BrowserWindow, ui: string, open: (url: string) => void) {
  const origin = new URL(ui).origin
  const ours = (url: string | undefined) => !!url && URL.canParse(url) && new URL(url).origin === origin
  const outside = (url: string) => {
    const link = ours(url) ? undefined : resolveExternalURL(url)
    if (link) open(link)
  }
  const stay = (event: { preventDefault: () => void }, url: string) => {
    if (ours(url)) return
    event.preventDefault()
    outside(url)
  }
  win.webContents.setWindowOpenHandler(({ url }) => {
    outside(url)
    return { action: "deny" }
  })
  win.webContents.on("will-navigate", stay)
  win.webContents.on("will-redirect", stay)
  // A connector's live panel stays the one page it was given, and off this computer and the home network.
  win.webContents.on("will-frame-navigate", (event) => {
    if (!event.isMainFrame && event.frame?.url === "about:srcdoc" && event.url !== "about:srcdoc")
      event.preventDefault()
  })
  wirePanelNetwork(win.webContents.session)

  // The orb's own window shares this session: its page is a file of ours and asks for nothing.
  const id = win.webContents.id
  win.webContents.session.setPermissionRequestHandler((contents, permission, answer, details) => {
    if (contents.id !== id || !ours(details.requestingUrl)) return answer(false)
    if (permission !== "media") return answer(PAGE_MAY.has(permission))
    const types = "mediaTypes" in details ? (details.mediaTypes ?? []) : []
    answer(details.isMainFrame && types.length > 0 && types.every((type) => type === "audio"))
  })
  win.webContents.session.setPermissionCheckHandler((contents, permission, asker, details) => {
    if (contents && contents.id !== id) return false
    if (permission !== "media") return PAGE_MAY.has(permission) && ours(details.requestingUrl ?? asker)
    return !!contents && details.isMainFrame && details.mediaType === "audio" && ours(details.requestingUrl ?? asker)
  })
}
