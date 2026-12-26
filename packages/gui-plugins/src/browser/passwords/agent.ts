// A sign-in for the agent, from its call to its answer: whom to ask, how often, and what the agent is told. The agent
// names a tab and nothing else; which sign-in fits, and where it is filled, is decided here.
import type { PasswordAsk } from "../ipc"
import { displayHost } from "../host-display"
import type { PasswordItem } from "./ipc"
import { onThisComputer, passwordSite, type PasswordStore } from "./store"
import type { AskPassword } from "./tab"
import type { SignInOutcome } from "./window"

/** How long one call waits; the server gives a browser command a minute. */
const CALL_MS = 45_000

/** How long a question or an open window waits for the person before it goes. */
const PATIENCE_MS = 15 * 60_000

/** How long the answer of a sign-in its call stopped waiting for is kept for the next call. */
const KEPT_MS = 60_000

/** After so many No's for a site in one session, the agent is refused without a question. */
const REFUSALS = 2

/** A site with a standing yes is signed in to this often in this time without a question: a loop must not lock it. */
const FREE = { times: 2, within: 10 * 60_000 }

export type SignInEntry = NonNullable<Awaited<ReturnType<PasswordStore["open"]>>>

type Said = { readonly status: "signed_in" | "waiting" | "closed" | "refused" | "none" | "failed"; readonly message: string }

export type SignInRequest = {
  /** Names the tab; a call for a tab that waits already goes on waiting. */
  readonly tab: string
  readonly session: string
  /** The page's origin; undefined where no saved password is ever used, as on a remote server's pages. */
  readonly address: string | undefined
  readonly ask: AskPassword
  /** The tab it was asked for is still there. */
  readonly here: () => boolean
  readonly open: (entry: SignInEntry, focus: boolean, signal: AbortSignal) => Promise<SignInOutcome>
  /** The browser is signed in now. */
  readonly done: () => Promise<void>
}

const WAITING =
  "The person was asked, or is finishing the sign-in in OpenRho's window. Call browser.sign_in again with the same tabID to go on waiting. Do not ask for the password and do not type one."

export function createAgentSignIn(input: { readonly store: PasswordStore; readonly callMs?: number }) {
  const { store } = input
  const jobs = new Map<string, { readonly answer: Promise<Said>; readonly abort: AbortController }>()
  // The calls waiting on each tab's sign-in. One that stopped waiting leaves the answer for the next call.
  const waiting = new Map<string, number>()
  // A sign-in that ended after its call stopped waiting: the next call for that tab hears it instead of asking again.
  const kept = new Map<string, { readonly said: Said; readonly site: string | undefined; readonly at: number }>()
  const refusals = new Map<string, number>()
  const free = new Map<string, readonly number[]>()

  const sign = async (request: SignInRequest, signal: AbortSignal): Promise<Said> => {
    if (!request.address)
      return { status: "none", message: "Saved passwords work only in tabs of an OpenRho that runs on this computer. Ask the person to sign in in the browser pane." }
    const site = passwordSite(request.address)

    if (!site) return { status: "none", message: "Saved passwords are used on https pages only. Open the site's sign-in page first." }

    // A program on this computer could be the agent's own server, reading what the window sends it.
    if (onThisComputer(site))
      return { status: "none", message: `Passwords of programs on this computer are filled only by the person, never for an agent. Ask the person to sign in to ${displayHost(site)} in the browser pane.` }

    await store.prepare()
    const state = store.state()
    const host = displayHost(site)
    const items = store.near(site)

    if (state.safe === "locked")
      return { status: "none", message: "This computer's safe does not open the saved passwords now. Tell the person: Settings, Browser, Passwords says what to do. Or ask them to sign in in the browser pane." }

    if (state.safe === "missing")
      return { status: "none", message: `This computer has no safe to keep passwords in, so none is saved for ${host} and none can be. Ask the person to sign in in the browser pane.` }

    if (state.safe !== "ready" || !items.length)
      return { status: "none", message: `No password is saved for ${host}. Ask the person to sign in in the browser pane; OpenRho then offers to save it.` }

    if (state.agent === "never")
      return { status: "refused", message: "The person turned off sign-ins by agents (Settings, Browser, Passwords). Do not ask again: tell them what you need the site for." }
    // The site the card names: a No counts for the sign-in, from whichever page of the domain it was asked for.
    const saved = items[0]?.site ?? site
    const key = `${request.session}\n${saved}`

    if ((refusals.get(key) ?? 0) >= REFUSALS)
      return { status: "refused", message: `The person said no to signing in to ${displayHost(saved)}. Do not ask again: go on without it, or tell them what is missing.` }

    const standing = items.filter((item) => item.agent)
    const only = standing.length === 1 ? standing[0] : undefined
    const recent = only ? (free.get(only.id) ?? []).filter((at) => Date.now() - at < FREE.within) : []
    const chosen = only && recent.length < FREE.times ? { item: only, asked: false } : await ask(request, items, signal)

    if (chosen === "no" || chosen === "put off") {
      refusals.set(key, (refusals.get(key) ?? 0) + 1)

      return { status: "refused", message: `The person ${chosen === "no" ? "said no to" : "closed the question about"} signing in to ${displayHost(saved)}. Go on without it, or tell them what you need it for.` }
    }

    if (chosen === "gone")
      return { status: "closed", message: `The question about signing in to ${displayHost(saved)} went away before anybody answered it. That is no No: ask again when the person is there and you still need the site.` }

    refusals.delete(key)

    if (!chosen.asked) free.set(chosen.item.id, [...recent, Date.now()])
    // The person may have changed the choice, or deleted the sign-in, while the question stood.
    const entry = store.state().agent === "never" ? undefined : await store.open(chosen.item.id)

    if (!entry || signal.aborted) return { status: "refused", message: "The sign-in is no longer there, or no longer allowed." }
    const outcome = await request.open(entry, chosen.asked, signal)

    if (outcome === "failed") return { status: "failed", message: `${displayHost(entry.site)} could not be opened to sign in. Check with browser.reload whether the site answers.` }

    // A stopped call leaves the tab as it was: its reload is a command of the agent's, and the agent is not there.
    if (!signal.aborted) await request.done()

    return outcome === "done"
      ? { status: "signed_in", message: `Signed in to ${displayHost(entry.site)}. The tab was reloaded: take a fresh snapshot.` }
      : { status: "closed", message: "The sign-in window was closed before the sign-in was seen to end. The tab was reloaded: take a snapshot to see whether the site is signed in. If it is not, ask the person." }
  }

  const ask = async (request: SignInRequest, items: readonly PasswordItem[], signal: AbortSignal) => {
    // All of one site: a card names one host.
    const site = items[0]?.site ?? ""
    const offered = items.filter((item) => item.site === site)

    // Stopped before the question: nobody is asked for a call that is gone.
    if (signal.aborted) return "gone" as const
    const question: PasswordAsk = { type: "agent", host: displayHost(site), accounts: offered.map((item) => item.username) }
    const asked = request.ask(question)
    signal.addEventListener("abort", asked.close, { once: true })
    const answer = await asked.answer
    signal.removeEventListener("abort", asked.close)
    const item = answer && answer.choice !== "no" && answer.choice !== "never" ? offered[answer.account] : undefined

    // Stopped, nobody there for a quarter of an hour, or the tab closed under the question.
    if (signal.aborted || (!answer && !request.here())) return "gone" as const

    if (!item) return answer ? ("no" as const) : ("put off" as const)

    if (answer?.choice === "always") await store.allow(item.id, true)

    return { item, asked: true }
  }

  return {
    async run(request: SignInRequest, signal: AbortSignal): Promise<Said> {
      const running = jobs.get(request.tab)

      // A signal that is stopped already calls no listener.
      if (signal.aborted) running?.abort.abort()
      signal.throwIfAborted()
      const site = request.address ? passwordSite(request.address) : undefined
      const keptFor = kept.get(request.tab)

      if (!running && keptFor) {
        // The sign-in ended after the call that asked for it stopped waiting: it is this call's answer, on the same site.
        if (keptFor.site === site && Date.now() - keptFor.at < KEPT_MS) return keptFor.said
        kept.delete(request.tab)
      }

      const job = running ?? start(request)
      // Stopping the agent takes the question and the window with it.
      const stop = () => job.abort.abort()
      signal.addEventListener("abort", stop, { once: true })
      waiting.set(request.tab, (waiting.get(request.tab) ?? 0) + 1)
      const waitingSaid: Said = { status: "waiting", message: WAITING }
      const late = Promise.withResolvers<Said>()
      const timer = setTimeout(() => late.resolve(waitingSaid), input.callMs ?? CALL_MS)

      try {
        return await Promise.race([job.answer, late.promise])
      } finally {
        const left = (waiting.get(request.tab) ?? 1) - 1

        if (left > 0) waiting.set(request.tab, left)
        else waiting.delete(request.tab)
        clearTimeout(timer)
        signal.removeEventListener("abort", stop)
      }
    },
  }

  function start(request: SignInRequest) {
    const abort = new AbortController()
    const patience = setTimeout(() => abort.abort(), PATIENCE_MS)
    const site = request.address ? passwordSite(request.address) : undefined

    const answer = sign(request, abort.signal)
      .then((said) => {
        // Nobody waited for it: the call that started it returned "waiting" already. Keep it for the next call, unless
        // the sign-in was stopped, which is no answer to give twice. Old answers go, so the map stays small.
        if (!waiting.has(request.tab) && !abort.signal.aborted) {
          const now = Date.now()

          for (const [tab, one] of kept) if (now - one.at >= KEPT_MS) kept.delete(tab)
          kept.set(request.tab, { said, site, at: now })
        }

        return said
      })
      .finally(() => {
        clearTimeout(patience)
        jobs.delete(request.tab)
      })

    const job = { answer, abort }

    jobs.set(request.tab, job)
    kept.delete(request.tab)

    // A call may have stopped waiting for it.
    answer.catch(() => undefined)

    return job
  }
}
