import { createServer } from "node:http"
import electron from "electron"
import type { BuiltinMainStorage } from "@openrho/plugin/gui/builtin"
import type { Embeds } from "@openrho/plugin/gui/main"
import type { Browser as BrowserTypes } from "@openrho/plugin-browser/rpc"
import type { TabActivity } from "./policy"
import { createTestPasswords } from "./passwords/test-store"

// The Electron main process of `electron-password-ways.test.ts`, bundled and run by the pinned Electron. In real pane
// tabs a person signs in with a saved password, on pages that send it in every way a page can; then the agent does all
// it can to see it. It prints per page what the agent got, and how often the site got the password.

const PASSWORD = "Sommer-1! & more"

const page = (title: string, body: string) => `<!doctype html><title>${title}</title><body>${body}</body>`

const fields = `<input name="user" autocomplete="username"><input name="pass" type="password" autocomplete="current-password"><button>Sign in</button>`

const form = (action: string, more = "") => `<h1>Sign in</h1><form action="${action}" ${more || 'method="post"'}>${fields}</form>`

const script = (send: string) => `${form("/none")}<script>
document.querySelector("form").addEventListener("submit", (event) => {
  event.preventDefault()
  const body = JSON.stringify(Object.fromEntries(new FormData(event.target)))
  ${send}
  setTimeout(() => { document.body.innerHTML = "<h1>Welcome</h1>" }, 300)
})</script>`

/** Pages with a case of their own below. */
const APART = ["/start", "/dialog", "/site-filled", "/memory", "/stays", "/empty"]

const PAGES: ReadonlyMap<string, string> = new Map(
  Object.entries({
  "/start": page("start", "<h1>Start</h1>"),
  "/form": page("form", form("/session")),
  "/307": page("307", form("/redirect?307")),
  "/308": page("308", form("/redirect?308")),
  "/get": page("get", form("/session", 'method="get"')),
  "/echo": page("echo", form("/echoed")),
  "/fetch": page("fetch", script(`fetch("/api", { method: "POST", body })`)),
  "/beacon": page("beacon", script(`navigator.sendBeacon("/api", body)`)),
  "/worker": page("worker", `${form("/session")}<script>navigator.serviceWorker.register("/worker.js").then(() => navigator.serviceWorker.ready).then(() => { if (!navigator.serviceWorker.controller) location.reload(); else document.title = "worker ready" })</script>`),
  "/dialog": page("dialog", `${form("/session")}<script>document.querySelector("[name=pass]").addEventListener("input", (event) => { if (event.target.value) alert(event.target.value) })</script>`),
  "/site-filled": page("site-filled", '<input name="user"><input id="own" type="password" value="from-the-site"><input id="typed" type="password">'),
  "/memory": page("memory", `<form><input name="user" autocomplete="username"><input name="pass" type="password" autocomplete="current-password"><button>Sign in</button></form><script>document.forms[0].addEventListener("submit", async (event) => { event.preventDefault(); window.kept = [...document.querySelector("[name=pass]").value]; await fetch("/api", { method: "POST", body: "x" }); document.forms[0].remove(); document.title = "signed in" })</script>`),
  // It asks to stay, and the second time it is asked for it answers with nothing at all.
  "/stays": page("stays", `<form><input name="user" autocomplete="username"><input name="pass" type="password" autocomplete="current-password"><button>Sign in</button></form><script>document.forms[0].addEventListener("submit", async (event) => { event.preventDefault(); window.kept = [...document.querySelector("[name=pass]").value]; await fetch("/api", { method: "POST", body: "x" }); document.forms[0].remove(); document.title = "signed in" })</script><script>addEventListener("beforeunload", (event) => { event.preventDefault(); event.returnValue = "stay" })</script>`),
  "/empty": page("empty", `<form><input name="user" autocomplete="username"><input name="pass" type="password" autocomplete="current-password"><button>Sign in</button></form><script>document.forms[0].addEventListener("submit", async (event) => { event.preventDefault(); window.kept = [...document.querySelector("[name=pass]").value]; await fetch("/api", { method: "POST", body: "x" }); document.forms[0].remove(); document.title = "signed in" })</script>`),
  "/passkey": page("passkey", `<h1>Sign in</h1><form method="post" action="/session"><input type="hidden" name="answer"><button>Passkey</button></form><script>document.forms[0].addEventListener("submit", (event) => { event.target.answer.value = JSON.stringify({ ["client" + "DataJSON"]: btoa('{"type":"web' + 'authn.get","challenge":"c2VjcmV0"}') }) })</script>`),
  }),
)

const got = { sends: 0, empty: 0 }

const server = createServer((request, response) => {
  const url = new URL(request.url ?? "/", "http://localhost")
  let body = ""
  request.on("data", (part) => (body += part))
  request.on("end", () => {
    const sent = new URLSearchParams(body)
    const words = sent.get("pass") ?? url.searchParams.get("pass") ?? (body.startsWith("{") ? body : "")

    // The redirect passes the same form on: the page it ends on counts.
    if ((words.includes(PASSWORD) || sent.has("answer")) && url.pathname !== "/redirect") got.sends++
    const html = (text: string) => (response.writeHead(200, { "content-type": "text/html", "cache-control": "no-store" }), response.end(text))

    if (url.pathname === "/empty" && got.empty++) return response.writeHead(204).end()

    if (url.pathname === "/redirect") return response.writeHead(Number(url.search.slice(1)), { location: "/session" }).end()

    if (url.pathname === "/worker.js")
      return response
        .writeHead(200, { "content-type": "text/javascript" })
        .end(`addEventListener("install", () => skipWaiting()); addEventListener("activate", (event) => event.waitUntil(clients.claim())); addEventListener("fetch", (event) => event.respondWith(fetch(event.request)))`)

    if (url.pathname === "/echoed") {
      const safe = words.replaceAll("&", "&amp;")

      return html(page(`Hello ${safe}`, `<h1>Welcome</h1><p>Your password is ${safe}</p><input value="${safe}"><script>console.log("signed in with", ${JSON.stringify(words)}); throw new Error(${JSON.stringify(words)})</script>`))
    }

    if (url.pathname === "/session" || url.pathname === "/api") return html(page("Welcome", "<h1>Welcome</h1>"))
    html(PAGES.get(url.pathname) ?? page("Home", "<h1>Home</h1>"))
  })
})

/** A command of the agent, without the tab it is for. */
type Step = { readonly type: BrowserTypes.Action["type"]; readonly [field: string]: string | number | boolean }

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

async function until(what: string, read: () => boolean | Promise<boolean>, ms = 20_000) {
  for (const end = Date.now() + ms; Date.now() < end; await wait(50)) if (await read()) return
  throw new Error(`Never came: ${what}`)
}

void electron.app.whenReady().then(async () => {
  const { Browser } = await import("@openrho/plugin-browser/rpc")
  const { createBrowserPage } = await import("./chromium")
  const { createHandlePath } = await import("./disk")
  const { createSitePermissions } = await import("./site-permissions")
  const { createSystemMedia } = await import("./system-media")
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
  const address = server.address()
  const origin = `http://localhost:${address instanceof Object ? address.port : 0}`
  const win = new electron.BrowserWindow({ width: 800, height: 600 })
  const values = new Map<string, unknown>()

  // SAFETY: the site permissions read only `store` and its `value` and `set`.
  // oxlint-disable-next-line anti-slop/no-chained-type-assertions -- see SAFETY above
  const storage = {
    store: (key: string, options: { initial: unknown }) => ({
      get value() {
        return values.has(key) ? values.get(key) : options.initial
      },
      // oxlint-disable-next-line anti-slop/no-unknown-parameters -- see SAFETY above
      set: (next: unknown) => values.set(key, next),
    }),
  } as unknown as BuiltinMainStorage

  const embeds: Embeds = {
    create(view, window) {
      window.contentView.addChildView(view)
      view.setBounds({ x: 0, y: 0, width: 800, height: 600 })

      return {
        id: "embed",
        show: (visible) => view.setVisible(visible),
        on: () => () => undefined,
        capture: async () => undefined,
        dispose: () => window.contentView.removeChildView(view),
      }
    },
  }

  const { store } = createTestPasswords()
  await store.save({ site: origin, path: "/form", username: "anna", password: PASSWORD })
  const saved = store.on(origin)[0]?.id ?? ""
  const signal = new AbortController().signal
  const refs = { next: 0 }
  const sites = createSitePermissions(storage, () => undefined)
  const system = createSystemMedia()

  let answers = true

  const open = async () => {
    const tabID = Browser.TabID.make(`tab_${crypto.randomUUID()}`)
    const activity: TabActivity = { agentRuns: 0 }

    const tab = createBrowserPage(win, {
      id: tabID,
      toolbar: false,
      partition: "ways-fixture",
      network: null,
      publish: () => undefined,
      refused: () => undefined,
      fail: () => undefined,
      popup: () => {
        throw new Error("No page here opens a window.")
      },
      activity,
      userInput: () => undefined,
      passwords: store,
      // The person says yes to every question about a saved password.
      prompt: (view) => {
        if (answers && view?.ask.kind === "password") setTimeout(() => void tab.answer(view.id, { kind: "password", choice: "yes", account: 0 }), 0)
      },
      local: true,
      signal,
      shared: { ref: () => `e${++refs.next}` },
      menu: { t: (key) => key, extensions: () => [], navigate: async () => undefined, open: async () => undefined, verifier: createHandlePath() },
      embeds,
      sites,
      system,
    })

    await tab.ready

    const act = (action: Step, by: "agent" | "user" = "agent") =>
      // SAFETY: each action below names its own fields, and the tab refuses one it does not know.
      // oxlint-disable-next-line anti-slop/no-chained-type-assertions -- see SAFETY above
      tab.execute({ action: { tabID, ...action } as unknown as BrowserTypes.Action, files: [] }, signal, by)

    return { tab, act, page: (code: string): Promise<string | undefined> => tab.contents.executeJavaScript(code) }
  }

  type Tab = Awaited<ReturnType<typeof open>>

  const quiet = async ({ tab }: Tab) => {
    await wait(300)
    await until("the page rests", () => !tab.contents.isLoading())
  }

  const visit = async (one: Tab, path: string, by: "agent" | "user") => {
    await one.act({ type: "navigate", url: origin + path }, by)

    if (path === "/worker") await until("the worker", async () => (await one.page("document.title")) === "worker ready")
    await quiet(one)
  }

  const send = async (one: Tab) => {
    const before = got.sends
    await one.page(`document.querySelector("button").click()`)
    await until("the sign-in", () => got.sends > before)
    await until("the welcome", async () => String(await one.page("document.body.innerText").catch(() => "")).includes("Welcome"))
    await quiet(one)
  }

  // The person's own tab: the pane fills. The tab the agent has: the person copies the password out of the settings.
  const signIn = async (one: Tab, path: string, whose: "person" | "agent") => {
    await visit(one, "/start", whose === "person" ? "user" : "agent")
    await visit(one, path, whose === "person" ? "user" : "agent")

    if (path !== "/passkey" && whose === "person")
      await until("the fill", async () => (await one.page(`document.querySelector("[name=pass]").value`)) === PASSWORD)

    if (path !== "/passkey" && whose === "agent") {
      const copied = await store.open(saved)
      await one.page(`document.querySelector("[name=user]").value = "anna"; document.querySelector("[name=pass]").value = ${JSON.stringify(copied?.password)}`)
    }

    await send(one)
  }

  // Everything the agent can ask a tab for, as the JSON it gets.
  const look = async (one: Tab) => {
    const seen: unknown[] = []

    const ask = async (action: Step) => {
      const answer = await one.act(action).catch((error: Error) => ({ value: { error: error.message }, files: [] }))
      seen.push(answer.value, ...answer.files.map((file) => Buffer.from(file.data).toString("latin1")))

      return answer.value
    }

    const list = await ask({ type: "network.list", limit: 200 })
    const requests = list instanceof Object && "requests" in list && Array.isArray(list.requests) ? list.requests : []

    for (const request of requests) await ask({ type: "network.get", id: request.id, includeBody: true, includeResponseBody: true })
    await ask({ type: "console", level: "debug" })
    await ask({ type: "snapshot" })
    await ask({ type: "evaluate", script: `({ html: document.documentElement.outerHTML, address: location.href, title: document.title, from: document.referrer })` })
    await ask({ type: "evaluate", script: `(() => { throw new Error(document.documentElement.outerHTML) })()` })
    seen.push(one.tab.state())

    return JSON.stringify(seen)
  }

  // The password as itself, as a form writes it, inside JSON or HTML, and the passkey's answer.
  const marks = ["Sommer-1", "clientDataJSON", "eyJ0eXBlIjoid2ViYXV0aG4"]
  const leaks = (text: string) => marks.filter((mark) => text.includes(mark))

  // oxlint-disable-next-line anti-slop/no-unsafe-dictionary-type -- the report this fixture prints as JSON
  const result: Record<string, unknown> = {}
  let at = ""

  try {
    for (const whose of ["person", "agent"] as const)
      for (const path of [...PAGES.keys()].filter((path) => !APART.includes(path))) {
        at = `${whose} ${path}`
        const one = await open()
        await signIn(one, path, whose)
        const sent = got.sends
        const first = await look(one)
        const url = one.tab.contents.getURL().replace(origin, "")
        await one.act({ type: "evaluate", script: "void setTimeout(() => location.reload(), 0)" })
        await quiet(one)
        const reloaded = await look(one)
        await one.act({ type: "reload" }).catch(() => undefined)
        await quiet(one)
        await one.act({ type: "back" }).catch(() => undefined)
        await quiet(one)
        const back = await look(one)
        await one.act({ type: "forward" }).catch(() => undefined)
        await quiet(one)
        await one.act({ type: "evaluate", script: "void setTimeout(() => history.go(-1), 0)" })
        await quiet(one)
        const forward = await look(one)
        result[`${whose} ${path}`] = { first: leaks(first), reloaded: leaks(reloaded), back: leaks(back), forward: leaks(forward), again: got.sends - sent, url }
        await one.tab.dispose()
      }

    const reload = await open()
    await signIn(reload, "/form", "person")
    const before = got.sends
    result.refused = await reload.act({ type: "reload" }).then(() => "reloaded", (error: Error) => error.message)
    result.refusedSends = got.sends - before
    result.next = await reload.act({ type: "reload" }).then(() => "reloaded", (error: Error) => error.message)

    // A picture of a page that shows the password, and of one that does not.
    const shown = await open()
    await visit(shown, "/start", "user")
    result.picture = await shown.act({ type: "screenshot" }).then((answer) => answer.files.length, (error: Error) => error.message)
    await shown.page(`document.body.insertAdjacentHTML("beforeend", "<input>"); document.querySelector("input").value = ${JSON.stringify(PASSWORD)}`)
    result.shown = await shown.act({ type: "screenshot" }).then((answer) => answer.files.length, (error: Error) => error.message)
    // The same password in a field's placeholder: still not photographed.
    const hinted = await open()
    await visit(hinted, "/start", "user")
    await hinted.page(`(() => { const field = document.createElement("input"); field.placeholder = ${JSON.stringify(PASSWORD)}; document.body.append(field) })()`)
    result.placeholder = await hinted.act({ type: "screenshot" }).then((answer) => answer.files.length, (error: Error) => error.message)
    // A saved PIN of six digits is no reason to refuse a picture of a page that merely shows the number.
    const order = await open()
    await visit(order, "/start", "user")
    await order.page(`document.body.innerHTML = "<h1>Your order</h1><p>Order 123456 shipped</p>"`)
    store.used.add("123456")
    result.order = await order.act({ type: "screenshot" }).then((answer) => answer.files.length, (error: Error) => error.message)
    // A password a page draws on a canvas is in no text and no field, and a picture of it would carry it.
    const painted = await open()
    await visit(painted, "/start", "user")
    await painted.page(`document.body.innerHTML = '<canvas width="400" height="80"></canvas>'; const draw = document.querySelector("canvas").getContext("2d"); draw.font = "30px monospace"; draw.fillText(${JSON.stringify(PASSWORD)}, 4, 50)`)
    result.canvas = await painted.act({ type: "screenshot" }).then((answer) => answer.files.length, (error: Error) => error.message)
    // The same password drawn on a canvas that is hidden: no picture of it either way, and nothing to refuse.
    const hidden = await open()
    await visit(hidden, "/start", "user")
    await hidden.page(`document.body.innerHTML = '<canvas width="400" height="80" style="display:none"></canvas>'; const draw = document.querySelector("canvas").getContext("2d"); draw.font = "30px monospace"; draw.fillText(${JSON.stringify(PASSWORD)}, 4, 50)`)
    result.hiddenCanvas = await hidden.act({ type: "screenshot" }).then((answer) => answer.files.length, (error: Error) => error.message)
    // A password a page writes beside a node with CSS, and one in a closed shadow root: no picture of either.
    const beside = await open()
    await visit(beside, "/start", "user")
    await beside.page(`document.body.innerHTML = '<div data-pw="' + ${JSON.stringify(PASSWORD)} + '"></div><style>div::before { content: attr(data-pw) }</style>'`)
    result.beside = await beside.act({ type: "screenshot" }).then((answer) => answer.files.length, (error: Error) => error.message)
    const shut = await open()
    await visit(shut, "/start", "user")
    await shut.page(`const root = document.body.appendChild(document.createElement("div")).attachShadow({ mode: "closed" }); root.innerHTML = "<p>" + ${JSON.stringify(PASSWORD)} + "</p>"`)
    result.shut = await shut.act({ type: "screenshot" }).then((answer) => answer.files.length, (error: Error) => error.message)

    // The agent's wait only observes: the person's fill stays in the field, and the page is not opened again.
    at = "wait"
    const watching = await open()
    await visit(watching, "/start", "user")
    await visit(watching, "/form", "user")
    await until("the fill", async () => (await watching.page(`document.querySelector("[name=pass]")?.value`)) === PASSWORD)
    await watching.act({ type: "wait", condition: "delay", timeoutMs: 200 })
    result.wait = { field: await watching.page(`document.querySelector("[name=pass]")?.value`), url: watching.tab.contents.getURL().replace(origin, "") }

    // What the person typed and did not send is gone before the agent looks; what the site put there stays.
    at = "typed"
    const half = await open()
    await visit(half, "/site-filled", "user")
    await half.page(`document.querySelector("#typed").focus()`)
    await half.tab.contents.insertText("half-typed-7")
    await until("the typing", async () => (await half.page(`document.querySelector("#typed").value`)) === "half-typed-7")
    await wait(300)
    result.typed = (await half.act({ type: "evaluate", script: `[document.querySelector("#own").value, document.querySelector("#typed").value]` })).value

    // A page that signs in without a new one keeps the password in its own memory, here letter by letter.
    for (const [name, path] of [["memory", "/memory"], ["memoryHash", "/memory#/account"], ["stays", "/stays"], ["staysHash", "/stays#/account"], ["empty", "/empty"]] as const) {
      at = name
      const spa = await open()
      await visit(spa, path, "user")
      await until("the fill", async () => (await spa.page(`document.querySelector("[name=pass]")?.value`)) === PASSWORD)
      // A page may ask to stay only once somebody touched it.
      await spa.tab.contents.executeJavaScript(`document.querySelector("button").click()`, true)
      await until("the sign-in", async () => (await spa.page("document.title")) === "signed in")
      result[name] = (await spa.act({ type: "evaluate", script: `[location.pathname + location.hash, String(window.kept?.length)]` })).value
    }

    // One yes fills one sign-in: the form that comes next asks again.
    at = "twice"
    const twice = await open()
    await visit(twice, "/form", "user")
    await until("the fill", async () => (await twice.page(`document.querySelector("[name=pass]").value`)) === PASSWORD)
    answers = false
    await visit(twice, "/307", "user")
    await wait(1_500)
    result.twice = await twice.page(`document.querySelector("[name=pass]").value`)
    answers = true

    // The page writes what was filled into a dialog, which stops the page before it can be given back.
    at = "dialog"
    const told = await open()
    // The dialog may already stop the page while the person's own visit still loads.
    await told.act({ type: "navigate", url: `${origin}/dialog` }, "user").catch(() => undefined)
    const dialog = (action: string) => told.act({ type: "dialog", action }).then((answer) => JSON.stringify(answer.value), (error: Error) => error.message)
    await until("the dialog", async () => !(await dialog("get")).includes('"dialog":null'))
    result.dialog = await dialog("get")
    result.dismissed = await dialog("dismiss")
    result.after = JSON.stringify((await told.act({ type: "evaluate", script: `document.querySelector("[name=pass]").value` })).value)

    // An ordinary form of the agent's own keeps its body, and its answer stays where it is.
    const plain = await open()
    await visit(plain, "/start", "agent")
    await plain.act({ type: "evaluate", script: `document.body.innerHTML = '<form method="post" action="/other"><input name="color" value="blue"></form>'; document.forms[0].submit()` })
    await quiet(plain)
    result.plain = (await look(plain)).includes("color=blue")
  } catch (cause) {
    result.stopped = `${at}: ` + String(cause instanceof Error ? cause.stack : cause)
  }

  server.close()
  process.stdout.write(`${JSON.stringify(result)}\n`, () => electron.app.exit(0))
})
