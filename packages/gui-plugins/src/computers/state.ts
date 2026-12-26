import { Schema } from "effect"

/** Why a computer cannot be reached right now. */
export const Away = Schema.Literals(["closed", "switched_off", "lost"])

export type Away = typeof Away.Type

/** One of the account's other computers, as the local engine lists it. */
export const Computer = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  os: Schema.optional(Schema.String),
  version: Schema.optional(Schema.String),
  lastSeenAt: Schema.optional(Schema.String),
  online: Schema.Boolean,
  away: Schema.optional(Away),
})

export type Computer = typeof Computer.Type

/** The list answer the local engine gives; `null` (signed out) is read before decoding. */
export const Computers = Schema.Struct({ computers: Schema.Array(Computer) })

export type Computers = typeof Computers.Type

/** What this window knows of the account's other computers. */
export type ComputersState = {
  /** The last good list, or the list the last window stored; every good answer replaces it whole. */
  readonly computers: readonly Computer[]
  /** Whether the list is from this window: until it is, every computer shows as stopped. */
  readonly reachable: boolean
}

export type ComputersEvent =
  | { readonly type: "answered"; readonly computers: readonly Computer[] }
  | { readonly type: "signed-out" }
  | { readonly type: "failed" }

/** What a stored list shows before this window has asked: stopped, because nothing here has reached it yet. */
export function initialComputers(computers: readonly Computer[]): ComputersState {
  return { computers, reachable: false }
}

export function transitionComputers(state: ComputersState, event: ComputersEvent): ComputersState {
  if (event.type === "answered") {
    // The list is asked on every focus and every ten seconds; the same answer must not write the window's store again.
    if (state.reachable && sameComputers(state.computers, event.computers)) return state

    return { computers: event.computers, reachable: true }
  }

  if (event.type === "signed-out") {
    if (state.computers.length === 0 && state.reachable) return state

    return { computers: [], reachable: true }
  }

  // A failed read keeps the last list, as stopped; it removes nothing.
  if (!state.reachable) return state

  return { computers: state.computers, reachable: false }
}

function sameComputers(a: readonly Computer[], b: readonly Computer[]) {
  return (
    a.length === b.length &&
    a.every((computer, index) => {
      const other = b[index]!

      return (
        computer.id === other.id &&
        computer.name === other.name &&
        computer.online === other.online &&
        computer.os === other.os &&
        computer.version === other.version &&
        computer.lastSeenAt === other.lastSeenAt &&
        computer.away === other.away
      )
    })
  )
}

/** One computer as the app's server list shows it. */
export type ComputerEntry = {
  readonly id: string
  readonly name: string
  readonly state: "ready" | "stopped"
  /** Why it cannot be reached; undefined only when it is ready. */
  readonly away?: Away
  /** Its address on the local engine, once the app's own server is known. */
  readonly url?: string
}

/** The address a computer's server answers on: the local engine, which adds its password by itself. */
export function computerAddress(base: string, id: string) {
  return `${base.replace(/\/+$/, "")}/api/experimental/rhobear/computers/${encodeURIComponent(id)}/c`
}

/**
 * Every known computer: ready only when this window's last good answer said it is online and the local engine's
 * address is known. A computer that cannot be reached says why; one this window has not reached yet says it has no
 * connection.
 */
export function selectComputers(state: ComputersState, base: string | undefined): readonly ComputerEntry[] {
  return state.computers.map((computer) => {
    const ready = state.reachable && computer.online && !!base

    const away = ready ? undefined : state.reachable && !computer.online && computer.away ? computer.away : "lost"

    return {
      id: computer.id,
      name: computer.name,
      state: ready ? "ready" : "stopped",
      away,
      url: base ? computerAddress(base, computer.id) : undefined,
    }
  })
}

/**
 * The `Server` source the window contributes. Ready from the first render, so start-up never waits for the account's
 * answer; the stored list shows as stopped until this window's first good answer arrives.
 */
export function computersSource(state: ComputersState, base: string | undefined) {
  return { ready: true as const, order: 3, entries: selectComputers(state, base) }
}
