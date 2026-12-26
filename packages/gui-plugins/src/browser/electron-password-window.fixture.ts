import { createServer } from "node:http"
import electron from "electron"
import { openSignIn } from "./passwords/window"

// The Electron main process of `electron-password-window.test.ts`, bundled and run by the pinned Electron. Three
// sign-in pages on localhost: one greets the visitor and draws its form at five seconds, one only greets, and one has
// its form removed as the page comes up. The window must not call any of them signed in unless the password was sent.

const PASSWORD = "Sommer-1!"

/** The case of every sign-in that arrived with the password. */
const sends: string[] = []

const seen: string[] = []

const form = (action: string) =>
  `<form method="post" action="${action}"><input name="user" autocomplete="username"><input name="pass" type="password" autocomplete="current-password"><button>Sign in</button></form>`

const page = (body: string) => `<!doctype html><title>shop</title><body>${body}</body></html>`

const server = createServer((request, response) => {
  const url = new URL(request.url ?? "/", "http://localhost")
  let body = ""
  request.on("data", (part) => (body += part))
  request.on("end", () => {
    const sent = new URLSearchParams(body)
    const name = url.searchParams.get("case") ?? ""
    seen.push(`${request.method} ${url.pathname}`)

    if (url.pathname === "/session" && sent.get("pass") === PASSWORD) sends.push(name)

    const html = (text: string) => (
      response.writeHead(200, { "content-type": "text/html", "cache-control": "no-store" }),
      response.end(text)
    )

    // A site that does not take the password and shows its form again.
    if (url.pathname === "/session" && name === "again")
      return html(page("<h1>Sign in</h1>" + form("/session?case=again")))

    if (url.pathname === "/session") return html(page("<h1>Welcome</h1>"))

    if (url.pathname === "/again") return html(page("<h1>Sign in</h1>" + form("/session?case=again")))

    // A page that draws its form anew as soon as somebody writes in it.
    if (url.pathname === "/anew")
      return html(
        page(
          "<h1>Sign in</h1>" +
            form("/session?case=anew") +
            '<script>let once = false; addEventListener("input", () => { if (once) return; once = true; const old = document.querySelector("form"); const next = old.cloneNode(true); next.pass.value = ""; old.after(next) }, true)</script>',
        ),
      )

    if (url.pathname === "/plain") return html(page("<h1>Sign in</h1>" + form("/session?case=plain")))

    if (url.pathname === "/late-greet")
      return html(
        page(
          '<h1>Sign in</h1><p>Welcome back</p><div id="slot"></div><script>setTimeout(() => { document.getElementById("slot").innerHTML = ' +
            JSON.stringify(form("/session?case=late")) +
            " }, 5000)</script>",
        ),
      )

    if (url.pathname === "/greet") return html(page("<h1>Sign in</h1><p>Welcome back</p>"))

    if (url.pathname === "/vanish")
      return html(
        page(
          "<h1>Sign in</h1>" +
            form("/session?case=vanish") +
            '<script>addEventListener("DOMContentLoaded", () => document.querySelector("form")?.remove())</script>',
        ),
      )

    html(page("<h1>Home</h1>"))
  })
})

void electron.app.whenReady().then(async () => {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
  const address = server.address()
  const origin = `http://localhost:${address instanceof Object ? address.port : 0}`
  const win = new electron.BrowserWindow({ show: false, width: 900, height: 700 })
  // oxlint-disable-next-line anti-slop/no-unsafe-dictionary-type -- the report this fixture prints as JSON
  const result: Record<string, unknown> = {}

  const sign = async (name: string, path: string, wait?: number) => {
    const from = Date.now()

    const outcome = await openSignIn({
      parent: win,
      partition: `window-${name}`,
      downloads: new Map(),
      title: "OpenRho",
      entry: { site: origin, address: origin + path, username: "anna", password: PASSWORD },
      passkeys: false,
      focus: false,
      signal: wait ? AbortSignal.timeout(wait) : new AbortController().signal,
    })

    return { outcome, ms: Date.now() - from, sends: sends.filter((item) => item === name).length }
  }

  try {
    // Apart, so one page's half minute does not hold up another's form.
    const [plain, late, greet, vanish, again, anew] = await Promise.all([
      sign("plain", "/plain"),
      sign("late", "/late-greet"),
      sign("greet", "/greet"),
      sign("vanish", "/vanish"),
      sign("again", "/again", 15_000),
      sign("anew", "/anew", 15_000),
    ])

    Object.assign(result, { plain, late, greet, vanish, again, anew })
  } catch (cause) {
    result.stopped = String(cause instanceof Error ? cause.stack : cause)
  }

  result.seen = seen
  server.close()
  process.stdout.write(JSON.stringify(result) + "\n", () => electron.app.exit(0))
})
