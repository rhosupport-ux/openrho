// Which pages of a tab came as the answer to a sign-in. Chromium keeps the form with such a page and sends it again on a
// reload, on back and on forward, so the agent never stands on one: it gets the same address, asked for plainly.
import type { WebContents } from "electron"
import type { Cdp } from "../cdp"
import type { UsedPasswords } from "./used"

const STAYS =
  "This page could not be left, and it may still hold a password the person used, so nothing was done in it. Open a new tab with browser.tabs.open and go on there."

/** More loads than can be under way at once. */
const REMEMBERED = 200

export function createSignInPages(input: {
  readonly cdp: Cdp
  readonly contents: WebContents
  /** A password or a passkey was used in this tab. */
  readonly withheld: () => boolean
  /** The person works in this tab, not the agent. */
  readonly persons: () => boolean
  readonly used?: Pick<UsedPasswords, "carries" | "addressed">
  /** Opens an address. The page that is there has no say in it. */
  readonly open: (url: string) => Promise<void>
}) {
  // Each load by its loader: whether the person, or a sign-in, sent it as a form.
  const sent = new Map<string, boolean>()
  const addresses = new Set<string>()
  let answered = false
  let leaving: Promise<void> | undefined
  // A page a password stood in, until it is really gone.
  let owed = false

  const offs = [
    input.cdp.on("Network.requestWillBeSent", (event, sessionID) => {
      if (sessionID || event.type !== "Document") return
      const { method, postData } = event.request
      // A redirect keeps the loader, and 303 turns the form into a plain request: the last one counts.
      sent.delete(event.loaderId)
      sent.set(
        event.loaderId,
        method !== "GET" && (input.persons() || (!!postData && input.used?.carries(postData) === true)),
      )
      const oldest = sent.keys().next().value

      if (sent.size > REMEMBERED && oldest !== undefined) sent.delete(oldest)
    }),
    input.cdp.on("Page.frameNavigated", ({ frame }, sessionID) => {
      if (sessionID || frame.parentId) return
      answered = sent.get(frame.loaderId) ?? false

      if (answered) addresses.add(frame.url)
    }),
  ]

  const addressed = (url: string) => input.used?.addressed(url) === true
  const resends = () => input.withheld() && (answered || addressed(input.contents.getURL()))

  const leave = async (stood: boolean) => {
    const { contents } = input
    owed ||= stood

    if (contents.isDestroyed()) return
    const url = contents.getURL()
    // A form sent by GET stands in the address itself.
    const plain = addressed(url) ? url.slice(0, url.search(/[?#]/)) : url

    // An address that does not load leaves its error page, which holds no form; an answer still there is asked again at
    // the agent's next command.
    if (resends() || owed) {
      // Through a blank page: at the same address a part behind # only scrolls, and a site may answer with nothing at
      // all. Either way the page would stay, with what it remembers.
      await input.open("about:blank").catch(() => undefined)

      if (contents.isDestroyed()) return

      if (contents.getURL() !== "about:blank") throw new Error(STAYS)
      owed = false
      await input.open(plain).catch(() => undefined)
    }

    if (contents.isDestroyed()) return
    const history = contents.navigationHistory

    for (let index = history.length() - 1; index >= 0; index--) {
      const entry = history.getEntryAtIndex(index)

      if (
        index !== history.getActiveIndex() &&
        (entry.url === "about:blank" || addresses.has(entry.url) || addressed(entry.url))
      )
        history.removeEntryAtIndex(index)
    }

    if (!answered) addresses.clear()
  }

  return {
    /** Whether a reload would send a sign-in again. */
    resends,
    /**
     * Before the agent's command: off an answer to a sign-in, and no way back to one. Off any page a password stood in,
     * too: one that signs in without a new page still has it in its memory, and a script could read it there.
     */
    leave: (stood: boolean) =>
      input.withheld() ? (leaving ??= leave(stood).finally(() => (leaving = undefined))) : Promise.resolve(),
    dispose: () => offs.forEach((off) => off()),
  }
}
