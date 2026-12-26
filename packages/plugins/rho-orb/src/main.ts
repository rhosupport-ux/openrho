import { join } from "node:path"
import { app, BrowserWindow, ipcMain, screen, type BrowserWindowConstructorOptions, type IpcMainEvent } from "electron"
import { Schema } from "effect"
import type { Plugin } from "@openrho/plugin/gui/main"
import { beside } from "./beside"
import { Orb } from "./contract"
import { readBubble, readGesture } from "./gesture"
import { createLook } from "./look"
import { createNotes } from "./notes"
import { BubbleChannel, GestureChannel, LookChannel, NoteChannel, type BubbleLook } from "./shared"
import { createThrow, keepInside } from "./throw"

const SIZE = 136

const BUBBLE = { width: 320, height: 120 }

const TALLEST = 260

const FRAME_MS = 1000 / 60

const Place = Schema.NullOr(Schema.Struct({ x: Schema.Finite, y: Schema.Finite }))

/** Windows lets a program in the background come forward only when its window is on top for a moment. */
function raise(win: BrowserWindow) {
  const lift = process.platform === "win32" && !win.isAlwaysOnTop()

  if (win.isMinimized()) win.restore()
  win.show()

  if (lift) win.setAlwaysOnTop(true)

  if (process.platform === "darwin") app.focus({ steal: true })
  win.focus()

  if (lift) win.setAlwaysOnTop(false)
}

/** A small window over the others, without a frame, that opens nothing and goes nowhere. */
function floating(options: BrowserWindowConstructorOptions & { preload: string }) {
  const { preload, ...rest } = options

  const win = new BrowserWindow({
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: "#00000000",
    hasShadow: false,
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    title: "Rho",
    ...rest,
    webPreferences: {
      preload,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
    },
  })

  win.setAlwaysOnTop(true, "floating")
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true })
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }))
  win.webContents.on("will-navigate", (event) => event.preventDefault())

  return win
}

/** The orb's window: on the desktop while the add-on is on, and never without an app window. */
export const main: Plugin.MainSetup = (ctx) => {
  // The installer says where it unpacked the package.
  const directory = ctx.options.directory

  if (typeof directory !== "string") throw new Error("rho-orb needs the folder it is in, as its option `directory`")

  const place = ctx.storage.store("place", { schema: Place, initial: null })
  // By window, as a closed one no longer says its id.
  const ids = new Map<BrowserWindow, number>()
  let orb: BrowserWindow | undefined
  let grabbed = { x: 0, y: 0 }
  let flight: ReturnType<typeof setInterval> | undefined

  const look = createLook<number>((next) => orb?.webContents.send(LookChannel, next), ctx.t("phase.idle"))

  let bubble: BrowserWindow | undefined
  let tall = BUBBLE.height
  let side: BubbleLook["side"] = "left"

  // The bubble's place follows the orb's; its window is made when there is something to say.
  const follow = () => {
    if (!orb || !bubble) return
    const { side, ...point } = beside(orb.getBounds(), { width: BUBBLE.width, height: tall }, area())
    bubble.setBounds({ ...point, width: BUBBLE.width, height: tall }, false)

    return side
  }

  const say = () => {
    const { note, more } = notes.current()

    if (!note || !orb) return hush()

    if (!bubble) return void (bubble = speak())
    side = follow() ?? side
    const next: BubbleLook = {
      note,
      more: more === 0 ? "" : ctx.t(more === 1 ? "bubble.more.one" : "bubble.more.other", { count: more }),
      side,
      close: ctx.t("bubble.close"),
    }
    bubble.webContents.send(NoteChannel, next)
  }

  const notes = createNotes<number>(say)

  const hush = () => {
    const closing = bubble
    bubble = undefined
    // The system may have closed it already, and a destroyed window throws on anything, even destroy.
    if (closing && !closing.isDestroyed()) closing.destroy()
    notes.answer(false)
  }

  // Its page is not there or broke, so nothing more can be said in it; what comes next gets a new one.
  const broken = (win: BrowserWindow) => {
    if (bubble !== win) return
    notes.clear()
    hush()
  }

  const speak = () => {
    // Never takes the keyboard from what the person is typing in.
    const win = floating({ ...BUBBLE, focusable: false, preload: join(directory, "dist/page/bubble-preload.cjs") })
    win.on("closed", () => {
      if (bubble !== win) return
      bubble = undefined
      // Closed by the system with news on it: the news goes on showing in a new bubble, never lost.
      say()
    })
    win.webContents.on("render-process-gone", () => {
      ctx.log.write("error", "the bubble broke")
      broken(win)
    })
    win.loadFile(join(directory, "dist/page/bubble.html")).catch((error: unknown) => {
      ctx.log.write("error", "the bubble did not load", { error: String(error) })
      broken(win)
    })

    return win
  }

  function answered(event: IpcMainEvent, input: unknown) {
    if (!bubble || event.sender !== bubble.webContents) return
    const message = readBubble(input)

    if (!message) return

    if (message.type === "height") {
      tall = Math.round(Math.max(60, Math.min(TALLEST, message.height)))
      follow()

      bubble.showInactive()

      return notes.answer(true)
    }

    if (message.type !== "open") return message.type === "ready" ? say() : notes.clear()

    const taken = notes.take(message.id)

    if (!taken) return
    const win = ctx.windows.get(taken.window)

    if (win) raise(win)
    provider.emit("show", taken.id, taken.window)
  }

  const provider = ctx.provide(Orb, {
    look: (next, caller) => look.from(caller.window, next),
    tell(note, caller) {
      if (!orb) return false

      return notes.tell(caller.window, note)
    },
    fresh: (_, caller) => notes.closed(caller.window),
    dismiss: (id) => notes.dismiss(id),
    open(_, caller) {
      const win = ctx.windows.get(caller.window)

      if (win) raise(win)
    },
  })

  const land = () => {
    clearInterval(flight)
    flight = undefined
  }

  // The size goes with every move: on a scaled Windows screen each move of a see-through window can grow it a pixel.
  const move = (point: { x: number; y: number }) => {
    orb?.setBounds({ ...point, width: SIZE, height: SIZE }, false)
    const now = follow()

    // The bubble went to the orb's other side: its tail turns too.
    if (now && now !== side) say()
  }

  const area = () => screen.getDisplayMatching(orb!.getBounds()).workArea

  const remember = () => {
    const { x, y } = orb!.getBounds()
    place.set({ x, y })
  }

  const close = () => {
    land()
    ipcMain.off(GestureChannel, gesture)
    ipcMain.off(BubbleChannel, answered)
    notes.clear()
    hush()
    screen.off("display-removed", returnToView)
    const closing = orb
    orb = undefined
    if (closing && !closing.isDestroyed()) closing.destroy()
  }

  const returnToView = () => {
    if (!orb) return
    land()
    move(keepInside(orb.getBounds(), area(), SIZE))
    remember()
  }

  function gesture(event: IpcMainEvent, input: unknown) {
    if (!orb || event.sender !== orb.webContents) return
    const message = readGesture(input)

    if (!message) return

    if (message.type === "ready") {
      orb.showInactive()

      return void orb.webContents.send(LookChannel, look.current())
    }

    if (message.type === "off") return turnOff()

    if (message.type === "grab") {
      land()
      grabbed = orb.getBounds()

      return
    }

    if (message.type === "drag") {
      const point = { x: Math.round(grabbed.x + message.dx), y: Math.round(grabbed.y + message.dy) }
      const middle = { x: point.x + SIZE / 2, y: point.y + SIZE / 2 }
      // Never out of reach; the screen its middle is nearest to takes it.

      return void move(keepInside(point, screen.getDisplayNearestPoint(middle).workArea, SIZE))
    }

    // Once, and not on every move: each save writes to disk.
    if (message.type === "drop") return remember()

    if (message.type === "throw") return fly({ x: message.vx, y: message.vy })
    const win = ctx.windows.focused() ?? ctx.windows.list()[0]

    if (!win) return

    if (message.type === "open") return raise(win)
    look.talk(win.id)
    provider.emit("talk", null, win.id)
  }

  /** The same switch as on the Add-ons page, which stops this plugin; the orb does not wait for it. */
  const turnOff = () => {
    provider.emit("quiet", null)
    close()
    ctx.client.experimental.config.addon
      .turn({ name: ctx.id, on: false })
      .catch((error: unknown) => ctx.log.write("warn", "the orb could not be turned off", { error: String(error) }))
  }

  const fly = (velocity: { x: number; y: number }) => {
    land()
    const step = createThrow(orb!.getBounds(), velocity, area(), SIZE)
    let last = performance.now()
    flight = setInterval(() => {
      const now = performance.now()
      const { done, ...point } = step((now - last) / 1000)
      last = now
      move(point)

      if (!done) return
      land()
      remember()
    }, FRAME_MS)
  }

  const open = () => {
    if (orb) return
    const work = screen.getPrimaryDisplay().workArea
    const wanted = place.value ?? { x: work.x + work.width - SIZE - 28, y: work.y + work.height - SIZE - 36 }
    const display = screen.getDisplayMatching({ ...wanted, width: SIZE, height: SIZE }).workArea

    const win = floating({
      ...keepInside(wanted, display, SIZE),
      width: SIZE,
      height: SIZE,
      preload: join(directory, "dist/page/preload.cjs"),
    })

    // Closed by the system: it comes back with the app.
    win.on("closed", () => orb === win && close())
    orb = win
    ipcMain.on(GestureChannel, gesture)
    ipcMain.on(BubbleChannel, answered)
    screen.on("display-removed", returnToView)
    win
      .loadFile(join(directory, "dist/page/orb.html"))
      .catch((error: unknown) => ctx.log.write("error", "the orb did not load", { error: String(error) }))
  }

  const joined = (win: BrowserWindow) => {
    ids.set(win, win.id)
    // Also when a window came back after the last one closed (macOS, or "Open Settings" on the way out).
    open()
  }

  ctx.windows.list().forEach(joined)
  ctx.windows.on("open", joined)
  ctx.windows.on("close", (win) => {
    const id = ids.get(win)
    ids.delete(win)

    if (id !== undefined) {
      look.closed(id)
      notes.closed(id)
    }

    // An open orb would keep the app running after its last window closed.
    if (!ctx.windows.list().some((other) => other !== win)) close()
  })
  ctx.onCleanup(close)
}
