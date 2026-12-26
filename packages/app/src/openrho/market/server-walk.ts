/**
 * What Marketplace > Servers shows above the shop: the account's latest server order and its servers, decided
 * without a window so every state can be tested. The cloud's own words are kept; nothing here names a state the
 * cloud did not name, invents a time or a percentage, or reads the order's checkout address.
 */

/** One step of an order, as the cloud tells it: done, the one now, or still to come. */
export type WalkStep = { readonly id: string; readonly label: string; readonly state: "done" | "current" | "todo" }

/** A rented server: today's row from /v1/spaces, with what /v1/servers adds by id. */
export type WalkServer = {
  readonly id: string
  readonly tier: string
  readonly status: string
  readonly createdAt?: string
  readonly name?: string
  readonly sizeGb?: number
  readonly place?: string
  readonly address?: string
  readonly monthlyUsd?: number
  readonly nextBillAt?: string
  readonly endsAt?: string
}

/** The account's latest server order. The status is the cloud's own word, kept even when this app is older. */
export type WalkOrder = {
  readonly status: string
  readonly plan?: string
  readonly step?: string
  readonly steps: readonly WalkStep[]
  readonly note?: string
  readonly serverId?: string
  readonly updatedAt?: string
}

/**
 * One of the account's computers as this window lists it; a server's own computer is keyed computers:<id>. `folder`
 * is one that computer has opened: it serves no other through the account, its home folder included.
 */
export type WalkComputer = { readonly key: string; readonly name?: string; readonly folder?: string }

export type ServerWalk =
  | { readonly kind: "none" }
  | { readonly kind: "closed" }
  | { readonly kind: "awaiting_payment" }
  | { readonly kind: "setting_up"; readonly steps: readonly WalkStep[]; readonly note?: string }
  | {
      readonly kind: "ready"
      readonly id: string
      readonly name?: string
      readonly sizeGb?: number
      readonly place?: string
      readonly address?: string
      readonly monthlyUsd?: number
      readonly nextBillAt?: string
      /** The app's key for the server's own computer, only while it is listed under the server's own name. */
      readonly openHere?: string
    }
  | { readonly kind: "refunded"; readonly note?: string }
  | { readonly kind: "ended"; readonly note?: string }
  | { readonly kind: "stopped"; readonly note?: string }
  | { readonly kind: "failed"; readonly note?: string }
  | { readonly kind: "broken" }
  | { readonly kind: "ending"; readonly endsAt?: string; readonly note?: string }
  | { readonly kind: "other"; readonly note: string }

/** What the walk draws, once there is something to draw. */
export type ShownServerWalk = Exclude<ServerWalk, { kind: "none" } | { kind: "closed" }>

type SettingUpWalk = { kind: "setting_up"; steps: readonly WalkStep[]; note?: string }

type RefundedWalk = { kind: "refunded"; note?: string }

type EndedWalk = { kind: "ended"; note?: string }

type StoppedWalk = { kind: "stopped"; note?: string }

type FailedWalk = { kind: "failed"; note?: string }

type EndingWalk = { kind: "ending"; endsAt?: string; note?: string }

type ReadyWalk = {
  kind: "ready"
  id: string
  name?: string
  sizeGb?: number
  place?: string
  address?: string
  monthlyUsd?: number
  nextBillAt?: string
  openHere?: string
}

export type ServerWalkInput = {
  /** Undefined while the order is on its way, signed out, or unreadable; "none" is no order. */
  readonly order?: WalkOrder
  readonly servers: readonly WalkServer[]
  /** The server whose row the person pressed. Its page opens even when the walk was closed. */
  readonly picked?: string
  /** The person closed the walk, or it already opened itself once for a ready server. */
  readonly closed: boolean
  /** This is the first ready server on this computer, so the walk opens itself once. */
  readonly first: boolean
  readonly computers: readonly WalkComputer[]
}

const READY = new Set(["running", "ready", "active"])

/** Whether the cloud says this server is running. */
export const isReadyServer = (server: { readonly status: string }) => READY.has(server.status)

const POLLING = new Set(["paid", "setting_up", "waiting_for_machine"])

/** The page asks the cloud again every 15 seconds only while the order is being set up. */
export const polling = (status: string | undefined) => status !== undefined && POLLING.has(status)

const WAITING = new Set(["awaiting_payment", "paid", "setting_up", "waiting_for_machine"])

/** Whether there is an order to look at again when the window comes back to the front. */
export const waiting = (status: string | undefined) => status !== undefined && WAITING.has(status)

/** Whether the order is ready and the list does not have its server yet, so there is something to look again for. */
export const unlisted = (order: WalkOrder | undefined, servers: readonly WalkServer[]) =>
  order?.status === "ready" && !!order.serverId && !servers.some((server) => server.id === order.serverId)

/** Whether the page looks again now: only while the window is seen and there is something to wait for. */
export const lookAgain = (visible: boolean, somethingToWaitFor: boolean) => visible && somethingToWaitFor

export type WalkTag = { readonly key: string; readonly tone?: "green" | "amber" | "red" | "blue" | "violet" }

/** A server row's state in words. A state the cloud did not name gets no word at all. */
export function serverTag(status: string): WalkTag | undefined {
  if (READY.has(status)) return { key: "openrho.status.on", tone: "green" }

  if (status === "setting_up" || status === "provisioning") return { key: "openrho.status.settingUp", tone: "amber" }

  if (status === "failed") return { key: "openrho.status.failed", tone: "red" }

  if (status === "cancelled_at_period_end") return { key: "openrho.servers.walk.status.ending", tone: "amber" }

  if (status === "stopped") return { key: "openrho.status.off" }

  return undefined
}

export function serverWalk(input: ServerWalkInput): ServerWalk {
  const order = input.order?.status === "none" ? undefined : input.order
  const picked = input.picked ? input.servers.find((server) => server.id === input.picked) : undefined
  // Only an order that is still being carried out tells a pressed row its steps or note; a ready order's note is about
  // the setup, not about a server that was stopped since.
  const detail = order && order.status !== "ready" && order.status !== "awaiting_payment" ? order : undefined

  // A pressed row always opens its own page, even after the walk was closed.
  if (picked) {
    const view = serverView(picked, detail?.serverId === picked.id ? detail : undefined, input.computers)

    // The order names its server only once it is ready, so while one is being built this may be it.
    return view.kind === "failed" && !polling(order?.status) ? { kind: "broken" } : view
  }

  if (input.closed) return { kind: "closed" }

  if (order) {
    const view = orderView(order, input.servers, input.computers)

    // A ready server opens the walk once, the first time; after that its row opens it.
    if (view.kind === "ready" && !input.first) return { kind: "closed" }

    return view
  }

  const ready = input.servers.find(isReadyServer)

  if (input.first && ready) return readyView(ready, input.computers)

  return { kind: "none" }
}

/** Whether the walk has something to draw. */
export const shownWalk = (walk: ServerWalk): walk is ShownServerWalk => walk.kind !== "none" && walk.kind !== "closed"

function orderView(order: WalkOrder, servers: readonly WalkServer[], computers: readonly WalkComputer[]): ServerWalk {
  switch (order.status) {
    case "awaiting_payment":
      return { kind: "awaiting_payment" }

    case "paid":
    case "setting_up":
    case "waiting_for_machine": {
      // The server itself can have failed or stopped while the order still says it is being set up.
      const server = order.serverId ? servers.find((item) => item.id === order.serverId) : undefined
      const problem = server ? problemView(server, order.note) : undefined

      if (problem) return problem

      const view: SettingUpWalk = {
        kind: "setting_up",
        steps: order.steps,
      }

      if (order.note) view.note = order.note

      return view
    }

    case "ready": {
      // The order names its server; only an order without one falls back to any running server.
      const server = order.serverId ? servers.find((item) => item.id === order.serverId) : servers.find(isReadyServer)

      // The order can say ready a moment before /v1/servers lists it: the page still says so, with no details invented.
      if (!server) return { kind: "ready", id: order.serverId ?? "" }

      // It ran, so nobody is still setting it up.
      if (server.status === "failed") return { kind: "broken" }

      // The list knows better than the order whether the machine answers yet.
      if (server.status === "setting_up" || server.status === "provisioning") return { kind: "setting_up", steps: [] }

      // A server stopped since the order was fulfilled is not still "ready"; the order's note is about the setup, not
      // about what happened to it after.
      return problemView(server, undefined) ?? readyView(server, computers)
    }

    case "refunded": {
      const view: RefundedWalk = { kind: "refunded" }

      if (order.note) view.note = order.note

      return view
    }

    case "ended": {
      const view: EndedWalk = { kind: "ended" }

      if (order.note) view.note = order.note

      return view
    }

    default:
      // A status this app does not know: the cloud's note, or nothing. Never a word of ours for it.
      return order.note ? { kind: "other", note: order.note } : { kind: "none" }
  }
}

/** A pressed row's own page: the server's state now, with the order's steps and note when they are about it. */
function serverView(server: WalkServer, order: WalkOrder | undefined, computers: readonly WalkComputer[]): ServerWalk {
  // A refunded or ended order is the last word about its server, whatever the server list still says.
  if (order?.status === "refunded") {
    const view: RefundedWalk = { kind: "refunded" }

    if (order.note) view.note = order.note

    return view
  }

  if (order?.status === "ended") {
    const view: EndedWalk = { kind: "ended" }

    if (order.note) view.note = order.note

    return view
  }

  // A failed, stopped or ending server is the current truth, even while the order says it is still setting up.
  const problem = problemView(server, order?.note)

  if (problem) return problem

  // A server whose disk is up is not ready until the order says the setup is done.
  if (order?.status === "paid" || order?.status === "setting_up" || order?.status === "waiting_for_machine") {
    const view: SettingUpWalk = { kind: "setting_up", steps: order.steps }

    if (order.note) view.note = order.note

    return view
  }

  if (isReadyServer(server)) return readyView(server, computers)

  if (server.status === "setting_up" || server.status === "provisioning") {
    const view: SettingUpWalk = {
      kind: "setting_up",
      steps: order?.steps ?? [],
    }

    if (order?.note) view.note = order.note

    return view
  }

  // A state the cloud did not name: its note, or nothing.
  return order?.note ? { kind: "other", note: order.note } : { kind: "none" }
}

/** A server the cloud says failed, stopped, or is ending, in the walk's words, with the order's note when it has one. */
function problemView(server: WalkServer, note: string | undefined): ServerWalk | undefined {
  if (server.status === "failed") {
    const view: FailedWalk = { kind: "failed" }

    if (note) view.note = note

    return view
  }

  if (server.status === "stopped") {
    const view: StoppedWalk = { kind: "stopped" }

    if (note) view.note = note

    return view
  }

  if (server.status === "cancelled_at_period_end") {
    const view: EndingWalk = { kind: "ending" }

    if (server.endsAt) view.endsAt = server.endsAt

    if (note) view.note = note

    return view
  }

  return undefined
}

function readyView(server: WalkServer, computers: readonly WalkComputer[]): ServerWalk {
  const own = "rhobear-own-space-" + server.id.slice(0, 8)

  const computer = computers.find((item) => item.key.startsWith("computers:") && item.name === own)

  const view: ReadyWalk = { kind: "ready", id: server.id }

  if (server.name) view.name = server.name

  if (server.sizeGb !== undefined) view.sizeGb = server.sizeGb

  if (server.place) view.place = server.place

  if (server.address) view.address = server.address

  if (server.monthlyUsd !== undefined) view.monthlyUsd = server.monthlyUsd

  if (server.nextBillAt) view.nextBillAt = server.nextBillAt

  if (computer?.folder) view.openHere = computer.key

  return view
}
