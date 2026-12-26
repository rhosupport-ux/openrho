import { createSignal, lazy, onCleanup, Suspense, untrack } from "solid-js"
import { createKeyed, Server, type Plugin, type ServerEntry, type ServerRef } from "@openrho/plugin/gui"
import { onIdle } from "@openrho/plugin/gui/builtin"
import type definition from "./index"
import { readComputers } from "./list"
import {
  computerAddress,
  computersSource,
  initialComputers,
  selectComputers,
  transitionComputers,
  type Computer,
  type ComputerEntry,
  type ComputersEvent,
  type ComputersState,
} from "./state"

const Row = lazy(() => import("./row"))

const Cover = lazy(() => import("./cover"))

/** A list that never answers would hold a person's Try Again for as long as the engine hangs. */
const ASK_TIMEOUT_MS = 15_000

/** A focus and a visibility change often arrive together; one ask answers both. */
const FRONT_QUIET_MS = 1_000

/** Askers this close together get one answer: every read of the list is a request to the cloud. */
const SHARED_MS = 5_000

/** The first pause before asking again about a computer that is away; it doubles up to one of the two below. */
const PAUSE_MS = 5_000

/** The longest pause with the window in front, so a computer that comes online is seen within a minute. */
const PAUSE_FRONT_MS = 50_000

const PAUSE_BEHIND_MS = 300_000

/** A stream that dropped again after holding this long starts its pauses over. */
const HELD_MS = 60_000

const pauseAfter = (times: number) =>
  Math.min(PAUSE_MS * 2 ** times, document.hasFocus() ? PAUSE_FRONT_MS : PAUSE_BEHIND_MS)

export type ComputersController = {
  /** The computer as the list shows it now; undefined once a good answer no longer has it. */
  entry(id: string): ComputerEntry | undefined
  /** A Try Again or a connect is in flight for this computer. */
  asking(id: string): boolean
  /** Asks the local engine now, so a computer that came back turns ready. */
  retry(id: string): void
}

const setup: Plugin.Setup<typeof definition> = (ctx) => {
  // The account's computers are reached through the desktop's own engine; the web has no such door.
  if (ctx.app.platform !== "desktop") return

  const known = ctx.stores.known
  const [state, setState] = createSignal<ComputersState>(initialComputers(known.value.computers.slice()))
  const [asking, setAsking] = createSignal<ReadonlySet<string>>(new Set())
  let attempt = 0
  let asked = 0
  let shared: { readonly at: number; readonly answer: Promise<readonly Computer[] | undefined> } | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let pauses = 0
  // The dropped streams that wait: for the list to change, or for a focus or a press to end their pause.
  const answered = new Set<() => void>()
  const woken = new Set<() => void>()
  const drops = new Map<string, { readonly times: number; readonly at: number }>()
  let account: string | undefined

  const builtin = () =>
    ctx.servers
      .list()
      .map((id) => ctx.servers.get(id))
      .find((server) => server?.builtin)

  const base = () => builtin()?.url
  // What the source and the views read, filled from `base` below. The app's server list holds this source's own entries,
  // so a source that read the list would read itself and the window would never settle.
  const [local, setLocal] = createSignal<string>()

  const apply = (event: ComputersEvent) => {
    const previous = untrack(state)
    const next = transitionComputers(previous, event)

    if (next === previous) return

    setState(next)
    answered.forEach((run) => run())

    if (next.computers !== previous.computers) known.set({ computers: next.computers.slice() })
  }

  /** The local engine's location, as the app's account footer reads it. */
  const accountLocation = (server: ServerRef) => server.data.location.info() ?? server.data.location.default()

  /** The account's computers as one identity, so a sign-in or sign-out asks the list again. */
  const signedInAs = () => {
    const server = builtin()

    if (!server) return undefined
    const rows = server.data.location.integration.list(accountLocation(server))

    if (rows === undefined) return undefined
    const rhobear = rows.find((row) => row.id === "rhobear")

    return JSON.stringify(
      rhobear?.connections.map((connection) => (connection.type === "credential" ? connection.id : connection.name)) ??
        [],
    )
  }

  // The account's integration list is what the app's account footer reads too; load it once if nobody has.
  const ensureIntegrations = (server: ServerRef) => {
    if (server.data.location.integration.list(accountLocation(server)) !== undefined) return
    void (async () => {
      await server.data.location.syncInfo()
      const location = accountLocation(server)

      if (server.data.location.integration.list(location) !== undefined) return
      await server.data.location.integration.sync(location)
    })().catch(() => undefined)
  }

  /** A list with a computer that cannot be reached is asked again by itself; nothing else is worth a request. */
  const away = () => {
    const current = untrack(state)

    return current.computers.some((computer) => !current.reachable || !computer.online)
  }

  // One timer for all of them: one answer names every computer. A hidden window still looks, as rarely as one behind:
  // its streams carry the other computers' notices, so a dropped one has to come back.
  const later = () => {
    clearTimeout(timer)

    if (!away()) {
      pauses = 0

      return
    }

    timer = setTimeout(() => void ask(true), pauseAfter(pauses++))
  }

  /**
   * Asks the local engine, or takes the answer another asker just got unless `fresh`. Only the latest answer changes
   * the list; an older one still answers its caller.
   */
  const ask = (fresh?: boolean) => {
    const server = untrack(builtin)

    if (!server) return Promise.resolve<readonly Computer[] | undefined>(undefined)
    ensureIntegrations(server)

    if (!fresh && shared && Date.now() - shared.at < SHARED_MS) return shared.answer
    const id = ++attempt

    const answer = readComputers(server.url, AbortSignal.timeout(ASK_TIMEOUT_MS)).then(
      (answer) => {
        if (id === attempt) {
          apply(answer ? { type: "answered", computers: answer.computers } : { type: "signed-out" })
          later()
        }

        return answer?.computers
      },
      () => {
        if (id === attempt) {
          apply({ type: "failed" })
          later()
        }

        return undefined
      },
    )

    shared = { at: Date.now(), answer }

    return answer
  }

  /** Ends when a waiter of `waiters` is run or after `ms`; a stream that stops waiting rejects. */
  const wait = (waiters: Set<() => void>, signal: AbortSignal, ms?: number) =>
    new Promise<void>((resolve, reject) => {
      if (signal.aborted) return reject(signal.reason)

      const end = () => {
        clearTimeout(timeout)
        waiters.delete(done)
        signal.removeEventListener("abort", stop)
      }

      const done = () => {
        end()
        resolve()
      }

      const stop = () => {
        end()
        reject(signal.reason)
      }

      const timeout = ms === undefined ? undefined : setTimeout(done, ms)
      waiters.add(done)
      signal.addEventListener("abort", stop, { once: true })
    })

  /**
   * Holds a dropped stream until its computer is worth another try. One that is off waits for the list to say
   * otherwise and asks nothing itself; one the list calls online, but that drops again and again, pauses longer
   * each time.
   */
  const back = async (id: string, signal: AbortSignal) => {
    const last = drops.get(id)
    const times = last && Date.now() - last.at < HELD_MS ? last.times + 1 : 0

    if (times > 0) await wait(woken, signal, pauseAfter(times - 1))
    const listed = () => untrack(state).computers.some((computer) => computer.id === id && computer.online)

    if (listed()) await ask()

    while (!(untrack(state).reachable && listed())) await wait(answered, signal)
    const server = untrack(builtin)

    if (!server) throw new Error(ctx.t("away.lost"))
    drops.set(id, { times, at: Date.now() })

    return { url: computerAddress(server.url, id) }
  }

  const online = (computers: readonly Computer[] | undefined, id: string) =>
    !!computers?.some((computer) => computer.id === id && computer.online)

  const withAsking = (id: string, run: () => Promise<boolean>) => {
    setAsking((current) => new Set(current).add(id))

    return run().finally(() =>
      setAsking((current) => {
        const next = new Set(current)
        next.delete(id)

        return next
      }),
    )
  }

  const controller: ComputersController = {
    entry: (id) => selectComputers(state(), local()).find((computer) => computer.id === id),
    asking: (id) => asking().has(id),
    retry: (id) => void withAsking(id, () => press(id)),
  }

  /** A person's press asks at once, and the computer's stream stops pausing. */
  const press = (id: string) => {
    pauses = 0
    drops.delete(id)
    woken.forEach((run) => run())

    return ask(true).then((computers) => online(computers, id))
  }

  const entry = (computer: ComputerEntry): ServerEntry => ({
    id: computer.id,
    name: computer.name,
    label: ctx.t("label"),
    state: computer.state,
    http: computer.state === "ready" && computer.url ? { url: computer.url } : undefined,
    // A dropped connection resolves the engine's address as it is now: its port changes when it restarts.
    reconnect: (signal) => back(computer.id, signal),
    // Opening a computer that is away asks once, and answers whether it can be opened.
    connect: () => withAsking(computer.id, () => press(computer.id)),
    row: (row) => (
      <Suspense>
        <Row row={row} id={computer.id} computers={controller} />
      </Suspense>
    ),
    cover: () => (
      <Suspense>
        <Cover id={computer.id} computers={controller} />
      </Suspense>
    ),
  })

  ctx.add(Server, () => {
    const source = computersSource(state(), local())

    return {
      ready: source.ready,
      order: source.order,
      entries: source.entries.map((computer) => entry(computer)),
    }
  })

  // The window's own engine appearing, or restarting on another port, is a new address for every computer.
  createKeyed(
    base,
    (url) => {
      const server = untrack(builtin)

      setLocal(url)

      if (server) ensureIntegrations(server)
      void ask(true)
    },
    { otherwise: () => setLocal(undefined) },
  )

  // Signing in, signing out or changing the account changes which computers the list holds.
  createKeyed(
    signedInAs,
    (value) => {
      if (account !== undefined && account !== value) void ask(true)
      account = value
    },
    { equals: (previous, next) => previous === next },
  )

  // Coming back to the window asks again and starts the pauses over.
  const front = () => {
    if (document.hidden) return
    const now = Date.now()

    if (now - asked < FRONT_QUIET_MS) return
    asked = now
    pauses = 0
    drops.clear()
    woken.forEach((run) => run())
    void ask(true)
  }

  document.addEventListener("visibilitychange", front)
  window.addEventListener("focus", front)
  onCleanup(() => {
    document.removeEventListener("visibilitychange", front)
    window.removeEventListener("focus", front)
    clearTimeout(timer)
  })

  // Settings rows and covers are small; load them while idle so neither opens on a blank area.
  onCleanup(
    onIdle(() => {
      void Row.preload()
      void Cover.preload()
    }),
  )
}

export default setup
