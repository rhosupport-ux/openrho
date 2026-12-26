import { expect, test } from "bun:test"
import type { BrowserWindow } from "electron"
import { guard } from "./guard"

const ENGINE = "http://127.0.0.1:4096"
const BAR = { id: 7 }

type Leaving = { preventDefault: () => void }
type Asked = { requestingUrl?: string; isMainFrame?: boolean; mediaTypes?: string[]; mediaType?: string }

// The window as the guard sees it: it keeps what the guard hands to Electron, to ask it as Electron would.
function bar() {
  const opened: string[] = []
  const events: Record<string, (event: Leaving, url: string) => void> = {}
  const set: {
    window?: (details: { url: string }) => { action: string }
    request?: (contents: { id: number }, permission: string, answer: (yes: boolean) => void, details: Asked) => void
    check?: (contents: { id: number } | null, permission: string, origin: string, details: Asked) => boolean
  } = {}
  const win = {
    webContents: {
      ...BAR,
      setWindowOpenHandler: (handler: typeof set.window) => (set.window = handler),
      on: (name: string, handler: (event: Leaving, url: string) => void) => (events[name] = handler),
      session: {
        setPermissionRequestHandler: (handler: typeof set.request) => (set.request = handler),
        setPermissionCheckHandler: (handler: typeof set.check) => (set.check = handler),
        webRequest: { onBeforeRequest: () => {} },
      },
    },
  }
  guard(win as unknown as BrowserWindow, `${ENGINE}/?orb=1`, (url) => void opened.push(url))

  const leaves = (name: string, url: string) => {
    let stopped = false
    events[name]?.({ preventDefault: () => (stopped = true) }, url)
    return stopped
  }
  const asks = (permission: string, details: Asked, contents = BAR) => {
    let given = true
    set.request?.(contents, permission, (yes) => (given = yes), details)
    return given
  }
  return { opened, set, leaves, asks }
}

const own = { requestingUrl: `${ENGINE}/session/ses_a`, isMainFrame: true }

test("a link never opens a window inside Rho: the web goes to the person's browser, the rest nowhere", () => {
  const b = bar()
  expect(b.set.window?.({ url: "https://example.com/a" })).toEqual({ action: "deny" })
  expect(b.set.window?.({ url: "file:///etc/passwd" })).toEqual({ action: "deny" })
  expect(b.set.window?.({ url: `${ENGINE}/settings` })).toEqual({ action: "deny" })
  expect(b.opened).toEqual(["https://example.com/a"])
})

test("the bar never leaves the engine's pages, by a press, a drop or a redirect", () => {
  const b = bar()
  expect(b.leaves("will-navigate", `${ENGINE}/session/ses_b`)).toBe(false)
  expect(b.leaves("will-navigate", "https://example.com/b")).toBe(true)
  expect(b.leaves("will-redirect", "http://127.0.0.1:9999/")).toBe(true)
  expect(b.leaves("will-navigate", "file:///tmp/dropped.html")).toBe(true)
  expect(b.opened).toEqual(["https://example.com/b", "http://127.0.0.1:9999/"])
})

test("only the bar's own page gets the microphone, and never the camera", () => {
  const b = bar()
  expect(b.asks("media", { ...own, mediaTypes: ["audio"] })).toBe(true)
  expect(b.asks("media", { ...own, mediaTypes: ["audio", "video"] })).toBe(false)
  expect(b.asks("media", { ...own, mediaTypes: [] })).toBe(false)
  expect(b.asks("media", { ...own, mediaTypes: ["audio"], isMainFrame: false })).toBe(false)
  expect(b.asks("media", { ...own, mediaTypes: ["audio"], requestingUrl: "https://example.com" })).toBe(false)
  expect(b.asks("media", { ...own, mediaTypes: ["audio"] }, { id: 8 })).toBe(false)
  expect(b.asks("geolocation", own)).toBe(false)
  expect(b.asks("openExternal", own)).toBe(false)
  expect(b.asks("clipboard-sanitized-write", own)).toBe(true)

  expect(b.set.check?.(BAR, "media", ENGINE, { ...own, mediaType: "audio" })).toBe(true)
  expect(b.set.check?.(BAR, "media", ENGINE, { ...own, mediaType: "video" })).toBe(false)
  expect(b.set.check?.(null, "media", ENGINE, { ...own, mediaType: "audio" })).toBe(false)
  expect(b.set.check?.(BAR, "geolocation", ENGINE, own)).toBe(false)
  expect(b.set.check?.(BAR, "clipboard-sanitized-write", ENGINE, own)).toBe(true)
  expect(b.set.check?.({ id: 8 }, "clipboard-sanitized-write", ENGINE, own)).toBe(false)
})
