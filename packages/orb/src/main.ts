// The orb as a program of its own: one window that floats, moves and remembers its place. It talks to the OpenRho
// engine that is already running, or starts the one it was shipped with, so both doors share chats and sign-in.
// The bar and the small chat come next; the drawing, the gestures and the throw are the add-on's, not copies.
import { app, BrowserWindow, dialog, globalShortcut, ipcMain, Menu, nativeTheme, screen, Tray } from "electron"
import { spawn } from "node:child_process"
import { readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { Service } from "@openrho/client/service"
import { notOlderThan } from "@openrho/client/service-version"
import { loginEntry, startsAtLogin } from "../../desktop/src/main/service/orb-login"
import { CALL_TAKEN } from "../../desktop/src/shared/deep-links"
import { GestureChannel, LookChannel, type OrbGesture } from "../../plugins/rho-orb/src/shared"
import { keepInside } from "../../plugins/rho-orb/src/throw"
import { createBar } from "./bar"
import { openrho } from "./call"
import { createDriveRho } from "./driverho"
import { createEye } from "./eye"
import { entries } from "./menu"
import { until } from "./until"
import { ORB as SIZE } from "./group"
import { seat } from "./seat"

// One orb on a computer, whichever door started it.
if (!app.requestSingleInstanceLock()) app.quit()
else void app.whenReady().then(start)

function start() {
  const theme = process.env.ORB_THEME
  if (theme === "light" || theme === "dark") nativeTheme.themeSource = theme
  // Not __dirname: the build writes the source folder into it. Inside OpenRho the pages lie elsewhere (ORB_PAGES).
  const pages = process.env.ORB_PAGES ?? path.join(app.getAppPath(), "dist/page")
  const file = path.join(app.getPath("userData"), "seat.json")
  const win = new BrowserWindow({
    ...seat(read(file), screen.getPrimaryDisplay().workArea, SIZE),
    width: SIZE,
    height: SIZE,
    show: false,
    frame: false,
    transparent: true,
    resizable: false,
    hasShadow: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    fullscreenable: false,
    // The app leaves this name out of the windows Rho may look at, so the page does not rename it.
    title: "Rho orb",
    webPreferences: { preload: path.join(pages, "preload.cjs") },
  })
  win.on("page-title-updated", (event) => event.preventDefault())
  // His own page is a file of ours: it opens no window and goes nowhere.
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }))
  win.webContents.on("will-navigate", (event) => event.preventDefault())
  let grabbed = win.getBounds()
  // Inside OpenRho (ORB_LOGIN names the orb's own entry) a Mac offers no start at sign-in: macOS starts a program
  // without arguments, which would open OpenRho and not the orb.
  const inside = process.env.ORB_LOGIN
  const platform = inside && process.platform === "darwin" ? "linux" : process.platform
  const login = loginEntry(process.platform, inside, process.execPath)
  ipcMain.on("orb:files", (event, files) => event.sender === win.webContents && bar?.drop(files))
  const drive = createDriveRho([process.env.ORB_DRIVERHO ?? "driverho", "mcp"])
  const looking = path.join(app.getPath("userData"), "look.json")
  const eye = createEye({
    ask: async () => {
      const chosen = await dialog.showMessageBox({
        type: "question",
        title: "Rho",
        message: "May I look at your screen while we talk?",
        buttons: ["This talk", "Always", "No"],
        defaultId: 2,
        cancelId: 2,
        noLink: true,
      })
      return (["talk", "always", "no"] as const)[chosen.response] ?? "no"
    },
    always: {
      read: () => (read(looking) as { always?: unknown } | undefined)?.always === true,
      write: (value) => writeFileSync(looking, JSON.stringify({ always: value })),
    },
    see: () => drive.see(),
  })
  let bar: ReturnType<typeof createBar> | undefined
  const program = openrho(process)
  // Started by the menu press alone. A running app gets the flag from its second start; else this one stays running.
  const call =
    program &&
    (() =>
      void spawn(program, ["--call"], {
        detached: true,
        stdio: "ignore",
        // A press is a new call, also when this orb was itself started under a called OpenRho.
        env: { ...process.env, [CALL_TAKEN]: undefined },
      })
        .on("error", (error) => console.error(`could not call: ${error.message}`))
        .unref())
  ipcMain.on(GestureChannel, (event, message: OrbGesture) => {
    if (event.sender !== win.webContents) return
    if (message.type === "ready")
      return win.webContents.send(LookChannel, { phase: "idle", level: 0, visible: true, label: "Rho" })
    // A press opens the bar out of the orb, and the same press puts it back.
    if (message.type === "talk" || message.type === "open") return bar?.toggle()
    if (message.type === "grab") grabbed = win.getBounds()
    if (message.type === "drag") {
      const at = { x: grabbed.x + message.dx, y: grabbed.y + message.dy }
      const area = screen.getDisplayNearestPoint({ x: Math.round(at.x), y: Math.round(at.y) }).workArea
      win.setBounds({ ...keepInside(at, area, SIZE), width: SIZE, height: SIZE })
    }
    if (message.type === "drop" && !bar?.open()) writeFileSync(file, JSON.stringify(win.getBounds()))
    if (message.type === "off") menu().popup()
  })
  function menu(seen?: { hidden: boolean; flip: () => void }) {
    return Menu.buildFromTemplate(
      entries({
        platform,
        atLogin: startsAtLogin(process.platform, inside, app.getLoginItemSettings(login)),
        settings: bar && ((tab) => bar?.settings(tab)),
        startAtLogin: (openAtLogin) => app.setLoginItemSettings({ ...login, openAtLogin }),
        stopLooking: () => eye.off(),
        quit: () => app.quit(),
        call: call || undefined,
        // The same OpenRho that takes the calls: it opens beside him, or comes forward if it is open.
        openEverything:
          program === undefined
            ? undefined
            : () =>
                spawn(program, [], { detached: true, stdio: "ignore" })
                  .on("error", (error) => console.error("OpenRho did not open", error))
                  .unref(),
        seen,
      }),
    )
  }
  // Beside the clock, where that takes a click and a right click: the way to him when he is hidden.
  const icon = process.platform === "linux" ? undefined : process.env.ORB_ICON
  const tray = icon === undefined ? undefined : new Tray(icon)
  tray?.setToolTip("Rho")
  tray?.on("click", () => {
    win.showInactive()
    bar?.toggle()
  })
  tray?.on("right-click", () =>
    tray.popUpContextMenu(
      menu({
        hidden: !win.isVisible(),
        flip: () => {
          if (!win.isVisible()) return win.showInactive()
          if (bar?.open()) bar.toggle()
          win.hide()
        },
      }),
    ),
  )
  win.once("ready-to-show", () => win.showInactive())
  // One press and two both open the bar here, so a press does not wait to see whether a second one follows.
  void win.loadFile(path.join(pages, "orb.html"), { query: { single: "" } })
  // ORB_ENGINE is the openrho-cli this orb was shipped with; without it only a running engine is used.
  const engine = process.env.ORB_ENGINE
  // Its version, where the one who started the orb knows it: an older engine that still runs is then replaced, as
  // OpenRho itself does, because the app it serves has no bar.
  const version = process.env.ORB_ENGINE_VERSION
  void until(
    () =>
      engine
        ? Service.ensure({
            command: [engine, "serve", "--service"],
            ...(version && { version: notOlderThan(version) }),
          })
        : Service.discover(),
    3000,
  ).then((found) => {
    console.log(`engine ${found.url}`)
    // ORB_UI points at the app's development server; a shipped orb uses the app its engine serves.
    bar = createBar({ orb: win, engine: found, ui: process.env.ORB_UI ?? found.url, pages, eye })
    // One key from anywhere. The person's own choice of key comes with the settings.
    const press = () => {
      if (!win.isVisible()) win.showInactive()
      bar?.toggle()
    }
    if (!globalShortcut.register("CommandOrControl+Alt+Space", press))
      console.error("that key is taken by another program")
  })
  app.on("will-quit", () => {
    tray?.destroy()
    globalShortcut.unregisterAll()
    void drive.close()
  })
}

function read(file: string): unknown {
  try {
    return JSON.parse(readFileSync(file, "utf8"))
  } catch {
    return undefined
  }
}
