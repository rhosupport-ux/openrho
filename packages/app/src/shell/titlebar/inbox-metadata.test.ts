import { expect, test } from "bun:test"
import type { SessionInfo } from "@openrho/client/promise"
import { updateInboxMetadata } from "./inbox-metadata"

// SAFETY: only the id and the metadata are read here.
const chat = (id: string, metadata?: object) => ({ id, metadata }) as unknown as SessionInfo

test("a card taken down in a chat that is not open leaves the list", () => {
  const list = [chat("a", { forYou: { id: "1" }, keep: true }), chat("b")]
  const next = updateInboxMetadata(list, "a", { keep: true })

  expect(next.load).toBe(false)
  expect(next.list?.map((session) => session.metadata)).toEqual([{ keep: true }, undefined])
  expect(next.list?.[1]).toBe(list[1])
})

test("a card put up in a chat that is not open enters the list", () => {
  const next = updateInboxMetadata([chat("a")], "a", { forYou: { id: "2" } })

  expect(next.list?.[0]?.metadata).toEqual({ forYou: { id: "2" } })
})

test("a chat outside the list is loaded only when it holds a card", () => {
  const list = [chat("a")]

  expect(updateInboxMetadata(list, "old", { forYou: { id: "3" } })).toEqual({ list, load: true })
  expect(updateInboxMetadata(list, "old", { other: 1 })).toEqual({ list, load: false })
  expect(updateInboxMetadata(undefined, "old", {})).toEqual({ list: undefined, load: false })
})
