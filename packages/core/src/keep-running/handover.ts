/**
 * Hands a chat from the person's computer to an always-on server and back, so that it runs in at most one place at
 * every moment, wherever the line or a computer stops. The one rule: whoever has it lets go, and writes that down,
 * before the other begins. If an answer is lost nobody runs it until the next question is answered.
 *
 * The person's computer always asks and the server only answers. Every call may come twice.
 */
export * as Handover from "./handover.js"

import type { MoveFolder } from "./folder.js"

/** Raised when what travels or how it is asked for changes. */
export const FORMAT = 1

/** What travels: the pieces, and what they are put together into. Only the two ends look inside `body`. */
export type Load = { readonly pieces: readonly MoveFolder.Piece[]; readonly body: unknown }

/**
 * What the computer has on disk.
 * - `held`: it stands still here; nothing was handed over.
 * - `handed`: written before the server hears "go". From here only the server's word brings it back.
 * - `there`: the server said it runs.
 * - `returning`: asked back; the server lets go first.
 * - `home`: it runs here. Also what no journal means.
 */
export type HomeJournal = {
  readonly move: string
  readonly round: number
  readonly step: HomeStep
  readonly load?: Load
  /** The person took it back from a server that could not be reached: this round may still run there. */
  readonly left?: number
}
export type HomeStep = "held" | "handed" | "there" | "returning" | "home"
export type HomeState = { readonly step: HomeStep; readonly busy?: readonly string[] }

/** What the server has on disk. `gave-up` and `returned` stay, so a late "go" of that round finds the door shut. */
export type FarJournal = { readonly move: string; readonly round: number; readonly step: FarStep; readonly load?: Load }
export type FarStep = "offered" | "ready" | "running" | "returning" | "returned" | "gave-up"

type Round = { readonly move: string; readonly round?: number }

export interface Far {
  readonly hello: () => Promise<{
    readonly format: number
    /** Whether it has Git; an older one does not say. */
    readonly git?: boolean
  }>
  readonly offer: (input: Round & { readonly load: Load }) => Promise<{ readonly missing: readonly MoveFolder.Piece[] }>
  readonly check: (input: Round) => Promise<{ readonly step: FarStep }>
  readonly go: (input: Round) => Promise<{ readonly step: FarStep }>
  readonly giveUp: (input: Round) => Promise<{ readonly step: FarStep }>
  /** `busy` instead when something works there now: it goes on there, and nothing was held. */
  readonly back: (input: Round) => Promise<{ readonly load: Load } | { readonly busy: readonly string[] }>
  readonly done: (input: Round) => Promise<{ readonly step: FarStep }>
  /** Home went on without this server. It lets go, and what it did in the meantime stays with it. */
  readonly stop: (input: Round) => Promise<{ readonly step: FarStep }>
}

export interface FarPorts {
  readonly read: () => Promise<FarJournal | undefined>
  /** On disk before it returns. */
  readonly save: (next: FarJournal) => Promise<void>
  readonly missing: (load: Load) => Promise<readonly MoveFolder.Piece[]>
  /** Puts everything in its place, checked and standing still. */
  readonly place: (load: Load) => Promise<void>
  readonly start: () => Promise<void>
  /** Nothing starts any more. What works still, in words; then `start` is called again. */
  readonly hold: () => Promise<readonly string[]>
  /** Like `hold`, whatever works still: it ends, and nothing comes after it. */
  readonly halt: () => Promise<void>
  readonly pack: () => Promise<Load>
  readonly drop: () => Promise<void>
  /** Nothing more comes of what stands here: the person may delete it. */
  readonly over: () => Promise<void>
}

export class RefusedError extends Error {
  constructor(readonly step: FarStep | "unknown") {
    super(`The server refuses this: ${step}`)
  }
}

/** The server's side. It never begins anything by itself, and what it answers it has written down. */
export function server(ports: FarPorts): Far {
  const mine = async (input: Round) => {
    const now = await ports.read()
    if (!now || now.move !== input.move || now.round !== (input.round ?? 1))
      throw new RefusedError(now?.step ?? "unknown")
    return now
  }
  const ended = (step: FarStep) => step === "gave-up" || step === "returned"
  return {
    hello: async () => ({ format: FORMAT }),
    async offer(input) {
      const round = input.round ?? 1
      const now = await ports.read()
      // A later round says that home has it again: it took the work in, or gave up before this server ran it. Only
      // while it runs here, or what was done here is not packed yet, is there anything to lose.
      const over = now && now.step !== "running" && (now.step !== "returning" || now.load !== undefined)
      const fresh = !now || (now.move === input.move && over && round > now.round)
      if (!fresh && (now.move !== input.move || now.round !== round || ended(now.step)))
        throw new RefusedError(now.step)
      if (fresh) await ports.save({ move: input.move, round, step: "offered", load: input.load })
      else if (now.step !== "offered") return { missing: [] }
      return { missing: await ports.missing(input.load) }
    },
    async check(input) {
      const now = await mine(input)
      if (now.step !== "offered") return { step: now.step }
      if ((await ports.missing(now.load!)).length > 0) return { step: "offered" }
      await ports.place(now.load!)
      await ports.save({ ...now, step: "ready" })
      return { step: "ready" }
    },
    async go(input) {
      const now = await mine(input)
      if (now.step !== "ready" && now.step !== "running") throw new RefusedError(now.step)
      // Written first: after a stop in between it is started again, and never taken for one that waits.
      if (now.step === "ready") await ports.save({ ...now, step: "running" })
      await ports.start()
      return { step: "running" }
    },
    async giveUp(input) {
      const round = input.round ?? 1
      const now = await ports.read()
      // It never heard of this round: the door is shut for it now, should an offer still be on its way.
      if (!now || (now.move === input.move && ended(now.step) && now.round < round)) {
        await ports.save({ move: input.move, round, step: "gave-up" })
        return { step: "gave-up" }
      }
      const known = await mine(input)
      if (known.step !== "offered" && known.step !== "ready") return { step: known.step }
      await ports.save({ move: known.move, round, step: "gave-up" })
      await ports.drop()
      await ports.over()
      return { step: "gave-up" }
    },
    async back(input) {
      const now = await mine(input)
      if (now.step === "returning" && now.load) return { load: now.load }
      if (now.step !== "running" && now.step !== "returning") throw new RefusedError(now.step)
      if (now.step === "running") await ports.save({ move: now.move, round: now.round, step: "returning" })
      const busy = await ports.hold()
      if (busy.length > 0) {
        await ports.start()
        await ports.save({ move: now.move, round: now.round, step: "running" })
        return { busy }
      }
      const load = await ports.pack()
      await ports.save({ move: now.move, round: now.round, step: "returning", load })
      return { load }
    },
    async done(input) {
      const now = await mine(input)
      if (now.step !== "returning" && now.step !== "returned") throw new RefusedError(now.step)
      if (now.step === "returning") await ports.save({ move: now.move, round: now.round, step: "returned" })
      // Also when it is told again: a stop may have come in between.
      await ports.over()
      return { step: "returned" }
    },
    async stop(input) {
      // Set up anew since: nothing of this chat runs here.
      if (!(await ports.read())) return { step: "returned" }
      const now = (await ports.read())!
      const round = input.round ?? 1
      if (now.move !== input.move || now.round > round) throw new RefusedError(now.step)
      if (ended(now.step) && now.round === round) {
        await ports.over()
        return { step: now.step }
      }
      if (!ended(now.step)) {
        await ports.halt()
        // Nothing was done with it here yet, so nothing of the person's stays.
        if (now.step === "offered" || now.step === "ready") await ports.drop()
      }
      // Under the round that is over, so that a late offer of it finds the door shut.
      await ports.save({ move: now.move, round, step: "returned" })
      await ports.over()
      return { step: "returned" }
    },
  }
}

export interface HomePorts {
  readonly read: () => Promise<HomeJournal | undefined>
  /** On disk before it returns. */
  readonly save: (next: HomeJournal) => Promise<void>
  /** What still works in this chat, in words for the person. The hold waits for all of it. */
  readonly busy: () => Promise<readonly string[]>
  /** Nothing starts any more. What began to work since `busy` was asked, in words; then `release` follows. */
  readonly hold: () => Promise<readonly string[]>
  readonly release: () => Promise<void>
  readonly pack: () => Promise<Load>
  readonly send: (piece: MoveFolder.Piece) => Promise<void>
  readonly fetch: (load: Load) => Promise<void>
  /** Brings the server's work in. Asked twice, the second time finds it done. */
  readonly take: (load: Load) => Promise<void>
  /** Brings in what was fetched last from a server that cannot be reached any more, if anything was. */
  readonly takeLast: () => Promise<void>
}

/** The person's computer. Every call goes on from what is written down, so it is also what runs after a restart. */
export function home(ports: HomePorts, far: Far, move = "mov_1") {
  const load = async (): Promise<HomeJournal> => (await ports.read()) ?? { move, round: 0, step: "home" }
  const to = async (now: HomeJournal, step: HomeStep, more: Partial<HomeJournal> = {}) => {
    const next: HomeJournal = { move: now.move, round: now.round, step, ...more }
    await ports.save(next)
    return next
  }
  const settle = async (now: HomeJournal): Promise<HomeState> => {
    // Written first: a stop in between leaves it standing still with `home` on disk, and the next call runs it.
    await to(now, "home", now.left === undefined ? {} : { left: now.left })
    await ports.release()
    return { step: "home" }
  }

  /** Tells a server that was left behind to let go, before anything else is asked of it. */
  const stopped = async (): Promise<HomeJournal> => {
    const now = await load()
    if (now.step !== "home" || now.left === undefined) return now
    await far.stop({ move: now.move, round: now.left })
    return to(now, "home")
  }

  /** What is on disk, and nothing else. */
  const look = async (): Promise<HomeState> => ({ step: (await load()).step })

  return {
    ports,
    look,
    /** Sends it to the server, or goes on where that stopped. */
    async go(): Promise<HomeState> {
      let now = await stopped()
      if (now.step === "there" || now.step === "returning") return { step: now.step }
      if (now.step === "home") {
        const { format } = await far.hello()
        if (format !== FORMAT)
          throw new Error(
            format > FORMAT ? "This computer needs a newer OpenRho first" : "This server needs a newer OpenRho first",
          )
        const busy = await ports.busy()
        if (busy.length > 0) return { step: "home", busy }
        now = await to({ ...now, round: now.round + 1 }, "held")
      }
      const round = { move: now.move, round: now.round }
      if (now.step === "held") {
        const busy = await ports.hold()
        if (busy.length > 0) return { ...(await settle(now)), busy }
        if (!now.load) now = await to(now, "held", { load: await ports.pack() })
        const { missing } = await far.offer({ ...round, load: now.load! })
        for (const piece of missing) await ports.send(piece)
        const { step } = await far.check(round)
        if (step !== "ready") throw new RefusedError(step)
        now = await to(now, "handed")
      }
      await far.go(round)
      await to(now, "there")
      return { step: "there" }
    },
    /** Before it was handed over this computer decides alone. After that the server's word decides. */
    async giveUp(): Promise<HomeState> {
      const now = await load()
      // The server may hold what was sent so far: `stop` is for that, when it can be reached.
      if (now.step === "home" || now.step === "held") return settle(now)
      if (now.step !== "handed") return { step: now.step }
      const { step } = await far.giveUp({ move: now.move, round: now.round })
      if (step === "gave-up") return settle(now)
      await to(now, "there")
      return { step: "there" }
    },
    /** Brings it home with what was done there, or goes on where that stopped. */
    async back(): Promise<HomeState> {
      // Still on its way: it stays, or the server says that it runs there already.
      const step = (await load()).step
      if (step === "held" || step === "handed") {
        const state = await this.giveUp()
        if (state.step === "home") return state
      }
      const now = await load()
      // Home on disk and a stop before it ran again: run it now. Twice changes nothing.
      if (now.step === "home") return settle(now)
      if (now.step !== "there" && now.step !== "returning") return { step: now.step }
      if (now.step === "there") await to(now, "returning")
      const round = { move: now.move, round: now.round }
      const answer = await far.back(round)
      if ("busy" in answer) {
        await to(now, "there")
        return { step: "there", busy: answer.busy }
      }
      const brought = answer.load
      await ports.fetch(brought)
      await ports.take(brought)
      const state = await settle(now)
      // It is home already. The server keeps standing still if this word is lost, and hears it at the next look.
      await far.done(round).catch(() => undefined)
      return state
    },
    /** For a server that no longer exists. What it did since the last look is gone, and the person was told so. */
    async runHere(input: { readonly serverIsGone: boolean }): Promise<HomeState> {
      if (!input.serverIsGone) throw new Error("It may still work on the server")
      const now = await load()
      if (now.step === "home") return settle(now)
      if (now.step === "held") return this.giveUp()
      await ports.takeLast()
      return settle({ ...now, left: now.round })
    },
    /** The server that was left behind can be reached again: it lets go. */
    async stop(): Promise<HomeState> {
      return { step: (await stopped()).step }
    },
  }
}
