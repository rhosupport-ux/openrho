import { writeFile } from "node:fs/promises"
import { join } from "node:path"
import { app, dialog, shell, type BrowserWindow, type WebContents } from "electron"
import type { Plugin } from "@openrho/plugin/gui/main"
import { Pages, type Shown } from "./contract"
import { address, fileName, shown, state, type Saved } from "./page"

// No event says that a page came on screen or left it.
const LOOK_MS = 500

export const main: Plugin.MainSetup = (ctx) => {
  // By window: a closed one no longer says its id.
  const showing = new Map<BrowserWindow, Shown>()
  const saved = new WeakMap<WebContents, Saved>()

  const page = (window: number) => {
    const win = ctx.windows.get(window)
    return win && !win.isDestroyed() ? shown(win.contentView) : undefined
  }

  const look = (window: number) => {
    const contents = page(window)
    return state(contents?.getURL(), contents && saved.get(contents))
  }

  const provider = ctx.provide(Pages, {
    state: look,
    async save(_, caller) {
      const contents = page(caller.window)
      const win = ctx.windows.get(caller.window)
      if (!contents || !win) return "none"
      const choice = await dialog.showSaveDialog(win, {
        defaultPath: join(app.getPath("documents"), fileName(contents.getTitle())),
        filters: [{ name: "PDF", extensions: ["pdf"] }],
      })
      if (choice.canceled || !choice.filePath) return "cancelled"
      // The page's own size: a slide is a slide, an invoice a sheet of paper. Its colours are part of it.
      await writeFile(choice.filePath, await contents.printToPDF({ preferCSSPageSize: true, printBackground: true }))
      saved.set(contents, { page: address(contents.getURL()), file: choice.filePath })
      return "saved"
    },
    async open(_, caller) {
      const contents = page(caller.window)
      const last = contents && saved.get(contents)
      const problem = last && (await shell.openPath(last.file))
      if (problem) throw new Error(problem)
    },
  })

  const timer = setInterval(() => {
    for (const win of ctx.windows.list()) {
      const now = look(win.id)
      if (showing.get(win) === now) continue
      showing.set(win, now)
      provider.changed(win.id)
    }
  }, LOOK_MS)

  ctx.windows.on("close", (win) => void showing.delete(win))

  return () => clearInterval(timer)
}
