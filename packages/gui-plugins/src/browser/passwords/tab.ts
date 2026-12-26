// Saved passwords in a tab of the person's: offers to fill a sign-in it has, and to save one that was just sent.
//
// A tab the agent drives, or can script through a window it opened, gets neither: whatever stands in a field there the
// agent could read. The same tab later taken over by the agent gives back what was filled, and forgets the requests
// that carried it, before the agent's first command runs.
import type { Cdp } from "../cdp"
import type { PasswordAsk, PasswordChoice } from "../ipc"
import { displayHost } from "../host-display"
import { linkPasswords, type PasswordDocument } from "./link"
import { passwordSite, type PasswordStore } from "./store"

/** How long a name given in a first step belongs to the password of the second, filled or typed. */
const STEP_MS = 120_000

/** How long a sent sign-in may take before its form is taken for one the site refused. */
const SETTLE_MS = 12_000

export type AskPassword = (ask: PasswordAsk) => { readonly answer: Promise<PasswordChoice | undefined>; readonly close: () => void }

export function createTabPasswords(input: {
  readonly cdp: Cdp
  readonly store: PasswordStore
  readonly ask: AskPassword
  /** The agent drives this tab, or can script it. Sticky. */
  readonly reachable: () => boolean
  /** A password stands or stood in this page: its log never keeps a request's body again. */
  readonly mark: () => void
  /** Drops what the tab's log kept so far. */
  readonly forget: () => void
  readonly failed: (cause: unknown) => void
}) {
  const { store } = input
  let offered: { readonly document: PasswordDocument; readonly close: () => void } | undefined
  let chosen: { readonly id: string; readonly site: string; readonly until: number } | undefined
  let named: { readonly site: string; readonly path: string; readonly username: string; readonly until: number } | undefined
  let saving: { readonly close: () => void } | undefined
  let filled = false
  let carried = false
  let typed = false
  let disposed = false
  // Counts what was sent, so an older one waiting to be offered makes way for the newer.
  let turn = 0

  const link = linkPasswords(input.cdp, (report, from) => {
    if (disposed || input.reachable()) return

    if (report.type === "typed") {
      typed = true

      return input.mark()
    }

    const site = passwordSite(from.origin)

    if (!site) return

    if (report.type === "fields") return void offer(site, from, report).catch(input.failed)

    if (report.type === "named") {
      named = { site, path: report.path, username: report.username, until: Date.now() + STEP_MS }

      // Another name than the one the yes was for: the next step is asked about again.
      if (store.on(site).find((item) => item.id === chosen?.id)?.username !== report.username) chosen = undefined

      return
    }

    carried = true
    input.mark()

    // What a script of the page put there is no word of the person's: it is not kept, nor struck out everywhere.
    if (!report.own) return
    store.used.add(report.password, report.username)
    void keep(site, report).catch(input.failed)
  }, (document) => {
    if (offered?.document === document) offered.close()
  })

  const fill = async (id: string, from: PasswordDocument) => {
    const entry = await store.open(id)

    // Asked again here, after the wait: the document is the one it was offered on, its origin the saved one.
    if (!entry || input.reachable() || disposed || entry.site !== passwordSite(from.origin) || !link.alive(from)) return
    filled = true
    input.mark()
    await from.fill(entry.username, entry.password)

    // The agent may have taken the tab while the page filled.
    if (input.reachable()) await withdraw()
  }

  const offer = async (site: string, from: PasswordDocument, fields: { readonly username: boolean; readonly password: boolean }) => {
    if (!fields.username && !fields.password) {
      if (offered?.document === from) offered.close()

      return
    }

    await store.prepare()
    // A first step asks for the name alone: a sign-in saved without one has nothing for it.
    const items = store.on(site).filter((item) => fields.password || item.username)

    if (!items.length || offered?.document === from || !link.alive(from) || input.reachable()) return

    if (chosen?.site === site && chosen.until > Date.now() && items.some((item) => item.id === chosen?.id)) {
      const { id } = chosen

      if (fields.password) chosen = undefined

      return fill(id, from)
    }

    offered?.close()
    const asked = input.ask({ type: "fill", host: displayHost(site), accounts: items.map((item) => item.username) })
    offered = { document: from, close: asked.close }
    const answer = await asked.answer
    const item = answer && items[answer.account]

    if (!item || answer.choice === "no" || answer.choice === "never") return
    chosen = fields.password ? undefined : { id: item.id, site, until: Date.now() + STEP_MS }
    await fill(item.id, from)
  }

  const keep = async (site: string, sent: { readonly path: string; readonly username: string; readonly password: string }) => {
    const mine = ++turn
    // A sign-in in two steps starts where the name was asked for.
    const first = named?.site === site && named.until > Date.now() && (!sent.username || named.username === sent.username) ? named : undefined
    const username = sent.username || (first?.username ?? "")
    await store.prepare()
    const found = { site, path: plainPath(site, first?.path ?? sent.path), username, password: sent.password }
    const what = await store.weigh(found)

    if (what === "known" && named === first) named = undefined

    if (what === "quiet" || what === "known") return
    // A form that is still there was refused by the site: that password is not worth keeping.
    const until = Date.now() + SETTLE_MS
    let looks: Awaited<ReturnType<PasswordDocument["look"]>>[] = []

    while (true) {
      await new Promise((resolve) => setTimeout(resolve, 800))

      if (disposed || mine !== turn || input.reachable()) return
      looks = await Promise.all(link.documents().map((document) => document.look()))

      if (looks.length && !looks.some((look) => look?.password)) break

      if (Date.now() > until) return
    }

    // The site said no, and a password that would replace a saved one is kept only from a page that shows the account open.
    if (looks.some((look) => look?.refused)) return

    if (what === "changed" && !looks.some((look) => look?.signed)) return

    // That sign-in is over: the next password without a name is not this one's.
    if (named === first) named = undefined
    saving?.close()
    const asked = input.ask({ type: what === "new" ? "save" : "update", host: displayHost(site), accounts: [username] })
    saving = asked
    const answer = await asked.answer

    if (answer?.choice === "yes") await store.save(found)

    if (answer?.choice === "never") await store.hush(site)
  }

  const stands = () => filled || carried || typed

  const withdraw = async () => {
    offered?.close()
    saving?.close()
    chosen = undefined
    named = undefined
    turn++

    if (!stands()) return
    await Promise.all(link.documents().map((document) => document.wipe()))
    input.forget()
    filled = false
    carried = false
    typed = false
  }

  return {
    attach: link.attach,
    /** Before the agent's first command in this tab, and in every tab it can script from there. */
    withdraw,
    /** A password still stands in this tab, or may. */
    stands,
    dispose() {
      disposed = true
      link.dispose()
    },
  }
}

/** The page's word for its path, as long as it stays on the page's own origin. */
function plainPath(site: string, path: string) {
  const url = URL.parse(path, site)

  return url && url.origin === site ? url.pathname : "/"
}

export type TabPasswords = ReturnType<typeof createTabPasswords>
