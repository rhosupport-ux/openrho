import { describe, expect, test } from "bun:test"
import { dict } from "@/runtime/i18n/en"
import { lines } from "./big"

// SAFETY: these tests read only the guard's own sentences from the English dictionary.
const t = (key: string, params: Record<string, string | number> = {}) =>
  (dict as Record<string, string>)[key].replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(params[name]))

const count = (key: string, value: number, params: Record<string, string | number> = {}) =>
  t(`${key}.${value === 1 ? "one" : "other"}`, { ...params, count: value })

// SAFETY: the card's words read only `t`, `number` and the names this test gives them.
const words = {
  t: Object.assign(t, { count }),
  number: (value: number) => new Intl.NumberFormat("en-US").format(value),
} as Parameters<typeof lines>[1]

const shown = (facts: Parameters<typeof lines>[0], extra: Partial<Parameters<typeof lines>[1]> = {}) =>
  lines(facts, { ...words, ...extra })

const find = (facts: Parameters<typeof lines>[0], extra: Partial<Parameters<typeof lines>[1]> = {}) =>
  Object.fromEntries(shown(facts, extra).map((line) => [line.name, line.text]))

describe("what a big job says", () => {
  test("how many helpers, and the model when the job names one", () => {
    expect(find({ helpers: 8, model: "rhobear/glm-5.3-flash" }, { model: "GLM 5.3 Flash" })).toMatchObject({
      Helpers: "8 helpers with GLM 5.3 Flash",
    })
    expect(find({ helpers: 1 })).toMatchObject({ Helpers: "1 helper" })
    expect(find({ loop: true })).toMatchObject({ Helpers: "As many helpers as it finds, in a loop" })
  })

  test("what it makes, and that a loop decides how many", () => {
    expect(find({ makes: "picture", pieces: 12 })).toMatchObject({ Makes: "12 pictures" })
    expect(find({ makes: "part", pieces: 3 })).toMatchObject({ Makes: "3 3D parts" })
    expect(find({ makes: "picture" })).toMatchObject({ Makes: "As many pictures as it finds, in a loop" })
  })

  test("every kind of piece it makes, when a job makes more than one", () => {
    const rows = shown({ makes: "picture", pieces: 4, also: [{ makes: "video", pieces: 1 }] })
    expect(rows.filter((line) => line.name === "Makes").map((line) => line.text)).toEqual(["4 pictures", "1 video"])
    // A loop over one of the kinds says so in its own row.
    const loops = shown({ makes: "picture", pieces: 2, also: [{ makes: "voice" }] })
    expect(loops.filter((line) => line.name === "Makes").map((line) => line.text)).toEqual([
      "2 pictures",
      "As many voices as it finds, in a loop",
    ])
  })

  test("a price it knows, one that is the least, and one nobody knows", () => {
    expect(find({ price: 0.6 })).toMatchObject({ Price: "about $0.60" })
    expect(find({ price: 0.6, atLeast: true })).toMatchObject({ Price: "about $0.60, or more" })
    expect(find({})).toMatchObject({ Price: "price not known" })
  })

  test("a price under ten cents is written the way the quiet line writes it", () => {
    expect(find({ price: 0.04 })).toMatchObject({ Price: "about $0.040" })
    expect(find({ price: 0.04, atLeast: true })).toMatchObject({ Price: "about $0.040, or more" })
    expect(find({ price: 0.6 })).toMatchObject({ Price: "about $0.60" })
  })

  test("each purse says where the money comes from", () => {
    expect(find({ purse: "plan", left: 3212, calls: 5000, unit: "calls" })).toMatchObject({
      Pays: "Your plan",
      Left: "5,000 calls in your plan, 3,212 left",
    })
    expect(find({ purse: "credit", left: 12.4, unit: "dollars" })).toMatchObject({
      Pays: "Your RHOBEAR credit",
      Left: "$12.40 left",
    })
    expect(find({ purse: "plan", left: 320, unit: "credits" })).toMatchObject({
      Pays: "Your plan",
      Left: "320 plan credits left",
    })
    expect(find({ purse: "key", provider: "openai" }, { provider: "OpenAI" })).toMatchObject({
      Pays: "Your own key at OpenAI",
      Left: "OpenAI does not say what is left",
    })
    expect(find({ purse: "local" })).toMatchObject({
      Pays: "Free on this computer",
      Left: "Nothing to count on this computer",
    })
    expect(find({ purse: "local" }, { computer: "Studio" })).toMatchObject({
      Pays: "Free on Studio",
      Left: "Nothing to count on Studio",
    })
  })

  test("a purse that does not say what is left says that, never a number it made up", () => {
    expect(find({ purse: "credit" })).toMatchObject({ Left: "RHOBEAR does not say what is left" })
    expect(find({ purse: "plan" })).toMatchObject({ Left: "RHOBEAR does not say what is left" })
  })
})
