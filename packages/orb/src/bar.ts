import { BrowserWindow, ipcMain, screen, shell } from "electron"
import type { createEye } from "./eye"
import path from "node:path"
import type { Endpoint } from "@openrho/client/service"
import { group, ORB } from "./group"
import { guard } from "./guard"

const WIDTH = 440
const CHAT = 580
// The see-through edge around the panel, where its shadow falls.
const EDGE = 12
const LEAVE_MS = 220
const GLIDE_MS = 260

/**
 * The bar is OpenRho's own chat box in a small window of the orb's: the same typing, answers, menus and permission
 * cards. It is loaded at start and kept hidden, so a press only has to show it.
 */
type Eye = ReturnType<typeof createEye>

export function createBar(input: { orb: BrowserWindow; engine: Endpoint; ui: string; pages: string; eye: Eye }) {
  const win = new BrowserWindow({
    width: WIDTH,
    height: 110,
    show: false,
    frame: false,
    transparent: true,
    resizable: false,
    hasShadow: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    fullscreenable: false,
    // As the orb's: a name the app knows, so the box is never the window Rho looks at.
    title: "Rho chat",
    webPreferences: { preload: path.join(input.pages, "bar-preload.cjs") },
  })
  win.on("page-title-updated", (event) => event.preventDefault())
  const url = new URL(input.ui)
  url.searchParams.set("orb", "1")
  const auth = input.engine.auth
  if (auth) url.searchParams.set("auth_token", Buffer.from(`${auth.username}:${auth.password}`).toString("base64"))
  guard(win, input.ui, (link) => void shell.openExternal(link))
  void win.loadURL(url.toString())

  let box = 76
  let open = false
  let seat = input.orb.getBounds()
  let gliding: ReturnType<typeof setInterval> | undefined
  // A chat and the settings page take the whole height; the bar is only as tall as its box.
  const chatting = () => /\/(session\/|settings)/.test(win.webContents.getURL())
  const shape = (name: string, on: boolean) =>
    win.webContents.executeJavaScript(`document.documentElement.toggleAttribute("${name}", ${on})`).catch(() => {})

  // The orb travels to the left end of the bar and back again, slowing as it lands.
  function glide(to: { x: number; y: number }) {
    clearInterval(gliding)
    const from = input.orb.getBounds()
    const began = Date.now()
    gliding = setInterval(() => {
      const done = Math.min(1, (Date.now() - began) / GLIDE_MS)
      const eased = 1 - (1 - done) ** 3
      input.orb.setBounds({
        x: Math.round(from.x + (to.x - from.x) * eased),
        y: Math.round(from.y + (to.y - from.y) * eased),
        width: ORB,
        height: ORB,
      })
      if (done === 1) clearInterval(gliding)
    }, 1000 / 60)
  }

  function place() {
    const area = screen.getDisplayNearestPoint({ x: seat.x, y: seat.y }).workArea
    const at = group(seat, area, { width: WIDTH, height: chatting() ? CHAT : box + EDGE * 2 + 28 })
    win.setBounds(at.bar)
    glide(at.orb)
  }

  function show() {
    if (open) return
    open = true
    seat = input.orb.getBounds()
    place()
    win.show()
    win.focus()
    void shape("data-orb-open", true)
    // The person pressed to say something: the cursor is in the chat box.
    void win.webContents.executeJavaScript(`document.querySelector("[contenteditable=true]")?.focus()`).catch(() => {})
    input.orb.moveTop()
  }

  function hide() {
    if (!open) return
    open = false
    input.eye.end()
    void shape("data-orb-open", false)
    glide(seat)
    setTimeout(() => open || win.hide(), LEAVE_MS)
  }

  win.webContents.on("did-navigate-in-page", () => {
    if (!open) return
    place()
    void shape("data-orb-grow", chatting())
  })
  ipcMain.on("orb-bar:height", (event, px: number) => {
    if (event.sender !== win.webContents || !(px > 0)) return
    box = Math.round(Math.min(px, CHAT - EDGE * 2 - 28))
    if (open && !chatting()) place()
  })
  ipcMain.on("orb-bar:close", (event) => event.sender === win.webContents && hide())

  ipcMain.handle("orb-bar:look", (event) =>
    event.sender === win.webContents ? input.eye.look() : { refused: "Only the orb's own chat may look." },
  )
  // Asks the app inside the bar for one of its own pages.
  function settings(tab: "general" | "notifications") {
    show()
    void win.webContents.executeJavaScript(
      `dispatchEvent(new CustomEvent("orb:settings", { detail: ${JSON.stringify(tab)} }))`,
    )
  }

  // Handed to the chat box as if they had been let go of on it, so its own rules for files apply.
  function drop(files: { name: string; type: string; data: Uint8Array }[]) {
    show()
    const packed = files.map((file) => ({ ...file, data: Buffer.from(file.data).toString("base64") }))
    void win.webContents.executeJavaScript(`(() => {
      const box = document.querySelector('[data-component="composer-editor"]')
      if (!box) return
      const carried = new DataTransfer()
      for (const file of ${JSON.stringify(packed)})
        carried.items.add(new File([Uint8Array.from(atob(file.data), (c) => c.charCodeAt(0))], file.name, { type: file.type }))
      box.dispatchEvent(new DragEvent("drop", { dataTransfer: carried, bubbles: true, cancelable: true }))
    })()`)
  }

  return { toggle: () => (open ? hide() : show()), open: () => open, settings, drop }
}
