import { createSignal } from "solid-js"
import { createStore } from "solid-js/store"
import { appState, type Answer, type AppState, type YourApp } from "./your-apps-model"

/** Where the connector lets a person remove an app. */
const MANAGE = "https://dashboard.composio.dev/"

/** The steps of one connection, for the log: when a person's try fails, it says which one. */
export type Step =
  | "sign-in opened"
  | "sign-in did not open"
  | "sign-in landed"
  | "came back without a sign-in"
  | "connected already"
  | "page opened"
  | "no page came"
  | "turned down"
  | "came back without a yes"
  | "connected"
  | "disconnect page opened"
  | "disconnected"

type Row = { answer: Answer; returned: boolean; leaving: boolean }

/** The person's apps at the connector. A connection is started only by their click; opening and returning only look. */
export function createYourApps(connector: {
  /** The apps this place shows: all of them in the Marketplace, one in a chat. */
  apps: readonly YourApp[]
  /** The person's sign-in at the connector is there. */
  joined: () => boolean
  /** Opens the connector's own sign-in. False when it never got that far. */
  join: () => Promise<boolean>
  /**
   * Looks at these apps, or with `start` begins connecting them. An app it cannot tell about is left out; undefined
   * when nobody could be asked.
   */
  ask: (slugs: readonly string[], start: boolean) => Promise<readonly Answer[] | undefined>
  open: (url: string) => void
  /** Told the app and the step only, never an address, an answer or a name of theirs. */
  note?: (app: string, step: Step) => void
}) {
  const [rows, setRows] = createStore<Record<string, Row | undefined>>({})
  // Clicked, and the connector has not answered yet: a second click must not start a second connection.
  const [opening, setOpening] = createStore<Record<string, boolean | undefined>>({})
  // Clicked before the connector's own sign-in was there; it goes on once that is done.
  const [wanted, setWanted] = createSignal<YourApp>()
  // Back from the connector's own page without being signed in there: it is no longer called waiting.
  const [left, setLeft] = createSignal(false)
  const shown = connector.apps.map((app) => app.slug)
  const note = (app: string, step: Step) => connector.note?.(app, step)
  // Counts what the person did with each app. A look that began before their last step knows nothing of it.
  const steps = new Map<string, number>()
  const stepped = (app: string) => steps.set(app, (steps.get(app) ?? 0) + 1)

  const look = async (slugs: readonly string[]) => {
    if (!slugs.length || !connector.joined()) return

    const before = new Map(steps)
    const old = (app: string) => steps.get(app) !== before.get(app)
    const answers = await connector.ask(slugs, false)

    if (!answers) return

    for (const answer of answers) {
      if (old(answer.app)) continue

      const row = rows[answer.app]

      if (answer.status === "active") {
        if (row?.answer.status === "initiated") note(answer.app, "connected")
        setRows(answer.app, { answer, returned: false, leaving: row?.leaving ?? false })
        continue
      }

      if (row?.answer.status === "active") note(answer.app, "disconnected")

      if (row?.answer.status === "initiated") note(answer.app, "came back without a yes")

      // A page they opened and left keeps its link, so they can finish. Anything else is simply not connected.
      setRows(
        answer.app,
        row?.answer.status === "initiated" ? { answer: row.answer, returned: true, leaving: false } : undefined,
      )
    }

    // The search only speaks of the apps it found. An active app it no longer speaks of is not connected any more;
    // a page they left open stays, so they can finish it.
    const spoken = new Set(answers.map((answer) => answer.app))

    for (const slug of slugs) {
      if (spoken.has(slug) || old(slug) || rows[slug]?.answer.status !== "active") continue

      note(slug, "disconnected")
      setRows(slug, undefined)
    }
  }

  const open = (app: YourApp) => {
    const answer = rows[app.slug]?.answer

    if (answer?.status !== "initiated" || !answer.url) return
    stepped(app.slug)
    setRows(app.slug, { answer, returned: false, leaving: false })
    note(app.slug, "page opened")
    connector.open(answer.url)
  }

  const start = async () => {
    const app = wanted()

    if (!app || !connector.joined()) return
    setWanted(undefined)

    if (opening[app.slug]) return
    stepped(app.slug)
    setRows(app.slug, undefined)
    setOpening(app.slug, true)

    try {
      // Connected elsewhere already: starting again would make a second connection.
      await look([app.slug])

      if (rows[app.slug]) return note(app.slug, "connected already")
      const [answer] = (await connector.ask([app.slug], true).catch(() => undefined)) ?? []

      // Without a page there is nothing to wait for, and the person has to hear that.
      if (!answer || (answer.status !== "active" && answer.status !== "failed" && !answer.url)) {
        note(app.slug, "no page came")
        throw new Error("no page came")
      }

      if (answer.status === "failed") note(app.slug, "turned down")
      stepped(app.slug)
      setRows(app.slug, { answer, returned: false, leaving: false })
      open(app)
    } finally {
      setOpening(app.slug, undefined)
    }
  }

  return {
    connector,
    state: (app: YourApp): AppState =>
      opening[app.slug]
        ? "opening"
        : wanted()?.slug === app.slug
          ? left()
            ? "unfinished"
            : "joining"
          : // Without the connector, what it said before counts for nothing.
            !connector.joined() && rows[app.slug]?.answer.status === "active"
            ? "off"
            : appState(rows[app.slug]?.answer, rows[app.slug]?.returned ?? false),
    /** When the page opens. */
    refresh: () => look(shown),
    connect: async (app: YourApp) => {
      setWanted(app)
      setLeft(false)

      if (!connector.joined()) {
        if (!(await connector.join())) {
          note(app.slug, "sign-in did not open")

          // Without the connector nothing is waited for; the page says why.
          if (wanted() === app) setWanted(undefined)

          return
        }

        note(app.slug, "sign-in opened")
      }

      await start()
    },
    /** The connector's sign-in may have just landed. */
    joined: () => {
      const app = wanted()

      if (app && connector.joined()) note(app.slug, "sign-in landed")

      return start()
    },
    /** The page they left, or while they are not signed in at the connector yet, that sign-in from its start. */
    reopen: async (app: YourApp) => {
      if (wanted() !== app) return open(app)
      setLeft(false)

      if (await connector.join()) return note(app.slug, "sign-in opened")
      note(app.slug, "sign-in did not open")
      setWanted(undefined)
    },
    cancel: (app: YourApp) => {
      if (wanted() === app) setWanted(undefined)
      setRows(app.slug, undefined)
    },
    disconnect: (app: YourApp) => {
      const row = rows[app.slug]

      if (row) setRows(app.slug, { ...row, leaving: true })
      note(app.slug, "disconnect page opened")
      connector.open(MANAGE)
    },
    /** The person is back: look at every app shown here, so a connection made in another window is noticed. */
    returned: () => {
      const app = wanted()

      // The sign-in goes on by itself if it lands after all.
      if (app && !connector.joined() && !left()) {
        note(app.slug, "came back without a sign-in")
        setLeft(true)
      }

      const open = Object.values(rows).some((row) => row && (row.leaving || row.answer.status === "initiated"))

      // Nobody waits for this look unless a page is open, so only then a failure is worth a word.
      return look(shown).catch((error) => {
        if (open) throw error
      })
    },
  }
}
