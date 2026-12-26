import { expect, test } from "bun:test"
import fs from "node:fs"
import path from "node:path"
import en from "@/runtime/i18n/en"
import {
  polling,
  serverTag,
  serverWalk,
  unlisted,
  lookAgain,
  waiting,
  type ServerWalkInput,
  type WalkOrder,
  type WalkServer,
} from "./server-walk"

const steps = [
  { id: "ordered", label: "Ordered", state: "done" as const },
  { id: "booting", label: "Booting", state: "current" as const },
  { id: "installing", label: "Installing OpenRho", state: "todo" as const },
  { id: "ready", label: "Ready", state: "todo" as const },
]

const order = (status: string, extra: Partial<WalkOrder> = {}): WalkOrder => ({ status, steps, ...extra })

const server = (extra: Partial<WalkServer> = {}): WalkServer => ({
  id: "sp-12345678-abcd",
  tier: "shell",
  status: "running",
  ...extra,
})

const base = { servers: [], computers: [], closed: false, first: false } satisfies ServerWalkInput

test("every order status shows what the cloud said, and nothing for a status it did not name", () => {
  expect(serverWalk({ ...base, order: order("awaiting_payment") })).toEqual({ kind: "awaiting_payment" })
  expect(serverWalk({ ...base, order: order("paid") })).toEqual({ kind: "setting_up", steps })
  expect(serverWalk({ ...base, order: order("setting_up", { note: "This can take a few minutes." }) })).toEqual({
    kind: "setting_up",
    steps,
    note: "This can take a few minutes.",
  })
  expect(serverWalk({ ...base, order: order("waiting_for_machine") })).toEqual({ kind: "setting_up", steps })
  // The server itself can fail while the order still says it is being set up.
  expect(
    serverWalk({
      ...base,
      servers: [server({ id: "sp-9", status: "failed" })],
      order: order("setting_up", { serverId: "sp-9", note: "The disk did not start." }),
    }),
  ).toEqual({ kind: "failed", note: "The disk did not start." })
  expect(serverWalk({ ...base, order: order("refunded", { note: "Your money is back." }) })).toEqual({
    kind: "refunded",
    note: "Your money is back.",
  })
  expect(serverWalk({ ...base, order: order("ended") })).toEqual({ kind: "ended" })
  expect(serverWalk({ ...base, order: order("some_new_state", { note: "The cloud says this." }) })).toEqual({
    kind: "other",
    note: "The cloud says this.",
  })
  expect(serverWalk({ ...base, order: order("some_new_state") })).toEqual({ kind: "none" })
  expect(serverWalk({ ...base, order: order("none") })).toEqual({ kind: "none" })
})

test("a ready order shows the server it names, each detail only when the cloud told it", () => {
  const ready = server({
    name: "Studio server",
    sizeGb: 8,
    place: "Helsinki, Finland",
    address: "203.0.113.7",
    monthlyUsd: 9,
    nextBillAt: "2027-01-01T00:00:00.000Z",
  })

  expect(serverWalk({ ...base, first: true, servers: [ready], order: order("ready", { serverId: ready.id }) })).toEqual(
    {
      kind: "ready",
      id: ready.id,
      name: "Studio server",
      sizeGb: 8,
      place: "Helsinki, Finland",
      address: "203.0.113.7",
      monthlyUsd: 9,
      nextBillAt: "2027-01-01T00:00:00.000Z",
    },
  )
  expect(
    serverWalk({ ...base, first: true, servers: [server()], order: order("ready", { serverId: "sp-12345678-abcd" }) }),
  ).toEqual({
    kind: "ready",
    id: "sp-12345678-abcd",
  })
  // Ready but the server list has not caught up: the order still has the page, with nothing invented.
  expect(serverWalk({ ...base, first: true, order: order("ready", { serverId: "sp-1" }) })).toEqual({
    kind: "ready",
    id: "sp-1",
  })
  // A server stopped since the order was fulfilled is not still "ready".
  expect(
    serverWalk({
      ...base,
      first: true,
      servers: [server({ id: "sp-10", status: "stopped" })],
      order: order("ready", { serverId: "sp-10" }),
    }),
  ).toEqual({ kind: "stopped" })
  // A different server that happens to be running is not the one the order made.
  expect(
    serverWalk({
      ...base,
      first: true,
      servers: [server({ id: "sp-other", name: "Another server" })],
      order: order("ready", { serverId: "sp-1" }),
    }),
  ).toEqual({ kind: "ready", id: "sp-1" })
})

test("the first ready server opens itself once; after that the walk stays closed until a row is pressed", () => {
  const ready = server({ id: "sp-abcdef12-3456" })
  expect(serverWalk({ ...base, first: true, servers: [ready] })).toMatchObject({ kind: "ready", id: ready.id })
  expect(serverWalk({ ...base, first: false, servers: [ready] })).toEqual({ kind: "none" })
  expect(
    serverWalk({ ...base, first: false, servers: [ready], order: order("ready", { serverId: ready.id }) }),
  ).toEqual({
    kind: "closed",
  })
  expect(serverWalk({ ...base, first: true, servers: [ready], closed: true })).toEqual({ kind: "closed" })
  expect(serverWalk({ ...base, first: true, servers: [ready], closed: true, picked: ready.id })).toMatchObject({
    kind: "ready",
    id: ready.id,
  })
})

test("a pressed row shows its server, whatever the order says", () => {
  const stopped = server({ id: "sp-1", status: "stopped", endsAt: "2027-01-01T00:00:00.000Z" })
  expect(serverWalk({ ...base, closed: true, servers: [stopped], picked: "sp-1" })).toEqual({ kind: "stopped" })
  // A ready order does not overrule a server that was stopped since, nor does its note come with it.
  expect(
    serverWalk({
      ...base,
      servers: [stopped],
      order: order("ready", { serverId: "sp-1", note: "Your server is ready." }),
      picked: "sp-1",
    }),
  ).toEqual({ kind: "stopped" })
  // Nobody is building this one: it ran, and does not any more.
  expect(serverWalk({ ...base, servers: [server({ id: "sp-2", status: "failed" })], picked: "sp-2" })).toEqual({
    kind: "broken",
  })
  expect(
    serverWalk({
      ...base,
      servers: [server({ id: "sp-3", status: "cancelled_at_period_end", endsAt: "2027-01-01T00:00:00.000Z" })],
      picked: "sp-3",
    }),
  ).toEqual({ kind: "ending", endsAt: "2027-01-01T00:00:00.000Z" })
  expect(serverWalk({ ...base, servers: [server({ id: "sp-4", status: "setting_up" })], picked: "sp-4" })).toEqual({
    kind: "setting_up",
    steps: [],
  })
  expect(
    serverWalk({
      ...base,
      servers: [server({ id: "sp-5", status: "setting_up" })],
      order: order("setting_up", { serverId: "sp-5", note: "Installing." }),
      picked: "sp-5",
    }),
  ).toEqual({ kind: "setting_up", steps, note: "Installing." })
  // A refunded order is the last word about its server, even while the server list still says it runs.
  expect(
    serverWalk({
      ...base,
      servers: [server({ id: "sp-6" })],
      order: order("refunded", { serverId: "sp-6", note: "Your money is back." }),
      picked: "sp-6",
    }),
  ).toEqual({ kind: "refunded", note: "Your money is back." })
  // A server whose disk is up is still being set up while the order says so.
  expect(
    serverWalk({
      ...base,
      servers: [server({ id: "sp-7" })],
      order: order("setting_up", { serverId: "sp-7" }),
      picked: "sp-7",
    }),
  ).toEqual({ kind: "setting_up", steps })
  expect(
    serverWalk({
      ...base,
      servers: [server({ id: "sp-8", status: "failed" })],
      order: order("setting_up", { serverId: "sp-8", note: "The disk did not start." }),
      picked: "sp-8",
    }),
  ).toEqual({ kind: "failed", note: "The disk did not start." })
})

test("a paid server the cloud still tries to build is not called over or free", () => {
  // The cloud says "failed" between two tries of a paid order: the plan runs on and its keeper keeps building. The
  // order names its server only once it is ready, so the pressed row has none of the order's own words.
  const walk = serverWalk({
    ...base,
    order: order("setting_up", {
      step: "ordered",
      note: "Setting up your server, usually about 10 minutes. We will email you when it is ready.",
    }),
    servers: [server({ id: "sp-1", status: "failed", monthlyUsd: 9 })],
    picked: "sp-1",
  })

  expect(walk).toEqual({ kind: "failed" })

  // What the panel shows when the walk has no note of the cloud's.
  const said = [en["openrho.servers.walk.failed"], en["openrho.servers.walk.failedText"]].join(" ")

  expect(said).not.toContain("Nothing more is charged")
  expect(said).not.toContain("could not be set up")
  expect(said).toContain("did not work yet")
  expect(said).toContain("keep trying")
})

test("a server that ran and then failed is not said to be on its way", () => {
  const failed = {
    ...base,
    first: true,
    servers: [server({ id: "sp-1", status: "failed" })],
    order: order("ready", { serverId: "sp-1" }),
  }

  expect(serverWalk(failed)).toEqual({ kind: "broken" })
  expect(serverWalk({ ...failed, picked: "sp-1" })).toEqual({ kind: "broken" })
  expect(en["openrho.servers.walk.brokenText"]).not.toContain("keep trying")
})

test("an order that is ready before its server is waits for the server", () => {
  const ready = order("ready", { serverId: "sp-1" })

  // The list says it is not ready yet: the page does not call it ready first.
  expect(
    serverWalk({ ...base, first: true, servers: [server({ id: "sp-1", status: "setting_up" })], order: ready }),
  ).toEqual({ kind: "setting_up", steps: [] })
  // The list does not have it: there is something to look again for.
  expect(unlisted(ready, [])).toBe(true)
  expect(unlisted(ready, [server({ id: "sp-1" })])).toBe(false)
  expect(unlisted(order("ready"), [])).toBe(false)
  expect(unlisted(order("ended", { serverId: "sp-1" }), [])).toBe(false)
  expect(unlisted(undefined, [])).toBe(false)
})

test("the Open It Here button only for the computer the app lists under the server's own name", () => {
  const ready = server({ id: "sp-12345678-abcd" })

  const computers = [
    { key: "computers:abc", name: "rhobear-own-space-sp-12345", folder: "/home/space/workspace" },
    { key: "computers:def", name: "rhobear-own-space-something" },
    { key: "https://other.example", name: "rhobear-own-space-sp-12345" },
  ]

  expect(serverWalk({ ...base, first: true, servers: [ready], computers })).toMatchObject({
    kind: "ready",
    openHere: "computers:abc",
  })
  expect(
    serverWalk({
      ...base,
      first: true,
      servers: [ready],
      computers: [{ key: "computers:def", name: "My renamed server" }],
    }),
  ).not.toHaveProperty("openHere")
})

test("the page asks again only while the cloud is still setting the order up", () => {
  expect(polling("paid")).toBe(true)
  expect(polling("setting_up")).toBe(true)
  expect(polling("waiting_for_machine")).toBe(true)
  expect(polling("awaiting_payment")).toBe(false)
  expect(polling("ready")).toBe(false)
  expect(polling("none")).toBe(false)
  expect(polling(undefined)).toBe(false)
  expect(waiting("awaiting_payment")).toBe(true)
  expect(waiting("paid")).toBe(true)
  expect(waiting("ready")).toBe(false)
  expect(waiting("refunded")).toBe(false)
  expect(waiting(undefined)).toBe(false)
  expect(lookAgain(true, true)).toBe(true)
  expect(lookAgain(false, true)).toBe(false)
  expect(lookAgain(true, false)).toBe(false)
  expect(lookAgain(false, false)).toBe(false)
})

test("a server row names its state, including the states /v1/servers adds", () => {
  expect(serverTag("running")).toEqual({ key: "openrho.status.on", tone: "green" })
  expect(serverTag("setting_up")).toEqual({ key: "openrho.status.settingUp", tone: "amber" })
  expect(serverTag("stopped")).toEqual({ key: "openrho.status.off" })
  expect(serverTag("failed")).toEqual({ key: "openrho.status.failed", tone: "red" })
  expect(serverTag("cancelled_at_period_end")).toEqual({ key: "openrho.servers.walk.status.ending", tone: "amber" })
  expect(serverTag("some_new_state")).toBeUndefined()
})

test("a server's computer that has no folder open yet offers no Open It Here", () => {
  // Over the account's door a computer serves only folders it has opened, its home folder never.
  const ready = { id: "sp-12345-more", tier: "own_space", status: "running" }
  const computers = [{ key: "computers:abc", name: "rhobear-own-space-sp-12345" }]

  expect(serverWalk({ ...base, first: true, servers: [ready], computers })).not.toHaveProperty("openHere")
})

test("a server's own page is the account page; an order that is not paid goes on in the shop", () => {
  // The account page shows a server once it is paid (line-server), so an unpaid order can only go on in the shop.
  const model = fs.readFileSync(path.join(import.meta.dir, "../model.ts"), "utf8")
  const page = fs.readFileSync(path.join(import.meta.dir, "servers.tsx"), "utf8")

  expect(model).toContain('export const ACCOUNT_URL = "https://api.rhobear.ai/account"')
  expect(page).toContain('platform.openExternal(view()?.kind === "awaiting_payment" ? SERVERS_URL : ACCOUNT_URL)')
  // That page has no button to start a server again.
  expect(en["openrho.servers.walk.stoppedText"]).not.toContain("on your server page")
})
