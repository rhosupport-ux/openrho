import { createServer } from "node:http"
import electron from "electron"
import { createCdp } from "./cdp"
import { createTabPasswords } from "./passwords/tab"
import { createTestPasswords } from "./passwords/test-store"

// A sign-in page with a search form beside the sign-in form. The person types a password, then uses the page's own
// search box: no sign-in is sent. Does OpenRho call it one and offer to save the password? The sign-in button is the
// control: it sends the form for real, and a save card there is right.

const PASSWORD = "Another-9!"

const paths: string[] = []

const sends = { posts: 0, paths }

interface Page {
  readonly url: string
  readonly asks: string[]
  readonly saved: { readonly username: string; readonly password: string | undefined }[]
}

interface Outcome {
  searchSubmit?: Page
  signInButton?: Page
  sends?: typeof sends
  failed?: string
  stopped?: string
}

const page = (body: string) => `<!doctype html><title>shop</title><body>${body}</body></html>`

const server = createServer((request, response) => {
  const url = new URL(request.url ?? "/", "http://localhost")
  let body = ""
  request.on("data", (part) => (body += part))
  request.on("end", () => {
    sends.paths.push(`${request.method} ${url.pathname}`)

    if (request.method === "POST") sends.posts++

    const html = (text: string) => (
      response.writeHead(200, { "content-type": "text/html", "cache-control": "no-store" }),
      response.end(text)
    )

    if (url.pathname === "/login")
      return html(
        page(
          '<h1>Sign in</h1><form method="post" action="/session"><input name="user" autocomplete="username"><input name="pass" type="password" autocomplete="current-password"><button id="sign">Sign in</button></form><form action="/search" method="get"><input name="q" value="shoes"><button id="find">Search</button></form>',
        ),
      )

    if (url.pathname === "/search") return html(page("<h1>Results</h1>"))

    if (url.pathname === "/session") return html(page("<h1>Welcome</h1>"))
    html(page("<h1>Home</h1>"))
  })
})

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

void electron.app.whenReady().then(async () => {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
  const address = server.address()
  const port = address instanceof Object ? address.port : 0
  const origin = `http://localhost:${port}`
  const win = new electron.BrowserWindow({ show: true, width: 900, height: 700 })
  const result: Outcome = {}

  const open = async (partition: string) => {
    // Each case has its own store, so one case's saved password cannot hide the next one's offer.
    const { store } = createTestPasswords()
    const view = new electron.WebContentsView({ webPreferences: { sandbox: true, contextIsolation: true, partition } })
    win.contentView.addChildView(view)
    view.setBounds({ x: 0, y: 0, width: 900, height: 700 })
    const contents = view.webContents
    const cdp = createCdp(contents)
    const asks: { type: string; host: string; accounts: readonly string[] }[] = []

    const passwords = createTabPasswords({
      cdp,
      store,
      ask: (ask) => {
        asks.push(ask)
        const waiting = Promise.withResolvers<{ choice: "yes" | "no"; account: number } | undefined>()
        // The fill question is declined; the save question is answered yes, so a save would really happen.
        setTimeout(() => waiting.resolve({ choice: ask.type === "fill" ? "no" : "yes", account: 0 }), 0)

        return { answer: waiting.promise, close: () => waiting.resolve(undefined) }
      },
      reachable: () => false,
      mark: () => undefined,
      forget: () => undefined,
      failed: (cause) => void (result.failed = String(cause)),
    })

    const ready = Promise.all([cdp.send("Runtime.enable"), passwords.attach()])
    await contents.loadURL(origin + "/login")
    await ready
    await wait(300)

    await contents.executeJavaScript('document.querySelector("[name=pass]").focus()')
    await cdp.send("Input.insertText", { text: PASSWORD })
    await wait(300)

    return { contents, store, asks }
  }

  const state = async (one: Awaited<ReturnType<typeof open>>) => ({
    url: one.contents.getURL().replace(origin, ""),
    asks: one.asks.map((ask) => ask.type),
    saved: await Promise.all(
      one.store
        .state()
        .items.map(async (item) => ({ username: item.username, password: (await one.store.open(item.id))?.password })),
    ),
  })

  try {
    // A: the person types a password, then uses the page's own search box.
    const search = await open("stray-search")
    await search.contents.executeJavaScript('document.querySelector("#find").click()')
    await wait(3_000)
    result.searchSubmit = await state(search)

    // B: the same page and typing, but the sign-in button: the site really gets the password.
    const button = await open("stray-button")
    await button.contents.executeJavaScript('document.querySelector("#sign").click()')
    await wait(3_000)
    result.signInButton = await state(button)

    result.sends = sends
  } catch (cause) {
    result.stopped = String(cause instanceof Error ? cause.stack : cause)
  }

  server.close()
  process.stdout.write(JSON.stringify(result) + "\n", () => electron.app.exit(0))
})
