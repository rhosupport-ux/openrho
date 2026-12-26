import { createServer } from "node:http"
import electron from "electron"
import { openSignIn } from "./passwords/window"

// A site that signs in and lands on a page of the account that shows a password field (a "change password" form), and
// the same site without one. The window should end as soon as the account is open.

const PASSWORD = "Sommer-1!"

const page = (body: string) => `<!doctype html><title>shop</title><body>${body}</body></html>`

const form = (action: string) =>
  `<form method="post" action="${action}"><input name="user" autocomplete="username"><input name="pass" type="password" autocomplete="current-password"><button>Sign in</button></form>`

const seen: string[] = []

const server = createServer((request, response) => {
  const url = new URL(request.url ?? "/", "http://localhost")
  let body = ""
  request.on("data", (part) => (body += part))
  request.on("end", () => {
    seen.push(`${request.method} ${url.pathname}`)

    const html = (text: string) => (
      response.writeHead(200, { "content-type": "text/html", "cache-control": "no-store" }),
      response.end(text)
    )

    if (url.pathname === "/login") return html(page("<h1>Sign in</h1>" + form("/account")))

    if (url.pathname === "/plain-login") return html(page("<h1>Sign in</h1>" + form("/plain-account")))

    if (url.pathname === "/code-login") return html(page("<h1>Sign in</h1>" + form("/code-account")))

    if (url.pathname === "/hidden-login") return html(page("<h1>Sign in</h1>" + form("/hidden-account")))

    if (url.pathname === "/account")
      return html(
        page(
          '<h1>Welcome</h1><p>Your account</p><a href="/out">Sign out</a><form method="post" action="/change"><input name="current" type="password" autocomplete="current-password"><button>Change password</button></form>',
        ),
      )

    if (url.pathname === "/plain-account")
      return html(page('<h1>Welcome</h1><p>Your account</p><a href="/out">Sign out</a>'))

    if (url.pathname === "/code-account")
      return html(
        page(
          '<h1>Welcome</h1><p>Your account</p><a href="/out">Sign out</a><form><input name="otp" autocomplete="one-time-code" placeholder="Set up a code"><button>Continue</button></form>',
        ),
      )

    if (url.pathname === "/hidden-account")
      return html(
        page(
          '<h1>Welcome</h1><p>Your account</p><a href="/out">Sign out</a><form style="display:none"><input name="current" type="password"><button>Change password</button></form>',
        ),
      )

    if (url.pathname === "/change") return html(page('<h1>Welcome</h1><p>Your account</p><a href="/out">Sign out</a>'))

    if (url.pathname === "/out") return html(page("<h1>Signed out</h1>"))
    html(page("<h1>Home</h1>"))
  })
})

void electron.app.whenReady().then(async () => {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
  const address = server.address()
  const origin = `http://localhost:${address instanceof Object ? address.port : 0}`
  const win = new electron.BrowserWindow({ show: false, width: 900, height: 700 })
  const result: Record<string, { outcome: string; ms: number } | string | readonly string[]> = {}

  const sign = async (path: string) => {
    const from = Date.now()

    const outcome = await openSignIn({
      parent: win,
      partition: `window-field-${path.slice(1)}`,
      downloads: new Map(),
      title: "OpenRho",
      entry: { site: origin, address: origin + path, username: "anna", password: PASSWORD },
      passkeys: false,
      focus: false,
      signal: AbortSignal.timeout(20_000),
    })

    return { outcome, ms: Date.now() - from }
  }

  try {
    result.withField = await sign("/login")
    result.plain = await sign("/plain-login")
    result.withCode = await sign("/code-login")
    result.hiddenField = await sign("/hidden-login")
  } catch (cause) {
    result.stopped = String(cause instanceof Error ? cause.stack : cause)
  }

  result.seen = seen
  server.close()
  process.stdout.write(JSON.stringify(result) + "\n", () => electron.app.exit(0))
})
