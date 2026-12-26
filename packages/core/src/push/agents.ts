export * as PushAgents from "./agents.js"

import { Duration, Effect, Layer, Option, Schema } from "effect"
import { Global } from "@openrho/util/global"
import { makeGlobalNode } from "@openrho/util/effect/app-node"
import { KV } from "../kv.js"
import type { Terminals } from "@openrho/schema/terminals"
import { HarnessLive } from "../session/harness/live.js"
import { TerminalService } from "../terminals.js"
import { PushList } from "./list.js"
import { PushSender } from "./sender.js"

/** One of the person's own terminals, with the agent that runs in it where it is one we know. */
export interface Terminal {
  readonly id: string
  readonly state: HarnessLive.State
  /**
   * Who asks, while it waits. A bell and the agent's own files tell of the same wait, one a moment after the other: the
   * second is news only to a phone that the first was not for.
   */
  readonly reason?: "bell" | "agent" | "both"
  readonly tile: Terminals.Tile
  readonly agent?: HarnessLive.Agent
}

export type Waiter = HarnessLive.Agent | Terminal

export interface Change<W extends Waiter = Waiter> {
  /** Those that need the person now and did not before, or need them for another reason. */
  readonly asked: ReadonlyArray<W>
  /** The ids of those that needed the person and no longer do, or are gone. */
  readonly settled: ReadonlyArray<string>
}

/** Where the last look's waiting agents are kept, id and reason, so a restart can tell what changed meanwhile. */
const WAITING = "push:waiting"
const decodeWaiting = Schema.decodeUnknownOption(Schema.Record(Schema.String, Schema.String))

/** What one look needs of the look before it. `agent`: the one in that terminal; not known right after a restart. */
interface Was {
  readonly state: HarnessLive.State
  readonly reason?: string
  readonly agent?: HarnessLive.Agent
}
type Seen = ReadonlyMap<string, Was>

/**
 * What one look changed: the agents to tell the phone about, and the ones whose notification is stale. A first look
 * has nothing to compare with, so it only remembers; a restart therefore never repeats asks that were already shown.
 */
export const changes = <W extends Waiter>(before: Seen | undefined, after: ReadonlyArray<W>): Change<W> => {
  if (before === undefined) return { asked: [], settled: [] }
  const seen = new Set<string>()
  const asked: W[] = []
  const settled: string[] = []
  for (const agent of after) {
    seen.add(agent.id)
    const was = before.get(agent.id)
    if (agent.state !== "needs-you") {
      if (was?.state === "needs-you") settled.push(agent.id)
      continue
    }
    if (was?.state === "needs-you" && was.reason === agent.reason) continue
    asked.push(agent)
  }
  for (const [id, was] of before) {
    if (!seen.has(id) && was.state === "needs-you") settled.push(id)
  }
  return { asked, settled }
}

/**
 * Each wait once. An agent that sits in one of the person's own terminals is told of as that terminal, because a tap can
 * open it. Own are the ones they opened or gave a name; the sign of any other tmux window is only seen in the list. One
 * that was `told` of as itself stays so until its wait is over.
 */
export const gather = (
  agents: ReadonlyArray<HarnessLive.Agent>,
  tiles: ReadonlyArray<Terminals.Tile>,
  told: (id: string) => boolean = () => false,
): ReadonlyArray<Waiter> => {
  const own = tiles.filter((tile) => tile.id !== undefined || tile.name !== undefined)
  const place = (harness: string, folder: string) => JSON.stringify([harness, folder])
  const at = Map.groupBy(agents, (agent) => place(agent.harness, agent.project))
  const homes = Map.groupBy(own, (tile) => place(tile.program, tile.folder))
  // Two in one folder: nobody can say which is which, so the agents tell of themselves.
  const single = (key: string) => {
    const [agent, ...rest] = at.get(key) ?? []
    if (!agent || rest.length > 0 || homes.get(key)?.length !== 1) return false
    return agent.state !== "needs-you" || !told(agent.id)
  }
  return [
    ...agents.filter((agent) => !single(place(agent.harness, agent.project))),
    ...own.flatMap((tile): Terminal[] => {
      const key = place(tile.program, tile.folder)
      const agent = single(key) ? at.get(key)?.[0] : undefined
      if (!agent && at.get(key)?.some((agent) => agent.state === "needs-you")) return []
      const rang = tile.state === "needs_you"
      const asks = agent?.state === "needs-you"
      const id = `terminal:${tile.key}`
      if (!rang && !asks) return [{ id, state: "works", tile, agent }]
      return [{ id, state: "needs-you", reason: rang && asks ? "both" : rang ? "bell" : "agent", tile, agent }]
    }),
  ]
}

const names: Record<HarnessLive.Tool, string> = {
  claude: "Claude",
  codex: "Codex",
  kimi: "Kimi Code",
  grok: "Grok Build",
}

const reasons: Record<string, string> = {
  permission: "asks for your OK",
  question: "has a question",
  "sign-in": "needs you to sign in",
}

/** What the phone shows when it does not know the `agent` type: who asks, and how. */
const body = (agent: HarnessLive.Agent) => `${names[agent.harness]} ${reasons[agent.reason ?? ""] ?? "needs you"}`

const agentNotification = (agent: HarnessLive.Agent): PushSender.AgentNotification => ({
  id: agent.id,
  type: "agent",
  time: agent.updatedAt,
  title: agent.title ?? names[agent.harness],
  body: body(agent),
  data: {
    harness: agent.harness,
    ...(agent.reason === undefined ? {} : { reason: agent.reason }),
    externalID: agent.externalID,
  },
  attention: true,
})

const terminalNotification = ({ id, tile, agent, reason }: Terminal): PushSender.AgentNotification => ({
  id,
  type: "terminal",
  time: agent?.state === "needs-you" && tile.state !== "needs_you" ? agent.updatedAt : tile.stateAt,
  // Never its title: a program sets that itself, often to words of the work.
  title: tile.name ?? (tile.tmux ? `${tile.tmux.session}: ${tile.tmux.window}` : tile.program),
  body: agent?.state === "needs-you" ? body(agent) : "Needs you",
  data: { terminal: tile.key },
  attention: true,
  ...(agent?.state === "needs-you" && { instead: agentNotification(agent) }),
  ...(reason === "agent" && { agentOnly: true }),
})

const notification = (waiter: Waiter) => ("tile" in waiter ? terminalNotification(waiter) : agentNotification(waiter))

/** Somebody has it open on a phone right now. */
const seenNow = (waiter: Waiter) => "tile" in waiter && waiter.tile.phones.length > 0

export interface Options {
  /** How often to look while a phone is registered. */
  readonly every?: Duration.Input
  /** Reads who needs the person now. Defaults to the tool folders of this computer's home. */
  readonly read?: (now: number) => Promise<ReadonlyArray<HarnessLive.Agent>>
  /** The terminals of this computer. Defaults to none. */
  readonly terminals?: Effect.Effect<ReadonlyArray<Terminals.Tile>, unknown>
}

const readFolders = async (now: number) => (await HarnessLive.scan({ home: Global.Path.home, now })).agents

export const layer = (options: Options = {}) =>
  Layer.effectDiscard(
    Effect.gen(function* () {
      const list = yield* PushList.Service
      const sender = yield* PushSender.Service
      const kv = yield* KV.Service
      const read = options.read ?? readFolders
      const every = options.every ?? "5 seconds"
      let tiles: ReadonlyArray<Terminals.Tile> = []

      // One look, never two at once: a failed one is skipped and changes nothing.
      const look = Effect.fnUntraced(function* (before: Seen | undefined) {
        const now = Date.now()
        const looked = yield* Effect.tryPromise(() => read(now)).pipe(Effect.option)
        if (Option.isNone(looked)) return before
        // A list that fails for a moment keeps the last one: without it every agent would change its id and be told again.
        if (options.terminals) tiles = yield* options.terminals.pipe(Effect.orElseSucceed(() => tiles))
        const waiting = (id: string) => before?.get(id)?.state === "needs-you"
        const waiters = gather(looked.value, tiles, waiting)
        const change = changes(before, waiters)
        const told = change.asked.filter((waiter) => !seenNow(waiter))
        // The agents of the last look that were told of as a terminal, or instead of it.
        const within = new Map(
          Array.from(before?.values() ?? []).flatMap((was) =>
            was.state === "needs-you" && was.agent ? [[was.agent.id, was.agent.reason]] : [],
          ),
        )
        const again = (waiter: Waiter) =>
          "tile" in waiter ? waiting(waiter.id) : within.has(waiter.id) && within.get(waiter.id) === waiter.reason
        yield* Effect.forEach(told, (waiter) => sender.send({ ...notification(waiter), again: again(waiter) }), {
          discard: true,
        })
        const asking = waiters
          .filter((waiter) => waiter.state === "needs-you")
          .flatMap((waiter) => ("tile" in waiter && waiter.agent ? [waiter.id, waiter.agent.id] : [waiter.id]))
        yield* Effect.forEach(change.settled, (id) => sender.clear([id], now, asking), { discard: true })
        // One not told, because a phone has it open, is not remembered as told: it is once the phone has let go.
        const kept = new Map<string, Was>(waiters.map((waiter) => [waiter.id, waiter]))
        for (const { id } of change.asked.filter(seenNow)) {
          const was = before?.get(id)
          if (was) kept.set(id, was)
          else kept.delete(id)
        }
        if (before === undefined || told.length > 0 || change.settled.length > 0)
          yield* kv.set(
            WAITING,
            Object.fromEntries(
              Array.from(kept).flatMap(([id, item]) => (item.state === "needs-you" ? [[id, item.reason ?? ""]] : [])),
            ),
          )
        return kept
      })

      yield* Effect.gen(function* () {
        const kept = Option.getOrUndefined(decodeWaiting(yield* kv.get(WAITING)))
        let before: Seen | undefined =
          kept &&
          new Map(
            Object.entries(kept).map(([id, reason]) => [
              id,
              { state: "needs-you" as const, reason: reason || undefined },
            ]),
          )
        // With no phone there is nobody to tell, so the tool folders are not read at all. A phone that signs up later
        // is told what waits by then.
        const turn = Effect.gen(function* () {
          before = (yield* list.hasDevices()) ? yield* look(before) : new Map()
        })
        while (true) {
          // A failed turn (the database for a moment) is said and skipped: the next one comes all the same.
          yield* turn.pipe(Effect.catchDefect((defect) => Effect.logWarning("waiting agents not told", { defect })))
          yield* Effect.sleep(every)
        }
      }).pipe(Effect.forkScoped({ startImmediately: true }))
    }),
  )

export const node = makeGlobalNode({
  name: "push-agents",
  layer: Layer.unwrap(
    Effect.map(TerminalService.Service, (terminals) =>
      layer({ terminals: terminals.list().pipe(Effect.map((list) => list.terminals)) }),
    ),
  ),
  deps: [PushList.node, PushSender.node, KV.node, TerminalService.node],
})
