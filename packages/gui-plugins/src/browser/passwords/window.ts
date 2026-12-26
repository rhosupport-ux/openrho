// Signs in for the agent, where the agent cannot look: a small window of the app's own, on the saved address, that no
// browser command can name, read or photograph. The person sees it work, and finishes it where the site wants more: a
// code, a passkey, a puzzle. The sign-in it leaves is the browser's, so the agent's tab has it after a reload.
import electron, { type BrowserWindow } from "electron"
import { createCdp } from "../cdp"
import { displayHost } from "../host-display"
import { STEADY_CLOCK } from "../outside"
import { linkPasswords, type PasswordDocument } from "./link"
import { passwordSite } from "./store"

/** A second step a site shows without a field we know: it is the person's, so the window stays. */
const STEP = /two.?factor|2fa|mfa|otp|totp|captcha|passkey|webauthn/i

/** May be such a step ("approve this device") or a page of the signed-in account ("security"): the window waits longer. */
const MAYBE = /approve|confirm|device|security|consent|verif|challenge|checkpoint/i

/** How long the page must look signed in before the window goes. */
const CALM = 3

/**
 * The same where that is in doubt, about half a minute: a page that shows no sign-in at all is signed in already or
 * brings its form late, and an address may speak of a step the person does on their phone.
 */
const DOUBT = 43

/** How long one click or key in the page keeps the window for the person's work at a step. */
const TOUCH = 8_000

export type SignInOutcome = "done" | "closed" | "failed"

/** Where the window is with the sign-in. */
interface WindowState {
  named: boolean
  /** The password is being filled, or was: it is never filled a second time. */
  trying: boolean
  /** The form drawn while the first was being filled. */
  next?: PasswordDocument
  sent: boolean
  open: boolean
  calm: number
  touched: number
}

export async function openSignIn(input: {
  readonly parent: BrowserWindow
  readonly partition: string
  /** Each page's download handler by its web contents ID; this window's takes none. */
  readonly downloads: Map<number, (item: Electron.DownloadItem) => void>
  readonly title: string
  readonly entry: {
    readonly site: string
    readonly address: string
    readonly username: string
    readonly password: string
  }
  /** The system shows its own window for passkeys, and the person allows them. */
  readonly passkeys: boolean
  /** The person just answered, so the window may take the keyboard. */
  readonly focus: boolean
  readonly signal: AbortSignal
}): Promise<SignInOutcome> {
  const { entry } = input

  // Stopped before it began: no window, and nothing is sent.
  if (input.signal.aborted) return "closed"
  const outer = input.parent.getBounds()
  const width = Math.min(520, outer.width)
  const height = Math.min(700, outer.height)

  const win = new electron.BrowserWindow({
    parent: input.parent,
    x: Math.round(outer.x + (outer.width - width) / 2),
    y: Math.round(outer.y + (outer.height - height) / 2),
    width,
    height,
    show: false,
    title: input.title,
    autoHideMenuBar: true,
    minimizable: false,
    fullscreenable: false,
    webPreferences: {
      additionalArguments: STEADY_CLOCK(),
      partition: input.partition,
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
      webviewTag: false,
      devTools: false,
    },
  })

  const contents = win.webContents
  const ended = Promise.withResolvers<SignInOutcome>()
  const state: WindowState = { named: false, trying: false, sent: false, open: false, calm: 0, touched: 0 }
  // A main frame that never arrived is a failure of the site's, not a page the person can use.
  let failed = false

  // The step the person worked at is behind them; before the password was sent, a click still means they sign in.
  const moved = () => {
    if (state.sent) state.touched = 0
  }

  // One click or key means the person works at a step: the window is theirs for a while, also before the password was
  // sent, and then it goes on by itself.
  const touched = () => state.touched > 0 && Date.now() - state.touched < TOUCH

  // The title is ours: a page cannot name the window after another site.
  win.on("page-title-updated", (event) => event.preventDefault())
  win.on("closed", () => ended.resolve("closed"))
  // A page that asks "are you sure?" has no say here: closing the window is the person's way out.
  contents.on("will-prevent-unload", (event) => event.preventDefault())
  contents.on("did-navigate", (_event, url) => {
    failed = false
    const host = passwordSite(url) ? displayHost(url) : ""
    win.setTitle(host ? `${input.title} · ${host}` : input.title)

    moved()
  })
  // A page that never came is no page to wait on: the site's address is what failed, not one it sent the window to.
  contents.on("did-fail-load", (_event, code, _description, _url, main) => {
    if (main && code !== -3) failed = true
  })
  contents.on("did-navigate-in-page", (_event, _url, main) => {
    if (main) moved()
  })

  // Web pages only, as in a tab.
  const web = (event: Electron.Event<{ url: string }>) => {
    if (!/^https?:|^about:blank$/i.test(event.url)) event.preventDefault()
  }

  contents.on("will-navigate", web)
  contents.on("will-redirect", web)
  // One window, one site: nothing opens beside it, and nothing is saved from it.
  contents.setWindowOpenHandler(() => ({ action: "deny" }))
  // The person works in it, as to open a sign-in the page hides behind a button, or at a puzzle after the password:
  // from then on they end it, or the page does by going on.
  contents.on("before-mouse-event", (_event, mouse) => {
    if (mouse.type === "mouseDown") state.touched = Date.now()
  })
  contents.on("before-input-event", (_event, key) => {
    if (key.type === "keyDown") state.touched = Date.now()
  })
  const id = contents.id
  input.downloads.set(id, (item) => item.cancel())
  const stop = () => ended.resolve("closed")
  input.signal.addEventListener("abort", stop, { once: true })

  const submitted = () => {
    state.sent = true
    state.touched = 0
  }

  const cdp = createCdp(contents)

  // Once. A form that comes back was refused, and a page that draws its form anew while we fill it asks a second time:
  // a password sent twice can lock the account, so what follows is the person's, whatever the send answered.
  const sign = async (from: PasswordDocument) => {
    if (state.trying) return void (state.next = from)
    state.trying = true
    const filled = await from.fill(entry.username, entry.password)

    // Stopped while the fields were filled.
    if (input.signal.aborted) return

    if (filled?.password) {
      if (await from.send()) submitted()

      return
    }

    // The form was gone before the fill: nothing was sent, and it is no sign-in. The one drawn since gets its turn.
    const next = state.next
    state.trying = false
    state.next = undefined

    if (next) await sign(next)
  }

  const link = linkPasswords(cdp, (report, from) => {
    if (report.type === "sent" && from.origin === entry.site) submitted()

    if (report.type !== "fields" || from.origin !== entry.site || state.sent || input.signal.aborted) return

    if (report.password) return void sign(from)

    void (async () => {
      if (!report.username || state.named) return
      state.named = true
      const filled = await from.fill(entry.username, "")

      // The step was gone before the fill: the page is not waiting for the person. A name that stands there without a
      // button we know is theirs to send.
      if (!filled?.username) return void (state.named = false)

      if (!input.signal.aborted) await from.send()
    })()
  })

  // The window signs in from what the site sends now, not from what a page of the agent's may have left in the site's
  // stored scripts: no service worker and no cache answers here.
  const prepared = Promise.all([
    cdp.send("Page.enable"),
    cdp.send("Runtime.enable"),
    cdp.send("Network.enable"),
    cdp.send("Network.setBypassServiceWorker", { bypass: true }),
    cdp.send("Network.setCacheDisabled", { cacheDisabled: true }),
    ...(input.passkeys ? [] : [cdp.send("WebAuthn.enable", { enableUI: false })]),
    link.attach(),
  ])

  // Awaited below; a window that closes at once must not leave this unheard.
  prepared.catch(() => undefined)

  // Signed in is what we can see of it: the password was sent or a way out of the account is there for the person to
  // see, the page shows no step still to come, nobody works at a step in it, it is still, and its address speaks of no
  // further step.
  const watch = setInterval(() => {
    if (contents.isDestroyed() || contents.isLoadingMainFrame()) return void (state.calm = 0)

    void Promise.all(link.documents().map((document) => document.look())).then((looks) => {
      if (!looks.length || contents.isDestroyed()) return

      // The site says the sign-in did not work: the person reads it and closes the window. It is never a sign-in.
      if (looks.some((look) => look?.refused)) return void (state.calm = 0)

      // The page's words alone are a guess: a sign-in page may greet a visitor before its form is drawn. The account is
      // open when the password was sent, or when a way out of it is there for the person to see.
      const words = looks.some((look) => look?.signed) && !looks.some((look) => look?.pending)
      const signed = words && (state.sent || looks.some((look) => look?.left))

      // The account is open: the step before it is done, and a field or an address of the account's own is no step after
      // it. What the person worked at before is no longer theirs to finish.
      if (signed) {
        state.named = false
        state.touched = 0
      }

      // The person works at a step, or has not sent the name yet: the page is theirs, and what it shows is not read.
      if (!state.sent && !signed && (state.named || touched())) return void (state.calm = 0)

      // The account's own page: a name field alone, an ordinary form with "Continue", and a click there are no sign-in
      // steps. Before the password was sent, every field is the sign-in's; after it, only a password, a code or a puzzle.
      // A code page often has "Sign out" on it too, so a code or a puzzle holds the window even then. A password field
      // does not once the password was sent and the account shows: it is the account's own, to change the password.
      const account = signed && state.sent

      const open = looks.some(
        (look) =>
          (look?.password && !account) ||
          look?.code ||
          look?.puzzle ||
          (!state.sent && !signed && (look?.username || look?.more)),
      )

      const url = URL.parse(contents.getURL())
      const step = !signed && (!url || url.protocol === "about:" || STEP.test(url.pathname))

      // What the person worked at is gone without a new page.
      if (state.sent && state.open && !open) state.touched = 0
      state.open = open
      state.calm = open || step || (state.sent && touched()) ? 0 : state.calm + 1

      // A page that shows the account is signed in at once; one that does not may be a step we cannot name.
      if (state.calm >= (signed && !MAYBE.test(url?.pathname ?? "") ? CALM : DOUBT))
        ended.resolve(signed || state.sent ? "done" : "closed")
    })
  }, 700)

  try {
    // A renderer answers once it has a document: a blank one, so ours is in place before the site's first.
    await contents.loadURL("about:blank")
    await prepared

    if (input.signal.aborted) return "closed"

    if (input.focus) win.show()
    else win.showInactive()

    // A page that stops early, or is slow, still shows: the person decides. A load that failed is no such page.
    const shown = contents.loadURL(entry.address).then(
      () => true,
      () => !contents.isDestroyed() && !failed && !!passwordSite(contents.getURL()),
    )

    // Closed while the site was still answering: that is the person's word, not a failure.
    const first = await Promise.race([ended.promise, shown])

    if (first === false) return contents.isDestroyed() ? "closed" : "failed"

    return await ended.promise
  } catch (cause) {
    if (contents.isDestroyed()) return "closed"
    throw cause
  } finally {
    clearInterval(watch)
    input.signal.removeEventListener("abort", stop)
    input.downloads.delete(id)
    link.dispose()

    // A page that is gone took its debugger along; asking for it throws.
    if (!contents.isDestroyed()) cdp.dispose()

    if (!win.isDestroyed()) win.destroy()
    await electron.session
      .fromPartition(input.partition)
      .cookies.flushStore()
      .catch(() => undefined)
  }
}
