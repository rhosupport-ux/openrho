import { createServer } from "node:http"
import electron from "electron"
import { createCdp } from "./cdp"
import type { PasswordAsk, PasswordChoice } from "./ipc"
import { createTabPasswords } from "./passwords/tab"
import { createTestPasswords } from "./passwords/test-store"
import { openSignIn } from "./passwords/window"

// The Electron main process of `electron-passwords.test.ts`, bundled and run by the pinned Electron. It prints one JSON
// line. The sites are on localhost, the one place a password may be filled without https.

const PASSWORDS: ReadonlyMap<string, string> = new Map([["anna", "Sommer-1!"], ["ben", "Winter-2!"], ["cleo", "Herbst-3!"], ["dora", "Wrong"]])

const sends = { dora: 0, all: 0 }

const page = (body: string) => `<!doctype html><title>shop</title><body>${body}</body>`

const login = (action: string, extra = "") =>
  page(`<h1>Sign in</h1>${extra}<form method="post" action="${action}"><input name="user" autocomplete="username"><input name="pass" type="password" autocomplete="current-password"><button>Sign in</button></form>`)

const PAGES: ReadonlyMap<string, string> = new Map(
  Object.entries({
  "/login": login("/session"),
  "/code-login": login("/code-session"),
  "/hidden": page(`<p>News</p><form style="opacity:0;position:absolute"><input name="user"><input type="password"></form><div style="clip-path:inset(50%)"><input name="u2"><input type="password"></div><div style="clip-path:inset(0 100% 0 0)"><input name="u3"><input type="password"></div><div style="filter:opacity(0.05)"><input name="u4"><input type="password"></div>`),
  "/puzzle-login": login("/puzzle-session"),
  "/odd-login": login("/odd-session"),
  "/security-login": login("/security-session"),
  "/late-login": page(`<h1>Loading</h1><script>setTimeout(() => { document.body.innerHTML = '<form method="post" action="/session"><input name="user" autocomplete="username"><input name="pass" type="password"><button>Sign in</button></form>' }, 9000)</script>`),
  "/sure-login": login("/sure-session"),
  "/pass-only": page(`<h1>Welcome back</h1><form method="post" action="/home"><input name="pass" type="password" autocomplete="current-password"><button>Sign in</button></form>`),
  "/poison": page(`<form method="post" action="/home"><input name="user"><input name="pass" type="password" autocomplete="current-password"><button>Sign in</button></form><script>setTimeout(() => { document.querySelector("[name=pass]").value = "document"; document.forms[0].requestSubmit() }, 500)</script>`),
  "/framed": page(`<iframe src="/login" width="600" height="400"></iframe>`),
  "/step1": page(`<h1>Sign in</h1><form method="post" action="/step2"><input name="user" autocomplete="username"><button>Next</button></form>`),
  "/named-login": page(`<h1>Sign in</h1><form method="post" action="/named-code"><input name="user" autocomplete="username"><button>Next</button></form>`),
  "/named-code": page(`<h1>Check your code</h1><form method="post" action="/named-welcome"><input name="otp" autocomplete="one-time-code"><button>Continue</button></form>`),
  "/named-welcome": page(`<h1>Welcome</h1><p>Your account</p><a href="/named-logout">Sign out</a>`),
  "/locked-login": login("/locked-session"),
  "/continue-login": login("/continue-session"),
  "/verify-login": login("/verify-session"),
  "/challenge-login": login("/challenge-session"),
  "/picture-login": login("/picture-session"),
  "/click-login": login("/click-session"),
  "/news-login": login("/news-session"),
  "/out-login": login("/out-session"),
  }),
)

const server = createServer((request, response) => {
  const url = new URL(request.url ?? "/", "http://localhost")
  let body = ""
  request.on("data", (part) => (body += part))
  request.on("end", () => {
    const sent = new URLSearchParams(body)
    const user = sent.get("user") ?? ""
    const right = PASSWORDS.get(user) === sent.get("pass") && user !== "dora"
    const html = (text: string, headers = {}) => (response.writeHead(200, { "content-type": "text/html", ...headers }), response.end(text))

    if (user === "dora") sends.dora++

    // A site that never answers.
    if (url.pathname === "/slow") return

    if (request.method === "POST") sends.all++

    // Signed in, on a page of the account whose address could be a step.
    if (url.pathname === "/security-session") return (response.writeHead(303, { location: "/account/security" }), response.end())

    // "Are you sure you want to leave?"
    if (url.pathname === "/sure-session") return html(login("/sure-session", `<p>Wrong</p><script>addEventListener("beforeunload", (event) => { event.preventDefault(); event.returnValue = "x" })</script>`))

    if (url.pathname === "/session") return right ? html(page("<h1>Welcome</h1>"), { "set-cookie": `who=${user}; Path=/` }) : html(login("/session", "<p>Wrong</p>"))

    if (url.pathname === "/code-session") return html(page(`<h1>Your code</h1><form method="post" action="/code"><input name="otp" autocomplete="one-time-code"><button>Go</button></form>`))

    if (url.pathname === "/puzzle-session") return html(page(`<h1>One more step</h1><form method="post" action="/code"><input name="answer"><button>Continue</button></form>`))

    if (url.pathname === "/odd-session") return html(page(`<h1>Turn the picture</h1><div style="width:300px;height:300px">picture</div><form method="post" action="/code"></form>`))

    // Signed in, on a page with fields of its own.
    if (url.pathname === "/code") return html(page(`<h1>Welcome</h1><form><input name="q" placeholder="Search"><button>Go on</button></form><form><input type="email"><button>Subscribe</button></form>`), { "set-cookie": "code=ok; Path=/" })

    if (url.pathname === "/step2") return html(page(`<h1>Sign in</h1><form method="post" action="/session"><input type="hidden" name="user" value="${user}"><input name="pass" type="password"><button>Sign in</button></form>`))

    // A refusal with no form to try again in: a locked account.
    if (url.pathname === "/locked-session") return html(page("<h1>Your account is locked</h1><p>Too many attempts. Try again later.</p>"))

    // Signed in, on a page with a form of its own, and on pages whose addresses speak of a further step.
    if (url.pathname === "/continue-session") return (response.writeHead(303, { location: "/welcome" }), response.end())

    if (url.pathname === "/welcome") return html(page('<h1>Welcome</h1><p>Your account</p><form><input type="email" placeholder="Your email"><button>Continue</button></form>'))

    if (url.pathname === "/verify-session") return (response.writeHead(303, { location: "/verify-email" }), response.end())

    if (url.pathname === "/verify-email") return html(page("<h1>Check your email</h1><p>We sent you a link to verify your address.</p>"))

    if (url.pathname === "/challenge-session") return (response.writeHead(303, { location: "/challenge" }), response.end())

    if (url.pathname === "/challenge") return html(page("<h1>Welcome</h1><p>Your account</p>"))

    // After the password, a puzzle with no field to name: a picture to turn.
    if (url.pathname === "/picture-session") return (response.writeHead(303, { location: "/picture" }), response.end())

    if (url.pathname === "/picture")
      return html(page('<h1>One more step</h1><p>Turn the picture to match the arrow.</p><div style="width:300px;height:300px;background:#ccc">picture</div><form method="post" action="/picture-done"></form>'))

    // Signed in, on a page that speaks of failures; the way out stands in a closed menu.
    if (url.pathname === "/news-session") return (response.writeHead(303, { location: "/news" }), response.end())

    if (url.pathname === "/news") return html(page('<h1>Anna</h1><p>Your last sign-in failed on Tuesday. 3 builds failed.</p><div style="display:none"><a href="/session/logout">Leave</a></div>'))

    // Refused without a word: back on the page every visitor sees.
    if (url.pathname === "/out-session") return (response.writeHead(303, { location: "/front" }), response.end())

    if (url.pathname === "/front") return html(page('<h1>Welcome to the shop</h1><a href="/login">Sign in</a>'))

    if (url.pathname === "/click-session") return (response.writeHead(303, { location: "/clicked" }), response.end())

    if (url.pathname === "/clicked") return html(page('<h1>Welcome</h1><p>Your account</p><button id="banner">Accept cookies</button>'))
    html(PAGES.get(url.pathname) ?? page("<h1>Home</h1>"))
  })
})

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

async function until<T>(read: () => T | undefined | false | Promise<T | undefined | false>, ms = 15_000) {
  for (const end = Date.now() + ms; Date.now() < end; await wait(100)) {
    const value = await read()

    if (value) return value
  }

  return undefined
}

void electron.app.whenReady().then(async () => {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
  const address = server.address()
  const port = address instanceof Object ? address.port : 0
  const origin = `http://localhost:${port}`
  // oxlint-disable-next-line anti-slop/no-unsafe-dictionary-type -- the report this fixture prints as JSON
  const result: Record<string, unknown> = {}
  const partition = "passwords-test"
  const win = new electron.BrowserWindow({ show: false, width: 900, height: 800 })
  const { store } = createTestPasswords()
  await store.save({ site: origin, path: "/login", username: "anna", password: PASSWORDS.get("anna") ?? "" })

  const tab = async (start: string, reached = false) => {
    const view = new electron.WebContentsView({ webPreferences: { sandbox: true, contextIsolation: true, partition } })
    win.contentView.addChildView(view)
    view.setBounds({ x: 0, y: 0, width: 900, height: 800 })
    const contents = view.webContents
    const cdp = createCdp(contents)
    const asks: { ask: PasswordAsk; reply: (choice?: PasswordChoice) => void }[] = []
    const state = { reached, forgotten: 0 }

    const passwords = createTabPasswords({
      cdp,
      store,
      ask: (ask) => {
        const answer = Promise.withResolvers<PasswordChoice | undefined>()
        asks.push({ ask, reply: answer.resolve })

        return { answer: answer.promise, close: () => answer.resolve(undefined) }
      },
      reachable: () => state.reached,
      mark: () => undefined,
      forget: () => void state.forgotten++,
      failed: (cause) => void (result.failed = String(cause)),
    })

    const ready = Promise.all([cdp.send("Runtime.enable"), cdp.send("Page.enable"), passwords.attach()])
    await contents.loadURL(start)
    await ready
    const run = (code: string): Promise<string | boolean | undefined | readonly string[]> => contents.executeJavaScript(code)

    return {
      asks,
      state,
      passwords,
      run,
      fields: () => run(`[...document.querySelectorAll("input:not([type=hidden])")].map((field) => field.value)`),
      // As a person does: into the focused field, then the button.
      type: async (field: string, text: string, send = false) => {
        await run(`document.querySelector(${JSON.stringify(field)}).focus()`)
        await cdp.send("Input.insertText", { text })

        if (!send) return
        // A window nobody sees takes no mouse; the submit this makes is the browser's own all the same.
        await run(`document.querySelector("button").click()`)
      },
    }
  }

  try {
    result.host = `localhost:${port}`
    const first = await tab(`${origin}/login`)
    const fill = await until(() => first.asks[0])
    result.offer = fill?.ask
    result.before = await first.fields()
    fill?.reply({ choice: "yes", account: 0 })
    await until(async () => JSON.stringify(await first.fields()).includes("anna"))
    result.filled = await first.fields()
    result.globals = await first.run(`Object.getOwnPropertyNames(globalThis).filter((name) => /openrho|^_[0-9a-f]{32}$/i.test(name))`)
    first.state.reached = true
    await first.passwords.withdraw()
    result.withdrawn = await first.fields()
    result.forgotten = first.state.forgotten

    const agent = await tab(`${origin}/login`, true)
    const hidden = await tab(`${origin}/hidden`)
    const framed = await tab(`${origin}/framed`)
    const elsewhere = await tab(`http://127.0.0.1:${port}/login`)
    await wait(1_500)
    result.agentTab = { asks: agent.asks.length, fields: await agent.fields() }
    result.hidden = hidden.asks.length
    result.framed = framed.asks.length
    result.elsewhere = elsewhere.asks.length

    const ben = await tab(`${origin}/login`)
    await until(() => ben.asks[0])
    await ben.type("[name=user]", "ben")
    await ben.type("[name=pass]", PASSWORDS.get("ben") ?? "", true)
    const save = await until(() => ben.asks.find((one) => one.ask.type === "save"))
    result.save = save?.ask
    save?.reply({ choice: "yes", account: 0 })
    await until(() => store.state().items.length === 2)
    result.saved = store.state().items.map((item) => item.username)

    const wrong = await tab(`${origin}/login`)
    await until(() => wrong.asks[0])
    await wrong.type("[name=user]", "emil")
    await wrong.type("[name=pass]", "nope", true)
    await wait(5_000)
    result.refused = wrong.asks.filter((one) => one.ask.type !== "fill").length

    const steps = await tab(`${origin}/step1`)
    await steps.type("[name=user]", "cleo", true)
    await until(() => steps.run(`!!document.querySelector("[type=password]")`))
    await steps.type("[type=password]", PASSWORDS.get("cleo") ?? "", true)
    result.steps = (await until(() => steps.asks.find((one) => one.ask.type === "save")))?.ask

    // The next sign-in there sends a password alone: it is not that name's, and must not take the place of its password.
    steps.asks.find((one) => one.ask.type === "save")?.reply({ choice: "yes", account: 0 })
    await until(() => store.state().items.length === 3)
    const alone = await tab(`${origin}/pass-only`)
    await alone.type("[type=password]", "Another-9!", true)
    result.alone = (await until(() => alone.asks.find((one) => one.ask.type !== "fill")))?.ask
    await steps.run(`void (location.href = "/pass-only")`)
    await until(() => steps.run(`location.pathname === "/pass-only" && !!document.querySelector("[type=password]")`))
    await steps.type("[type=password]", "Another-9!", true)
    result.sameTab = (await until(() => steps.asks.filter((one) => one.ask.type !== "fill")[1]))?.ask

    // The site refused the sign-in with no form: the password it refused is not offered to replace the saved one.
    const locked = await tab(`${origin}/locked-login`)
    const lockedFill = await until(() => locked.asks[0])
    lockedFill?.reply({ choice: "yes", account: 0 })
    await until(async () => JSON.stringify(await locked.fields()).includes(PASSWORDS.get("anna") ?? ""))
    await locked.run(`document.querySelector("[name=pass]").value = ""`)
    await locked.type("[name=pass]", "Wrong-9!", true)
    // The person says yes to whatever it offers: a refused password must never be offered, or it replaces the good one.
    const lockedSave = await until(() => locked.asks.find((one) => one.ask.type !== "fill"), 6_000)
    lockedSave?.reply({ choice: "yes", account: 0 })
    await wait(1_500)
    result.lockedAsks = locked.asks.filter((one) => one.ask.type !== "fill").length
    const anna = store.on(origin).find((item) => item.username === "anna")?.id ?? ""
    result.lockedKept = (await store.open(anna))?.password

    // Refused without a word, on the page every visitor sees: that is no open account either.
    const front = await tab(`${origin}/out-login`)
    const frontFill = await until(() => front.asks[0])
    frontFill?.reply({ choice: "yes", account: 0 })
    await until(async () => JSON.stringify(await front.fields()).includes(PASSWORDS.get("anna") ?? ""))
    await front.run(`document.querySelector("[name=pass]").value = ""`)
    await front.type("[name=pass]", "Wrong-8!", true)
    await until(() => front.asks.find((one) => one.ask.type !== "fill"), 5_000)
    result.frontAsks = front.asks.filter((one) => one.ask.type !== "fill").length

    // What a page's own script sends is no sign-in of the person's.
    const poison = await tab(`${origin}/poison`)
    await until(() => poison.run(`location.pathname === "/home"`))
    await wait(2_000)
    result.poison = { text: store.used.text("the document"), asks: poison.asks.filter((one) => one.ask.type !== "fill").length }

    const sign = (path: string, username: string, signal = new AbortController().signal) =>
      openSignIn({ parent: win, partition, downloads: new Map(), title: "OpenRho", entry: { site: origin, address: origin + path, username, password: PASSWORDS.get(username) ?? "" }, passkeys: false, focus: false, signal })

    const cookies = electron.session.fromPartition(partition).cookies
    const cookie = async (name: string) => (await cookies.get({ name }))[0]?.value
    await cookies.remove(origin, "who")
    result.window = await Promise.race([sign("/login", "anna"), wait(20_000)])
    result.cookie = await cookie("who")
    result.windowsLeft = electron.BrowserWindow.getAllWindows().length

    const coded = sign("/code-login", "anna")
    const second = await until(() => electron.BrowserWindow.getAllWindows().find((one) => one !== win && one.webContents.getURL().endsWith("/code-session")))
    result.codeWaits = (await Promise.race([coded, wait(4_000).then(() => "waits")])) === "waits"
    await second?.webContents.executeJavaScript(`document.querySelector("form").requestSubmit()`)
    result.codeEnd = await Promise.race([coded, wait(20_000)])

    // A name alone, then a code the person finishes: the account is open, so the window ends "done", though the window
    // itself never sent a password.
    const named = sign("/named-login", "anna")
    const namedCode = await until(() => electron.BrowserWindow.getAllWindows().find((one) => one !== win && one.webContents.getURL().endsWith("/named-code")))
    await namedCode?.webContents.executeJavaScript(`document.querySelector("[name=otp]").value = "123456"; document.querySelector("form").requestSubmit()`)
    result.namedCode = await Promise.race([named, wait(20_000).then(() => "waits")])

    // A puzzle after the password is the person's, with a field or without one.
    const step = async (path: string, end: string) => {
      const said = sign(path, "anna")
      const one = await until(() => electron.BrowserWindow.getAllWindows().find((other) => other !== win && other.webContents.getURL().endsWith(end)))
      one?.webContents.sendInputEvent({ type: "keyDown", keyCode: "Tab" })
      const first = await Promise.race([said, wait(5_000).then(() => "waits")])
      await one?.webContents.executeJavaScript(`document.querySelector("form").requestSubmit()`).catch(() => undefined)

      return [first, await Promise.race([said, wait(20_000)])]
    }

    result.puzzle = await step("/puzzle-login", "/puzzle-session")
    result.odd = await step("/odd-login", "/odd-session")

    // In doubt, side by side as each takes its half minute: signed in already, so there is no form; a form that comes
    // late; and an account page whose address could be a step.
    const doubt = (path: string) => Promise.race([sign(path, "anna"), wait(50_000)])
    const [already, late, security] = await Promise.all([doubt("/"), doubt("/late-login"), doubt("/security-login")])
    Object.assign(result, { already, late, security })

    // Stopped before it began: no window, and the site hears nothing.
    const before = sends.all
    const stopped = sign("/login", "anna", AbortSignal.abort())
    result.stoppedWindows = electron.BrowserWindow.getAllWindows().length
    result.stoppedSign = [await stopped, sends.all - before]

    const stop = new AbortController()
    const failing = sign("/login", "dora", stop.signal)
    await wait(6_000)
    result.wrongSends = sends.dora
    stop.abort()
    result.wrongEnd = await failing

    // The person closes the window: while the site still thinks, and once its page is there.
    const person = async (path: string, end = "") => {
      const said = sign(path, "anna").catch((cause) => String(cause))
      const one = await until(() => electron.BrowserWindow.getAllWindows().find((other) => other !== win && other.webContents.getURL().endsWith(end)))
      await wait(1_500)
      one?.close()

      return Promise.race([said, wait(10_000)])
    }

    result.closedEarly = await person("/slow")
    result.closedLate = await person("/code-login")
    result.closedSure = await person("/sure-login", "/sure-session")

    // A refusal with no form is never a sign-in; a signed-in page with a form of its own is no further step; one click
    // on it is no work at a step; and a page whose address speaks of a step still ends.
    const finish = async (path: string, ms: number) => {
      const controller = new AbortController()
      const said = sign(path, "anna", controller.signal)
      const outcome = await Promise.race([said, wait(ms).then(() => "waits" as const)])

      if (outcome === "waits") {
        controller.abort()
        await said.catch(() => undefined)
      }

      return outcome
    }

    result.lockedWindow = await finish("/locked-login", 8_000)
    result.pictureWindow = await finish("/picture-login", 8_000)
    result.outWindow = await finish("/out-login", 8_000)
    result.continueWindow = await finish("/continue-login", 20_000)
    result.newsWindow = await finish("/news-login", 20_000)

    // Their addresses speak of a step, and one page of a letter to open: the window waits its half minute, not for ever.
    const [verify, challenge] = await Promise.all(["/verify-login", "/challenge-login"].map(async (path) => {
      const from = Date.now()
      const outcome = await finish(path, 55_000)

      return `${outcome} ${Date.now() - from > 15_000 ? "late" : "at once"}`
    }))

    Object.assign(result, { verifyWindow: verify, challengeWindow: challenge })

    const clicked = new AbortController()
    const clickSign = sign("/click-login", "anna", clicked.signal)
    const banner = await until(() => electron.BrowserWindow.getAllWindows().find((one) => one !== win && one.webContents.getURL().endsWith("/clicked")))
    banner?.webContents.sendInputEvent({ type: "mouseDown", x: 20, y: 60, button: "left", clickCount: 1 })
    banner?.webContents.sendInputEvent({ type: "mouseUp", x: 20, y: 60, button: "left", clickCount: 1 })
    const clickedWindow = await Promise.race([clickSign, wait(15_000).then(() => "waits" as const)])
    result.clickWindow = clickedWindow

    if (clickedWindow === "waits") {
      clicked.abort()
      await clickSign.catch(() => undefined)
    }

    // A saved site that does not answer is "failed", not the person's "closed".
    result.unreachable = await Promise.race([
      openSignIn({
        parent: win,
        partition,
        downloads: new Map(),
        title: "OpenRho",
        entry: { site: "http://127.0.0.1:1", address: "http://127.0.0.1:1/login", username: "anna", password: "Sommer-1!" },
        passkeys: false,
        focus: false,
        signal: new AbortController().signal,
      }),
      wait(10_000).then(() => "waits" as const),
    ])
  } catch (cause) {
    result.stopped = String(cause instanceof Error ? cause.stack : cause)
  }

  process.stdout.write(`${JSON.stringify(result)}\n`)
  server.close()
  electron.app.quit()
})
