import { expect, test } from "bun:test"
import { below, byComputer, families, messageFrom, startedBy, isSideChat } from "./chat-family"

const shown = (list: { id: string; by?: string }[]) =>
  families(list, (entry) => entry).map((row) => (row.inside ? `- ${row.entry.id}` : row.entry.id))

test("a chat another one opened stands below it", () => {
  expect(
    shown([{ id: "page", by: "trinity" }, { id: "shop" }, { id: "trinity" }, { id: "logo", by: "trinity" }]),
  ).toEqual(["shop", "trinity", "- page", "- logo"])
})

test("one opened by an opened one stands in the same family", () => {
  expect(shown([{ id: "c", by: "b" }, { id: "b", by: "a" }, { id: "a" }])).toEqual(["a", "- c", "- b"])
})

test("a chat whose opener is gone stands for itself, and a circle loses nobody", () => {
  expect(shown([{ id: "page", by: "gone" }, { id: "shop" }])).toEqual(["page", "shop"])
  expect(
    shown([
      { id: "a", by: "b" },
      { id: "b", by: "a" },
    ])
      .map((row) => row.replace("- ", ""))
      .toSorted(),
  ).toEqual(["a", "b"])
})

test("reads only what the engine wrote", () => {
  expect(messageFrom({ "openrho/from": { sessionID: "ses_1", title: "Trinity" } })).toEqual({
    sessionID: "ses_1",
    title: "Trinity",
  })
  expect(messageFrom({ "openrho/from": "ses_1" })).toBeUndefined()
  expect(startedBy(undefined)).toBeUndefined()
})

test("the chats below one that goes: also those that were opened by them, never the chat itself", () => {
  const list = [{ id: "c", by: "b" }, { id: "b", by: "a" }, { id: "a", by: "c" }, { id: "x" }, { id: "y", by: "x" }]

  const ids = (...chosen: string[]) =>
    below(
      list,
      list.filter((entry) => chosen.includes(entry.id)),
      (entry) => entry,
    ).map((entry) => entry.id)

  expect(ids("a")).toEqual(["c", "b"])
  expect(ids("a", "b", "x")).toEqual(["c", "y"])
  expect(ids("y")).toEqual([])
})

type Placed = { key: string; inside: boolean; computer: string }

const sections = (rows: Placed[], computers: { key: string; name: string }[]) =>
  byComputer(rows, (row) => row, computers)

test("chats group by computer, and a family stays whole under its parent's computer", () => {
  const rows: Placed[] = [
    { key: "trinity", inside: false, computer: "here" },
    { key: "page", inside: true, computer: "yoder" },
    { key: "shop", inside: false, computer: "yoder" },
    { key: "logo", inside: true, computer: "yoder" },
  ]

  expect(
    sections(rows, [
      { key: "here", name: "This computer" },
      { key: "yoder", name: "Yoder" },
    ]),
  ).toEqual([
    { key: "here", name: "This computer", keys: ["trinity", "page"] },
    { key: "yoder", name: "Yoder", keys: ["shop", "logo"] },
  ])
})

test("headings keep the computers' steady order, not the order their chats came in", () => {
  const rows: Placed[] = [
    { key: "b", inside: false, computer: "yoder" },
    { key: "a", inside: false, computer: "here" },
  ]

  expect(
    sections(rows, [
      { key: "here", name: "This computer" },
      { key: "yoder", name: "Yoder" },
    ]).map((section) => section.name),
  ).toEqual(["This computer", "Yoder"])
})

test("a chat on a computer no longer listed keeps its own heading, after the others", () => {
  const rows: Placed[] = [
    { key: "a", inside: false, computer: "here" },
    { key: "z", inside: false, computer: "gone" },
  ]

  expect(sections(rows, [{ key: "here", name: "This computer" }])).toEqual([
    { key: "here", name: "This computer", keys: ["a"] },
    { key: "gone", name: "gone", keys: ["z"] },
  ])
})

test("the side chat of a talk is known by what it stands beside, not by who opened it", () => {
  const main = { sessionID: "ses_main", title: "The order button" }
  expect(isSideChat({ "openrho/startedBy": main, "openrho/beside": main })).toBe(true)
  expect(isSideChat({ "openrho/startedBy": main })).toBe(false)
  expect(isSideChat(undefined)).toBe(false)
})
