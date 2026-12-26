import { createServer } from "node:http"
import electron from "electron"
import { createCdp } from "./cdp"
import { showsPassword } from "./passwords/shows"
import { createUsedPasswords } from "./passwords/used"

// The Electron main process of `electron-password-picture.test.ts`, bundled and run by the pinned Electron. A page
// writes a saved password back as itself, with named entities, with numeric ones, and with a non-breaking space: a
// picture of any of them carries it.

const PASSWORD = "Sommer-1! & more"

const page = (body: string) => `<!doctype html><title>shop</title><body>${body}</body></html>`

const PAGES: ReadonlyMap<string, string> = new Map([
  ["/plain", page(`<p>${PASSWORD.replaceAll("&", "&amp;")}</p>`)],
  ["/nbsp", page("<p>Sommer-1!&nbsp;&amp;&nbsp;more</p>")],
  ["/numeric", page("<p>Sommer-1! &#38; more</p>")],
  ["/hex", page("<p>Sommer-1! &#x26; more</p>")],
  ["/nothing", page("<p>nothing here</p>")],
])

const server = createServer((request, response) => {
  const url = new URL(request.url ?? "/", "http://localhost")
  response.writeHead(200, { "content-type": "text/html", "cache-control": "no-store" })
  response.end(PAGES.get(url.pathname) ?? page("<h1>Home</h1>"))
})

void electron.app.whenReady().then(async () => {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
  const address = server.address()
  const origin = `http://localhost:${address instanceof Object ? address.port : 0}`
  const win = new electron.BrowserWindow({ show: false, width: 800, height: 600 })
  const used = createUsedPasswords()
  used.add(PASSWORD)
  // oxlint-disable-next-line anti-slop/no-unsafe-dictionary-type -- the report this fixture prints as JSON
  const result: Record<string, unknown> = {}

  for (const path of PAGES.keys()) {
    const view = new electron.WebContentsView({ webPreferences: { sandbox: true, contextIsolation: true, partition: "picture" } })
    win.contentView.addChildView(view)
    view.setBounds({ x: 0, y: 0, width: 800, height: 600 })
    const contents = view.webContents
    const cdp = createCdp(contents)

    try {
      await contents.loadURL(origin + path)
      result[path] = (await showsPassword(cdp, [], used.visible())) ?? "no picture refused"
    } catch (cause) {
      result[path] = `error: ${String(cause instanceof Error ? cause.message : cause)}`
    } finally {
      if (!contents.isDestroyed()) cdp.dispose()
    }
  }

  server.close()
  process.stdout.write(JSON.stringify(result) + "\n", () => electron.app.exit(0))
})
