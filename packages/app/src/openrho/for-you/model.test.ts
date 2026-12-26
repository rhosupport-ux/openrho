import { describe, expect, test } from "bun:test"
import type { JsonValue } from "@openrho/client/promise"
import { ForYou } from "@openrho/schema/for-you"
import { cards, ordered, rowCount, withCard, withoutCard, type Chat } from "./model"

const AT = 1_700_000_000_000

type CardJSON = {
  id: string
  sessionID: string
  time: number
  title: string
  asks: boolean
  text?: string
  choices?: { label: string; detail?: string }[]
}

const card = (input: {
  id: string
  sessionID: string
  title: string
  asks?: boolean
  time?: number
  choices?: { label: string; detail?: string }[]
  text?: string
}) => {
  const value: CardJSON = {
    id: input.id,
    sessionID: input.sessionID,
    time: input.time ?? AT,
    title: input.title,
    asks: input.asks ?? false,
  }

  if (input.text) value.text = input.text

  if (input.choices) value.choices = input.choices

  return value
}

const chat = (id: string, value?: JsonValue, archived = false): Chat => ({
  id,
  archived,
  metadata: value === undefined ? undefined : { [ForYou.metadataKey]: value },
})

const keys = (found: ReturnType<typeof cards>) => found.map((item) => item.card.title)

describe("the cards a window shows", () => {
  test("leaves out a card a fork inherited from its parent", () => {
    expect(cards([chat("ses_fork", card({ id: "call_1", sessionID: "ses_parent", title: "Mine" }))])).toEqual([])
  })

  test("leaves out a card on an archived chat", () => {
    expect(cards([chat("ses_1", card({ id: "call_1", sessionID: "ses_1", title: "Mine" }), true)])).toEqual([])
  })

  test("leaves out a card it cannot read, and keeps the ones it can", () => {
    const broken = [chat("ses_1", { id: "call_1" }), chat("ses_2", "words"), chat("ses_3", null)]

    expect(cards(broken)).toEqual([])
    expect(
      keys(
        cards([
          chat("ses_1", { id: "call_1" }),
          chat("ses_2", card({ id: "call_2", sessionID: "ses_2", title: "Whole" })),
        ]),
      ),
    ).toEqual(["Whole"])
  })

  test("puts the cards that ask first, then the newest first", () => {
    const found = cards([
      chat("ses_1", card({ id: "call_1", sessionID: "ses_1", title: "Older show", time: AT })),
      chat("ses_2", card({ id: "call_2", sessionID: "ses_2", title: "Newer show", time: AT + 2 })),
      chat("ses_3", card({ id: "call_3", sessionID: "ses_3", title: "Older ask", time: AT + 1, asks: true })),
      chat("ses_4", card({ id: "call_4", sessionID: "ses_4", title: "Newer ask", time: AT + 3, asks: true })),
    ])

    expect(keys(found)).toEqual(["Newer ask", "Older ask", "Newer show", "Older show"])
  })

  test("keeps one card for each chat", () => {
    const found = cards([
      chat("ses_1", card({ id: "call_1", sessionID: "ses_1", title: "First", time: AT + 1 })),
      chat("ses_1", card({ id: "call_2", sessionID: "ses_1", title: "Second", time: AT })),
    ])

    expect(found).toHaveLength(1)
    expect(found[0]?.card.title).toBe("First")
  })

  test("keeps the chat and the card together, under one key", () => {
    const found = cards([chat("ses_1", card({ id: "call_1", sessionID: "ses_1", title: "Mine" }))])

    expect(found[0]?.chat.id).toBe("ses_1")
    expect(found[0]?.key).toContain("ses_1")
    expect(found[0]?.key).toContain("call_1")
  })
})

describe("the row in the left bar", () => {
  test("is gone at zero", () => {
    expect(rowCount([])).toBe(0)
    expect(rowCount([chat("ses_1")])).toBe(0)
    expect(rowCount([chat("ses_fork", card({ id: "call_1", sessionID: "ses_parent", title: "Mine" }))])).toBe(0)
  })

  test("counts one for each card it can show", () => {
    expect(
      rowCount([
        chat("ses_1", card({ id: "call_1", sessionID: "ses_1", title: "One" })),
        chat("ses_2", card({ id: "call_2", sessionID: "ses_2", title: "Two" })),
      ]),
    ).toBe(2)
  })
})

describe("the order of the window", () => {
  const found = cards([
    chat("ses_1", card({ id: "call_1", sessionID: "ses_1", title: "First", time: AT + 2 })),
    chat("ses_2", card({ id: "call_2", sessionID: "ses_2", title: "Second", time: AT + 1 })),
    chat("ses_3", card({ id: "call_3", sessionID: "ses_3", title: "Third", time: AT })),
  ])

  test("puts a card put off at the end", () => {
    expect(keys(ordered(found, [found[0]!.key]))).toEqual(["Second", "Third", "First"])
  })

  test("puts it back where it was when the putting off is undone", () => {
    expect(keys(ordered(found, []))).toEqual(["First", "Second", "Third"])
  })

  test("forgets a card that is no longer there", () => {
    expect(keys(ordered(found, ["ses_gone\u0000call_gone"]))).toEqual(["First", "Second", "Third"])
  })
})

describe("Done", () => {
  const mine = card({ id: "call_1", sessionID: "ses_1", title: "Mine", asks: true })

  test("takes the card out and leaves every other key alone", () => {
    expect(withoutCard({ notification: { always: true }, [ForYou.metadataKey]: mine }, "call_1")).toEqual({
      notification: { always: true },
    })
  })

  test("leaves a newer card that replaced this one", () => {
    const newer = card({ id: "call_2", sessionID: "ses_1", title: "Newer" })

    expect(withoutCard({ [ForYou.metadataKey]: newer }, "call_1")).toEqual({ [ForYou.metadataKey]: newer })
  })

  test("writes an empty record when the card was the only key", () => {
    expect(withoutCard({ [ForYou.metadataKey]: mine }, "call_1")).toEqual({})
    expect(withoutCard(undefined, "call_1")).toEqual({})
  })
})

describe("Undo", () => {
  const mine = card({ id: "call_1", sessionID: "ses_1", title: "Mine", asks: true })
  const newer = card({ id: "call_2", sessionID: "ses_1", title: "Newer" })

  test("puts the card back into the record as it is now, and leaves every other key as it is now", () => {
    expect(
      withCard({ notification: { always: false }, other: 1 }, { notification: { always: true }, [ForYou.metadataKey]: mine }),
    ).toEqual({ notification: { always: false }, other: 1, [ForYou.metadataKey]: mine })
  })

  test("leaves a card the chat put up since, and writes nothing", () => {
    expect(withCard({ [ForYou.metadataKey]: newer }, { [ForYou.metadataKey]: mine })).toBeUndefined()
  })

  test("puts the card back into a record that holds nothing", () => {
    expect(withCard(undefined, { [ForYou.metadataKey]: mine })).toEqual({ [ForYou.metadataKey]: mine })
    expect(withCard({ other: 1 }, { [ForYou.metadataKey]: mine })).toEqual({ other: 1, [ForYou.metadataKey]: mine })
  })
})
