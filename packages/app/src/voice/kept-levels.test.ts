import { beforeEach, expect, test } from "bun:test"
import type { SessionInfo } from "@openrho/client/promise"
import type { ServerCtx } from "@/runtime/server/runtime"
import { giveAllBack, keepLevel } from "./kept-levels"

const high = { providerID: "stand", id: "in", variant: "high" }

const low = { ...high, variant: "low" }

/** A computer whose chats have these models; one without is out of reach. */
function computer(chats: Record<string, SessionInfo["model"] | undefined>) {
  const switched: string[] = []

  const session = {
    get: async ({ sessionID }: { sessionID: string }) => {
      if (!chats[sessionID]) throw new Error("no connection")

      return { model: chats[sessionID] }
    },
    switchModel: async ({ sessionID, model }: { sessionID: string; model: { variant?: string } }) =>
      void switched.push(`${sessionID}:${model.variant}`),
  }

  // SAFETY: only these two calls are made.
  return { switched, ctx: { sdk: { api: { session } } } as unknown as ServerCtx }
}

beforeEach(() => localStorage.clear())

test("a talk that was cut off gives each chat its own level back at the next start, once", async () => {
  await keepLevel(localStorage, "here", "ses_main", { model: high, level: "low" })
  await keepLevel(localStorage, "there", "ses_other", { model: high, level: "low" })
  const here = computer({ ses_main: low })
  await giveAllBack(localStorage, here.ctx, "here")
  await giveAllBack(localStorage, here.ctx, "here")
  expect(here.switched).toEqual(["ses_main:high"])

  const there = computer({ ses_other: low })
  await giveAllBack(localStorage, there.ctx, "there")
  expect(there.switched).toEqual(["ses_other:high"])
  expect(localStorage).toHaveLength(0)
})

test("a level the person chose since stays", async () => {
  await keepLevel(localStorage, "here", "ses_main", { model: high, level: "low" })
  const here = computer({ ses_main: { ...high, variant: "max" } })
  await giveAllBack(localStorage, here.ctx, "here")
  expect(here.switched).toEqual([])
  expect(localStorage).toHaveLength(0)
})

test("a computer out of reach gets it the next time; a talk that ended well leaves nothing", async () => {
  await keepLevel(localStorage, "here", "ses_main", { model: high, level: "low" })
  await giveAllBack(localStorage, computer({}).ctx, "here")
  const back = computer({ ses_main: low })
  await giveAllBack(localStorage, back.ctx, "here")
  expect(back.switched).toEqual(["ses_main:high"])

  await keepLevel(localStorage, "here", "ses_main", { model: high, level: "low" })
  await keepLevel(localStorage, "here", "ses_main", undefined)
  expect(localStorage).toHaveLength(0)
})

test("two chats that change at once are both noted, in a store that takes its time", async () => {
  const kept = new Map<string, string>()

  const slow = {
    getItem: async (key: string) => (await Bun.sleep(1), kept.get(key) ?? null),
    setItem: async (key: string, value: string) => (await Bun.sleep(1), void kept.set(key, value)),
    removeItem: async (key: string) => void kept.delete(key),
  }

  await Promise.all(["ses_a", "ses_b"].map((id) => keepLevel(slow, "here", id, { model: high, level: "low" })))
  const here = computer({ ses_a: low, ses_b: low })
  await giveAllBack(slow, here.ctx, "here")
  expect(here.switched.toSorted()).toEqual(["ses_a:high", "ses_b:high"])
  expect(kept.size).toBe(0)
})
