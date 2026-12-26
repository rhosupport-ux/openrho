import type { ExperimentalTerminalsListOutput, ExperimentalTerminalsNamesOutput } from "@openrho/client/promise"
import type { LiveAgent, LivePlan } from "@/openrho/live-agents-model"
import { getFilename } from "@openrho/util/path"
import { planLine } from "@/openrho/live-agents-model"

export type Tile = ExperimentalTerminalsListOutput["terminals"][number]

/**
 * `idle`: a saved name that nothing runs for now; opening it starts it.
 * `away`: its computer does not answer, so this is what it last had. Nobody knows whether it still waits.
 */
export type Entry = {
  readonly key: string
  readonly server: string
  readonly tile: Tile
  readonly idle?: true
  readonly away?: true
}

type Named = ExperimentalTerminalsNamesOutput[number]

export const COUNTS = [1, 2, 3, 4, 6] as const

export type Count = (typeof COUNTS)[number]

export const entryKey = (server: string, tile: Pick<Tile, "key">) => `${server}\0${tile.key}`

/** The terminals of one computer: what runs, and each saved name that nothing runs for. */
export function entriesOf(server: string, tiles: readonly Tile[], names: readonly Named[], away = false): Entry[] {
  const running = new Set(tiles.map((tile) => tile.name))
  const gone = away && { away: true as const }

  return [
    ...tiles.map((tile): Entry => ({ key: entryKey(server, tile), server, tile, ...gone })),
    ...names.flatMap(({ name, target, last }): Entry[] => {
      if (running.has(name)) return []

      const tile: Tile = {
        ...{
          key: `name:${name}`,
          name,
          title: name,
          program: target.host ?? target.command ?? target.tmux?.session ?? "",
        },
        ...{ folder: target.cwd ?? "", state: last?.state ?? "done", stateAt: last?.at ?? 0, lines: last?.lines ?? [] },
        ...{ cols: 80, rows: 24, phones: [] },
      }

      return [{ key: entryKey(server, tile), server, tile, idle: true, ...gone }]
    }),
  ]
}

/** Another machine as it is typed, or pasted with the ssh command that opens it; anything else as it came. */
export function hostOf(text: string) {
  const typed = text.trim()
  const [, host, after] = /^(?:ssh\s+)?([^\s-]\S*)(?:\s+-p\s*(\d+))?$/.exec(typed) ?? []
  const [, before, late] = /^ssh\s+-p\s*(\d+)\s+([^\s-]\S*)$/.exec(typed) ?? []
  const [machine, port] = [host ?? late, after ?? before]

  if (!machine || (port && machine.includes(":"))) return typed

  return port ? `${machine}:${port}` : machine
}

/**
 * What a short name is saved for: this very window, with the command and the folder that its name before could start.
 * Undefined when another terminal has that name.
 */
export function naming(tile: Tile | undefined, names: readonly Named[], name: string): Named["target"] | undefined {
  if (name !== tile?.name && names.some((named) => named.name === name)) return undefined
  if (!tile?.tmux) return {}
  const before = names.find((named) => named.name === tile.name)?.target

  return {
    tmux: { session: tile.tmux.session, window: tile.key.slice(tile.key.lastIndexOf(":") + 1) },
    ...(before && { command: before.command, cwd: before.cwd }),
  }
}

/** Saves a new name and opens it. When it does not open the name is free again, for the next try and in the list. */
export async function openNamed<Opened>(
  api: {
    readonly name: {
      readonly set: (input: { name: string } & Named["target"]) => Promise<unknown>
      readonly remove: (input: { name: string }) => Promise<unknown>
    }
    readonly open: (input: { name: string }) => Promise<Opened>
  },
  name: string,
  target: Named["target"],
) {
  await api.name.set({ name, ...target })
  return api.open({ name }).catch(async (error: unknown) => {
    await api.name.remove({ name }).catch(() => undefined)
    throw error
  })
}

/** ssh's own words when a machine it knows shows another fingerprint. It has not gone in, and there is no way on. */
export const strangeHost = (tile: Tile) => tile.lines.some((line) => /^Host key for .+ has changed/.test(line))

/** What a person calls it: their own name, else the tmux window, else what the program says. */
export const title = (tile: Tile) =>
  tile.name ?? (tile.tmux ? `${tile.tmux.session}: ${tile.tmux.window || tile.tmux.index}` : tile.title || tile.program)

const RANK = { needs_you: 0, working: 1, quiet: 2, done: 3, stopped: 4 } as const

/** Named ones first, each group by name. Never by state: a list that jumps about cannot be learned. */
export const sorted = (entries: readonly Entry[]) =>
  entries.toSorted(
    (a, b) =>
      Number(!a.tile.name) - Number(!b.tile.name) ||
      title(a.tile).localeCompare(title(b.tile), "en", { numeric: true }),
  )

/** Every word must be somewhere in its name, session or program, or in the name of its folder: whole paths match anything. */
export function found(entries: readonly Entry[], text: string) {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean)

  return entries.filter(({ tile }) => {
    const all = [title(tile), tile.tmux?.session, tile.tmux?.window, tile.title, tile.program, getFilename(tile.folder)]
      .join("\n")
      .toLowerCase()

    return words.every((word) => all.includes(word))
  })
}

/** It asks for the person, and its computer is there to say so. */
export const waits = (entry: Entry) => entry.tile.state === "needs_you" && !entry.away

/**
 * The terminal the jump key goes to: who waits longest, then the next one, so pressing it again walks through all that
 * wait. Undefined when none waits, or only the one that has the keys.
 */
export function nextWaiting(entries: readonly Entry[], current?: string) {
  const waiting = entries
    .filter(waits)
    .toSorted((a, b) => a.tile.stateAt - b.tile.stateAt || a.key.localeCompare(b.key))

  const next = waiting[(waiting.findIndex((entry) => entry.key === current) + 1) % Math.max(1, waiting.length)]

  return next?.key === current ? undefined : next
}

/** Which terminal stands in which place. An empty place is undefined, and no terminal stands in two. */
export type Places = readonly (string | undefined)[]

export const seen = (places: Places, count: Count): Places => Array.from({ length: count }, (_, at) => places[at])

/** Puts a terminal in a place. One that is on the screen already is not moved: it only gets the keys. */
export function put(places: Places, count: Count, key: string, focused: number) {
  const shown = seen(places, count)
  const there = shown.indexOf(key)

  if (there !== -1) return { places, focused: there }
  // The first free place, unless the person chose one that is free.
  const free = shown[focused] === undefined ? focused : shown.indexOf(undefined)
  const at = free === -1 ? focused : free

  return {
    places: Array.from({ length: Math.max(places.length, count) }, (_, index) =>
      index === at ? key : places[index] === key ? undefined : places[index],
    ),
    focused: at,
  }
}

/** With nothing chosen yet: who needs the person, then who works, as many as fit. */
export const first = (entries: readonly Entry[], count: Count): Places =>
  entries
    .filter((entry) => !entry.idle && !entry.away)
    .toSorted((a, b) => RANK[a.tile.state] - RANK[b.tile.state] || b.tile.stateAt - a.tile.stateAt)
    .slice(0, count)
    .map((entry) => entry.key)

/** A place whose terminal is no longer there is free, once its computer has really answered. */
export const kept = (places: Places, entries: readonly Entry[], answered: ReadonlySet<string>): Places =>
  places.map((key) =>
    key === undefined || !answered.has(key.slice(0, key.indexOf("\0"))) || entries.some((entry) => entry.key === key)
      ? key
      : undefined,
  )

/** What is left on the plan of the program in this terminal; undefined for any other program. */
export function planOf(tile: Tile, plans: readonly LivePlan[], now: number): LivePlan | undefined {
  const harness = (["claude", "codex", "kimi", "grok"] satisfies LiveAgent["harness"][]).find(
    (name) => tile.program.toLowerCase().split(/[\\/ ]/)[0] === name || tile.program.toLowerCase().endsWith(`/${name}`),
  )

  return (
    harness &&
    planLine(
      plans.filter((plan) => plan.harness === harness),
      now,
    )
  )
}
