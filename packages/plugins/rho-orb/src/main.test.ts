import { afterEach, beforeEach, expect, mock, test } from "bun:test"
import en from "./en"
import { BubbleChannel, GestureChannel, NoteChannel, type OrbNote } from "./shared"

const directory = "C:\\rho-orb"

const primary = { id: 1, workArea: { x: 0, y: 0, width: 1920, height: 1040 } }

const side = { id: 2, workArea: { x: -1440, y: 0, width: 1440, height: 860 } }

type Area = { x: number; y: number; width: number; height: number }

type Display = { id: number; workArea: Area }

type Bounds = { x: number; y: number; width: number; height: number }

class FakeContents {
  destroyed = false

  sent: Array<{ channel: string; data: unknown }> = []

  readonly openHandlers: Array<() => { action: string }> = []

  readonly navHandlers: Array<(event: { preventDefault: () => void; defaultPrevented: boolean }) => void> = []

  readonly goneHandlers: Array<() => void> = []

  send(channel: string, data: unknown) {
    if (this.destroyed) throw new Error("Object has been destroyed")
    this.sent.push({ channel, data })
  }

  setWindowOpenHandler(handler: () => { action: string }) {
    this.openHandlers.push(handler)
  }

  on(event: string, handler: (event: { preventDefault: () => void; defaultPrevented: boolean }) => void) {
    if (event === "will-navigate") this.navHandlers.push(handler)
    if (event === "render-process-gone") this.goneHandlers.push(handler as () => void)
  }
}

class FakeWindow {
  readonly id = ++windowSeq

  readonly webContents = new FakeContents()

  bounds: Bounds

  destroyed = false

  shown = false

  focused = false

  minimized = false

  alwaysOnTop = false

  focusable: boolean

  shows = 0

  focuses = 0

  inactiveShows = 0

  loaded?: string

  private readonly listeners = new Map<string, Array<() => void>>()

  constructor(readonly options: { preload?: string; focusable?: boolean; x?: number; y?: number; width?: number; height?: number }) {
    this.bounds = {
      x: options.x ?? 0,
      y: options.y ?? 0,
      width: options.width ?? 0,
      height: options.height ?? 0,
    }
    this.focusable = options.focusable !== false
    created.push(this)
  }

  setAlwaysOnTop(on: boolean) {
    this.guard()
    this.alwaysOnTop = on
  }

  setVisibleOnAllWorkspaces() {
    this.guard()
  }

  on(event: string, handler: () => void) {
    const list = this.listeners.get(event) ?? []
    list.push(handler)
    this.listeners.set(event, list)
  }

  emit(event: string) {
    for (const handler of this.listeners.get(event) ?? []) handler()
  }

  loadFile(file: string) {
    this.guard()
    this.loaded = file

    return file.endsWith("bubble.html") && bubbleMissing ? Promise.reject(new Error("ERR_FILE_NOT_FOUND")) : Promise.resolve()
  }

  show() {
    this.guard()
    this.shown = true
    this.shows += 1
    if (this.focusable) this.focused = true
  }

  showInactive() {
    this.guard()
    this.shown = true
    this.inactiveShows += 1
  }

  focus() {
    this.guard()
    this.focused = true
    this.focuses += 1
  }

  isMinimized() {
    return this.minimized
  }

  isAlwaysOnTop() {
    return this.alwaysOnTop
  }

  isDestroyed() {
    return this.destroyed
  }

  restore() {
    this.guard()
    this.minimized = false
  }

  getBounds() {
    this.guard()

    return { ...this.bounds }
  }

  setBounds(next: Bounds) {
    this.guard()
    this.bounds = { ...next }
  }

  destroy() {
    if (this.destroyed) throw new Error("Object has been destroyed")
    this.destroyed = true
    this.webContents.destroyed = true
    this.emit("closed")
  }

  private guard() {
    if (this.destroyed) throw new Error("Object has been destroyed")
  }
}

let windowSeq = 0

let bubbleMissing = false

const created: FakeWindow[] = []

const ipcHandlers = new Map<string, Set<(event: { sender: FakeContents }, input: unknown) => void>>()

const screenHandlers = new Map<string, Set<() => void>>()

let displays: Display[] = [primary, side]

const app = { focus() {} }

const BrowserWindow = FakeWindow

const ipcMain = {
  on(channel: string, handler: (event: { sender: FakeContents }, input: unknown) => void) {
    const list = ipcHandlers.get(channel) ?? new Set()
    list.add(handler)
    ipcHandlers.set(channel, list)
  },
  off(channel: string, handler: (event: { sender: FakeContents }, input: unknown) => void) {
    ipcHandlers.get(channel)?.delete(handler)
  },
}

const screen = {
  getPrimaryDisplay: () => displays[0] ?? primary,
  getDisplayMatching(rect: Bounds) {
    let best: Display | undefined
    let area = 0

    for (const display of displays) {
      const hit = overlap(rect, display.workArea)

      if (hit <= area) continue
      area = hit
      best = display
    }

    return best ?? this.getDisplayNearestPoint({ x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 })
  },
  getDisplayNearestPoint(point: { x: number; y: number }) {
    return displays.reduce((best, display) => (distance(point, display) < distance(point, best) ? display : best))
  },
  on(event: string, handler: () => void) {
    const list = screenHandlers.get(event) ?? new Set()
    list.add(handler)
    screenHandlers.set(event, list)
  },
  off(event: string, handler: () => void) {
    screenHandlers.get(event)?.delete(handler)
  },
}

function overlap(rect: Bounds, area: Area) {
  const width = Math.min(rect.x + rect.width, area.x + area.width) - Math.max(rect.x, area.x)
  const height = Math.min(rect.y + rect.height, area.y + area.height) - Math.max(rect.y, area.y)

  if (width <= 0 || height <= 0) return 0

  return width * height
}

function distance(point: { x: number; y: number }, display: Display) {
  const area = display.workArea
  const x = Math.max(area.x, Math.min(area.x + area.width, point.x))
  const y = Math.max(area.y, Math.min(area.y + area.height, point.y))

  return Math.hypot(point.x - x, point.y - y)
}

mock.module("electron", () => ({ app, BrowserWindow, ipcMain, screen }))
mock.module("@openrho/plugin/gui", () => ({
  Ipc: { define: (spec: unknown) => spec },
}))

const { main } = await import("./main")

const realSetInterval = globalThis.setInterval
const realClearInterval = globalThis.clearInterval
const realNow = performance.now.bind(performance)

const timers = new Map<number, () => void>()

let clock = 0

let timerSeq = 1

type AppWindow = {
  id: number
  minimized: boolean
  shown: boolean
  focused: boolean
  alwaysOnTop: boolean
  restores: number
  restore: () => void
  show: () => void
  focus: () => void
  isMinimized: () => boolean
  isAlwaysOnTop: () => boolean
  setAlwaysOnTop: (on: boolean) => void
}

type Shown = { note: OrbNote; more: string; side: string }

function installTimers() {
  clock = 0
  performance.now = () => clock
  globalThis.setInterval = ((fn: () => void) => {
    const id = timerSeq++
    timers.set(id, fn)

    return id
  }) as typeof setInterval
  globalThis.clearInterval = ((id?: number) => {
    if (id !== undefined) timers.delete(id)
  }) as typeof clearInterval
}

function tick(times: number) {
  for (let i = 0; i < times; i++) {
    clock += 1000 / 60

    for (const fn of [...timers.values()]) fn()
  }
}

function restoreTimers() {
  performance.now = realNow
  globalThis.setInterval = realSetInterval
  globalThis.clearInterval = realClearInterval
  timers.clear()
}

function translate(key: string, params?: Record<string, string | number>) {
  const text = (en as Record<string, string>)[key] ?? key

  if (!params) return text

  return text.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(params[name] ?? ""))
}

function note(id: string, extra: Partial<OrbNote> = {}): OrbNote {
  return { id, title: id, message: "", detail: "", asks: false, ...extra }
}

function appWindow(id: number, minimized = false): AppWindow {
  const win: AppWindow = {
    id,
    minimized,
    shown: false,
    focused: false,
    alwaysOnTop: false,
    restores: 0,
    restore() {
      this.minimized = false
      this.restores += 1
    },
    show() {
      this.shown = true
    },
    focus() {
      this.focused = true
    },
    isMinimized: () => win.minimized,
    isAlwaysOnTop: () => win.alwaysOnTop,
    setAlwaysOnTop(on: boolean) {
      win.alwaysOnTop = on
    },
  }

  return win
}

function desk() {
  windowSeq = 0
  created.length = 0
  ipcHandlers.clear()
  screenHandlers.clear()
  displays = [primary, side]
  installTimers()

  const windows = new Map<number, AppWindow>()
  const openListeners = new Set<(win: AppWindow) => void>()
  const closeListeners = new Set<(win: AppWindow) => void>()
  const events: Array<{ name: string; data: unknown; window?: number }> = []
  const turns: Array<{ name: string; on: boolean }> = []
  const logs: string[] = []
  const cleanups: Array<() => void> = []
  let focused: AppWindow | undefined
  let saved: { x: number; y: number } | null = null

  const list = () => [...windows.values()]

  const ctx = {
    id: "rho-orb",
    options: { directory },
    storage: {
      store: () => ({
        get value() {
          return saved
        },
        set: (next: { x: number; y: number } | null) => {
          saved = next
        },
      }),
    },
    log: { write: (_level: string, message: string) => logs.push(message) },
    t: translate,
    client: { experimental: { config: { addon: { turn: async (next: { name: string; on: boolean }) => void turns.push(next) } } } },
    onCleanup: (fn: () => void) => cleanups.push(fn),
    windows: {
      get: (id: number) => windows.get(id),
      list,
      focused: () => focused,
      on: (event: "open" | "close", handler: (win: AppWindow) => void) => {
        const set = event === "open" ? openListeners : closeListeners
        set.add(handler)

        return () => set.delete(handler)
      },
    },
    provide: (_token: unknown, impl: Impl) => {
      api = impl

      return {
        emit: (name: string, data: unknown, window?: number) => events.push({ name, data, window }),
      }
    },
  }

  let api: Impl | undefined

  const add = (win: AppWindow) => {
    windows.set(win.id, win)
    focused = win
    openListeners.forEach((handler) => handler(win))
  }

  const close = (win: AppWindow) => {
    windows.delete(win.id)
    if (focused === win) focused = list()[0]
    closeListeners.forEach((handler) => handler(win))
  }

  // The host drops a plugin's window listeners when the plugin stops, along with its cleanups.
  const stop = () => {
    cleanups.splice(0).forEach((cleanup) => cleanup())
    openListeners.clear()
    closeListeners.clear()
  }

  return {
    ctx,
    events,
    turns,
    logs,
    add,
    close,
    stop,
    saved: () => saved,
    api: () => {
      if (!api) throw new Error("main did not provide the orb")

      return api
    },
    focus: (win: AppWindow) => {
      focused = win
    },
  }
}

type Impl = {
  tell: (note: OrbNote, caller: { window: number }) => boolean | Promise<boolean>
  fresh: (_input: unknown, caller: { window: number }) => void
  dismiss: (id: string) => void
  open: (_input: unknown, caller: { window: number }) => void
  look: (next: unknown, caller: { window: number }) => void
}

function live() {
  return created.filter((win) => !win.destroyed)
}

function orbs() {
  return live().filter((win) => win.loaded?.endsWith("orb.html"))
}

function bubbles() {
  return live().filter((win) => win.loaded?.endsWith("bubble.html"))
}

function send(win: FakeWindow, channel: string, input: unknown) {
  for (const handler of ipcHandlers.get(channel) ?? []) handler({ sender: win.webContents }, input)
}

function ready(win: FakeWindow) {
  send(win, win.loaded?.endsWith("bubble.html") ? BubbleChannel : GestureChannel, { type: "ready" })
}

/** What the page does once it can listen: ask for the note, then say how tall it is. */
function showBubble(page = bubbles()[0]) {
  if (!page) throw new Error("no bubble")
  const before = page.webContents.sent.length
  ready(page)
  send(page, BubbleChannel, { type: "height", height: 140 })

  return page.webContents.sent.slice(before).filter((message) => message.channel === NoteChannel)
}

function shown(page = bubbles()[0]): Shown | undefined {
  const message = page?.webContents.sent.findLast((item) => item.channel === NoteChannel)

  return message?.data as Shown | undefined
}

function inside(bounds: Bounds, area: Area) {
  expect(bounds.x).toBeGreaterThanOrEqual(area.x)
  expect(bounds.y).toBeGreaterThanOrEqual(area.y)
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(area.x + area.width)
  expect(bounds.y + bounds.height).toBeLessThanOrEqual(area.y + area.height)
}

function onScreen(win: FakeWindow) {
  const area = screen.getDisplayMatching(win.getBounds()).workArea
  inside(win.getBounds(), area)
}

beforeEach(() => {
  windowSeq = 0
  bubbleMissing = false
  created.length = 0
  ipcHandlers.clear()
  screenHandlers.clear()
  displays = [primary, side]
  installTimers()
})

afterEach(() => {
  restoreTimers()
})

test("news is shown by the bubble or left for the computer, never both and never neither", async () => {
  const rig = desk()
  const first = appWindow(1)
  const second = appWindow(2)
  rig.add(first)
  main(rig.ctx as never)
  rig.add(second)
  ready(orbs()[0]!)

  const computer: string[] = []

  const deliver = async (item: OrbNote, win: AppWindow) => {
    const byBubble = await rig.api().tell(item, { window: win.id })

    if (!byBubble) computer.push(item.id)

    return byBubble
  }

  const told = [deliver(note("shop", { title: "Shop", message: "Order packed" }), first), deliver(note("mail", { title: "Mail" }), second)]
  expect(bubbles()).toHaveLength(1)
  const delivered = showBubble()
  expect(delivered.at(-1)?.data).toMatchObject({ note: { id: "mail" }, more: "1 more" })
  expect(bubbles()[0]?.shown).toBe(true)
  expect(await Promise.all(told)).toEqual([true, true])
  expect(computer).toEqual([])

  rig.api().dismiss("mail")
  expect(shown()?.note.id).toBe("shop")
  expect(computer).toEqual([])
  expect(bubbles()).toHaveLength(1)
})

test("news that arrives before the bubble's page is ready is the news that is shown", async () => {
  const rig = desk()
  const win = appWindow(1)
  rig.add(win)
  main(rig.ctx as never)
  ready(orbs()[0]!)
  send(orbs()[0]!, GestureChannel, { type: "grab" })
  send(orbs()[0]!, GestureChannel, { type: "drag", dx: -500, dy: -80 })

  const told = [
    rig.api().tell(note("shop"), { window: win.id }),
    rig.api().tell(note("mail", { title: "Mail", asks: true }), { window: win.id }),
  ]
  const page = bubbles()[0]!
  // The page is not listening yet: anything sent before ready is gone.
  page.webContents.sent.length = 0
  const delivered = showBubble(page)
  expect(delivered).toHaveLength(1)
  expect(delivered[0]?.data).toMatchObject({ note: { id: "mail", title: "Mail", asks: true }, more: "1 more", close: "Close" })
  expect(page.shown).toBe(true)
  expect(await Promise.all(told)).toEqual([true, true])
  const at = orbs()[0]!.getBounds()
  const bubbleAt = page.getBounds()
  // Beside it, whichever side it took: the bubble's edge touches the orb's.
  expect(Math.min(Math.abs(bubbleAt.x + bubbleAt.width - at.x), Math.abs(at.x + at.width - bubbleAt.x))).toBe(0)
  onScreen(page)
  onScreen(orbs()[0]!)
})

test("news while the orb is turned off is left for the computer, and a later one is not shown twice", async () => {
  const rig = desk()
  main(rig.ctx as never)
  expect(rig.api().tell(note("early"), { window: 1 })).toBe(false)
  expect(bubbles()).toHaveLength(0)

  const win = appWindow(1)
  rig.add(win)
  ready(orbs()[0]!)
  const live = rig.api().tell(note("live"), { window: win.id })
  showBubble()
  expect(await live).toBe(true)
  send(orbs()[0]!, GestureChannel, { type: "off" })
  expect(orbs()).toHaveLength(0)
  expect(bubbles()).toHaveLength(0)
  expect(rig.api().tell(note("after"), { window: win.id })).toBe(false)
  expect(bubbles()).toHaveLength(0)
  expect(rig.turns).toEqual([{ name: "rho-orb", on: false }])
})

test("a click brings that window forward and opens its news, not the other window's", () => {
  const rig = desk()
  const shop = appWindow(1, true)
  const mail = appWindow(2)
  rig.add(shop)
  main(rig.ctx as never)
  rig.add(mail)
  ready(orbs()[0]!)
  rig.focus(mail)
  rig.api().tell(note("shop-done", { title: "Shop" }), { window: shop.id })
  rig.api().tell(note("mail-ask", { title: "Mail", asks: true }), { window: mail.id })
  showBubble()
  expect(shown()?.note.id).toBe("mail-ask")

  send(bubbles()[0]!, BubbleChannel, { type: "open", id: "mail-ask" })
  expect(mail.shown).toBe(true)
  expect(mail.focused).toBe(true)
  expect(shop.shown).toBe(false)
  expect(shop.focused).toBe(false)
  expect(rig.events).toContainEqual({ name: "show", data: "mail-ask", window: mail.id })
  expect(shown()?.note.id).toBe("shop-done")

  send(bubbles()[0]!, BubbleChannel, { type: "open", id: "shop-done" })
  expect(shop.minimized).toBe(false)
  expect(shop.restores).toBe(1)
  expect(shop.shown).toBe(true)
  expect(shop.focused).toBe(true)
  expect(rig.events).toContainEqual({ name: "show", data: "shop-done", window: shop.id })
  expect(bubbles()).toHaveLength(0)
})

test("a click opens the chat the card showed, also when newer news was already on its way to it", () => {
  const rig = desk()
  const win = appWindow(1)
  rig.add(win)
  main(rig.ctx as never)
  ready(orbs()[0]!)
  rig.api().tell(note("shop"), { window: win.id })
  showBubble()
  rig.api().tell(note("mail"), { window: win.id })
  send(bubbles()[0]!, BubbleChannel, { type: "open", id: "shop" })
  expect(rig.events.filter((event) => event.name === "show").map((event) => event.data)).toEqual(["shop"])
  expect(shown()?.note.id).toBe("mail")
})

test("the X clears every note, and a click after that opens nothing", () => {
  const rig = desk()
  const win = appWindow(1)
  rig.add(win)
  main(rig.ctx as never)
  ready(orbs()[0]!)
  rig.api().tell(note("shop"), { window: win.id })
  rig.api().tell(note("mail"), { window: win.id })
  showBubble()
  const page = bubbles()[0]!
  send(page, BubbleChannel, { type: "close" })
  expect(bubbles()).toHaveLength(0)
  expect(page.destroyed).toBe(true)
  send(page, BubbleChannel, { type: "open", id: "mail" })
  expect(rig.events.filter((event) => event.name === "show")).toEqual([])
  expect(win.focused).toBe(false)
  void rig.api().tell(note("next"), { window: win.id })
  expect(bubbles()).toHaveLength(1)
  expect(showBubble().at(-1)?.data).toMatchObject({ note: { id: "next" }, more: "" })
})

test("a drag, a throw, and a display taken away keep the bubble beside the orb and on the screen", () => {
  const rig = desk()
  const win = appWindow(1)
  rig.add(win)
  main(rig.ctx as never)
  const orb = orbs()[0]!
  ready(orb)
  rig.api().tell(note("shop"), { window: win.id })
  showBubble()
  const bubble = bubbles()[0]!

  send(orb, GestureChannel, { type: "grab" })
  send(orb, GestureChannel, { type: "drag", dx: -1700, dy: 40 })
  send(orb, GestureChannel, { type: "drop" })
  onScreen(orb)
  onScreen(bubble)
  expect(rig.saved()).toEqual({ x: orb.getBounds().x, y: orb.getBounds().y })
  const dropped = orb.getBounds()

  send(orb, GestureChannel, { type: "throw", vx: 4000, vy: -3000 })
  expect(timers.size).toBe(1)

  for (let i = 0; i < 800 && timers.size > 0; i++) {
    tick(1)
    onScreen(orb)
    onScreen(bubble)
  }

  expect(timers.size).toBe(0)
  expect(orb.getBounds()).toMatchObject({ x: dropped.x, y: dropped.y })
  onScreen(bubble)

  displays = [primary]
  screenHandlers.get("display-removed")?.forEach((handler) => handler())
  const back = screen.getDisplayMatching(orb.getBounds()).workArea
  inside(orb.getBounds(), back)
  inside(bubble.getBounds(), back)
  expect(back).toEqual(primary.workArea)
})

test("a page that sends rubbish does not move, open, clear, or focus anything", () => {
  const rig = desk()
  const win = appWindow(1)
  rig.add(win)
  main(rig.ctx as never)
  const orb = orbs()[0]!
  ready(orb)
  rig.api().tell(note("shop"), { window: win.id })
  showBubble()
  const bubble = bubbles()[0]!
  const at = { orb: orb.getBounds(), bubble: bubble.getBounds() }
  // `off` is a real gesture, so it is not here: only things a page has no business sending.
  const rubbish = [null, "open", {}, { type: "listen" }, { type: "drag" }, { type: "drag", dx: Number.NaN, dy: 1 }, { type: "throw", vx: "fast", vy: 1 }, { type: "height" }, { type: "height", height: Number.POSITIVE_INFINITY }]

  for (const input of rubbish) {
    send(orb, GestureChannel, input)
    send(bubble, BubbleChannel, input)
    send(orb, BubbleChannel, input)
    send(bubble, GestureChannel, input)
  }

  // Opens a chat only by the id of a note.
  send(bubble, BubbleChannel, { type: "open" })
  send(bubble, BubbleChannel, { type: "open", id: 7 })

  // Rubbish moves nothing, not even a pixel.
  expect(orb.getBounds()).toEqual(at.orb)
  expect(bubble.getBounds()).toEqual(at.bubble)

  // A real height is clamped, and the bubble stays beside the orb on the screen.
  send(bubble, BubbleChannel, { type: "height", height: 10 })
  expect(bubble.getBounds()).toMatchObject({ x: at.bubble.x, width: 320, height: 60 })
  onScreen(bubble)
  expect(rig.events).toEqual([])
  expect(rig.logs).toEqual([])
  expect(win.focused).toBe(false)
  expect(shown()?.note.id).toBe("shop")
  expect(timers.size).toBe(0)
  expect(bubble.focuses).toBe(0)
  expect(bubble.shows).toBe(0)
})

test("turning the orb off, closing a window, or reloading leaves nothing of that news behind", () => {
  const rig = desk()
  const first = appWindow(1)
  const second = appWindow(2)
  rig.add(first)
  main(rig.ctx as never)
  rig.add(second)
  const orb = orbs()[0]!
  ready(orb)
  rig.api().tell(note("shop"), { window: first.id })
  rig.api().tell(note("mail"), { window: second.id })
  showBubble()

  rig.api().fresh(undefined, { window: first.id })
  expect(shown()?.note.id).toBe("mail")
  expect(orbs()).toHaveLength(1)

  rig.close(second)
  expect(bubbles()).toHaveLength(0)
  expect(orbs()).toHaveLength(1)
  void rig.api().tell(note("mail-again"), { window: second.id })
  expect(bubbles()).toHaveLength(1)
  showBubble()

  send(orb, GestureChannel, { type: "throw", vx: 800, vy: 0 })
  expect(timers.size).toBe(1)
  send(orb, GestureChannel, { type: "off" })
  expect(timers.size).toBe(0)
  expect(orbs()).toHaveLength(0)
  expect(bubbles()).toHaveLength(0)
  expect(ipcHandlers.get(GestureChannel)?.size ?? 0).toBe(0)
  expect(ipcHandlers.get(BubbleChannel)?.size ?? 0).toBe(0)
  expect(screenHandlers.get("display-removed")?.size ?? 0).toBe(0)
  expect(rig.events.some((event) => event.name === "quiet")).toBe(true)

  // The add-on switch stops the plugin, which is what removes its listeners for good.
  rig.stop()

  const again = appWindow(3)
  rig.add(again)
  expect(orbs()).toHaveLength(0)
  expect(rig.api().tell(note("while-off"), { window: again.id })).toBe(false)
})

test("the last window closing removes the orb, and a window that comes back brings it with the app", () => {
  const rig = desk()
  const win = appWindow(1)
  rig.add(win)
  main(rig.ctx as never)
  ready(orbs()[0]!)
  rig.api().tell(note("shop"), { window: win.id })
  showBubble()
  rig.close(win)
  expect(orbs()).toHaveLength(0)
  expect(bubbles()).toHaveLength(0)
  expect(ipcHandlers.get(GestureChannel)?.size ?? 0).toBe(0)
  rig.add(appWindow(4))
  expect(orbs()).toHaveLength(1)
  expect(bubbles()).toHaveLength(0)
})

test("the bubble never takes the keyboard, and a click still opens the news", () => {
  const rig = desk()
  const win = appWindow(1)
  rig.add(win)
  main(rig.ctx as never)
  ready(orbs()[0]!)
  rig.api().tell(note("shop"), { window: win.id })
  const page = bubbles()[0]!
  expect(page.focusable).toBe(false)
  expect(page.options.focusable).toBe(false)
  showBubble(page)
  expect(page.shows).toBe(0)
  expect(page.focuses).toBe(0)
  expect(page.focused).toBe(false)
  expect(page.inactiveShows).toBe(1)
  send(page, BubbleChannel, { type: "open", id: "shop" })
  expect(page.focuses).toBe(0)
  expect(page.focused).toBe(false)
  expect(win.focused).toBe(true)
  expect(rig.events).toContainEqual({ name: "show", data: "shop", window: win.id })
  const navigate = { preventDefault() { navigate.defaultPrevented = true }, defaultPrevented: false }
  page.webContents.navHandlers.forEach((handler) => handler(navigate))
  expect(navigate.defaultPrevented).toBe(true)
  expect(page.webContents.openHandlers[0]?.()).toEqual({ action: "deny" })
})

test("a window the system closes does not throw or leave its news unshown", () => {
  const rig = desk()
  const win = appWindow(1)
  rig.add(win)
  main(rig.ctx as never)
  const orb = orbs()[0]!
  ready(orb)
  rig.api().tell(note("shop"), { window: win.id })
  const bubble = bubbles()[0]!
  showBubble(bubble)

  expect(() => {
    bubble.destroyed = true
    bubble.webContents.destroyed = true
    bubble.emit("closed")
  }).not.toThrow()
  const again = bubbles()[0]
  expect(again).toBeDefined()
  expect(again).not.toBe(bubble)
  expect(showBubble(again).at(-1)?.data).toMatchObject({ note: { id: "shop" } })

  expect(() => {
    orb.destroyed = true
    orb.webContents.destroyed = true
    orb.emit("closed")
  }).not.toThrow()
  expect(orbs()).toHaveLength(0)
  expect(bubbles()).toHaveLength(0)
  expect(ipcHandlers.get(GestureChannel)?.size ?? 0).toBe(0)
  expect(screenHandlers.get("display-removed")?.size ?? 0).toBe(0)
  expect(rig.api().tell(note("after"), { window: win.id })).toBe(false)
})

test("a bubble destroyed before its closed event arrives does not break the orb closing", () => {
  const rig = desk()
  const win = appWindow(1)
  rig.add(win)
  main(rig.ctx as never)
  const orb = orbs()[0]!
  ready(orb)
  rig.api().tell(note("shop"), { window: win.id })
  const bubble = bubbles()[0]!
  showBubble(bubble)

  // The system took both windows at once; the bubble's `closed` is still on its way when the orb's arrives.
  bubble.destroyed = true
  bubble.webContents.destroyed = true
  orb.destroyed = true
  orb.webContents.destroyed = true

  expect(() => orb.emit("closed")).not.toThrow()
  expect(orbs()).toHaveLength(0)
  expect(ipcHandlers.get(GestureChannel)?.size ?? 0).toBe(0)
  expect(screenHandlers.get("display-removed")?.size ?? 0).toBe(0)
})

test("a bubble whose page does not load, or breaks, says so, and the computer shows the news", async () => {
  const rig = desk()
  const win = appWindow(1)
  rig.add(win)
  main(rig.ctx as never)
  ready(orbs()[0]!)

  bubbleMissing = true
  expect(await rig.api().tell(note("lost"), { window: win.id })).toBe(false)
  expect(bubbles()).toHaveLength(0)

  bubbleMissing = false
  const told = rig.api().tell(note("shop"), { window: win.id })
  showBubble()
  expect(shown()).toMatchObject({ note: { id: "shop" }, more: "" })
  expect(await told).toBe(true)

  const broken = rig.api().tell(note("mail"), { window: win.id })
  bubbles()[0]!.webContents.goneHandlers.forEach((gone) => gone())
  expect(await broken).toBe(false)
  expect(bubbles()).toHaveLength(0)

  const next = rig.api().tell(note("next"), { window: win.id })
  showBubble()
  expect(await next).toBe(true)
})

test("news taken back before the bubble is up was not shown", async () => {
  const rig = desk()
  const win = appWindow(1)
  rig.add(win)
  main(rig.ctx as never)
  ready(orbs()[0]!)
  const told = rig.api().tell(note("shop"), { window: win.id })
  rig.api().dismiss("shop")
  expect(await told).toBe(false)
  expect(bubbles()).toHaveLength(0)
})

test("the bubble's tail points at the orb again when a drag puts the orb on its other side", () => {
  const rig = desk()
  const win = appWindow(1)
  rig.add(win)
  main(rig.ctx as never)
  const orb = orbs()[0]!
  ready(orb)
  void rig.api().tell(note("shop"), { window: win.id })
  showBubble()
  const before = shown()!.side
  send(orb, GestureChannel, { type: "grab" })
  send(orb, GestureChannel, { type: "drag", dx: -10, dy: 0 })
  expect(shown()!.side).toBe(before)
  send(orb, GestureChannel, { type: "drag", dx: 20 - orb.getBounds().x, dy: 0 })
  expect(shown()!.side).not.toBe(before)
})
