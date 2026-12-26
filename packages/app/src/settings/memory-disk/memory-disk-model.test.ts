import { describe, expect, test } from "bun:test"
import en from "../../runtime/i18n/en"
import { formatBytes, order, percent, wentLine, worth, type MemoryRow } from "./memory-disk-model"

describe("formatBytes", () => {
  test("says nothing when there is nothing", () => {
    expect(formatBytes(0)).toBe("0 B")
    expect(formatBytes(-1)).toBe("0 B")
    expect(formatBytes(Number.NaN)).toBe("0 B")
  })

  test("keeps bytes whole and rounds the larger units to what a person reads", () => {
    expect(formatBytes(999)).toBe("999 B")
    expect(formatBytes(1000)).toBe("1.0 KB")
    expect(formatBytes(1536)).toBe("1.5 KB")
    expect(formatBytes(340_000_000)).toBe("340 MB")
    expect(formatBytes(8_400_000_000)).toBe("8.4 GB")
    expect(formatBytes(2_000_000_000_000)).toBe("2.0 TB")
  })

  test("steps up when rounding would read a thousand of a unit", () => {
    expect(formatBytes(999_999)).toBe("1.0 MB")
    expect(formatBytes(999_999_999)).toBe("1.0 GB")
    expect(formatBytes(999_999_999_999)).toBe("1.0 TB")
  })
})

describe("percent", () => {
  test("is what is used, inside its ends, and nothing when the space was never read", () => {
    expect(percent(50, 200)).toBe(25)
    expect(percent(300, 200)).toBe(100)
    expect(percent(1, 0)).toBe(0)
  })
})

describe("order", () => {
  test("puts the biggest first and what cannot be measured last, never guessed at", () => {
    const rows: MemoryRow[] = [
      { id: "chat", kind: "chat", sessionID: "ses_1", title: "one", tools: 1, terminals: 0, bytes: undefined },
      { id: "app", kind: "app", bytes: 100 },
      { id: "model", kind: "model", name: "qwen", bytes: 900 },
    ]

    expect(order(rows).map((row) => row.id)).toEqual(["model", "app", "chat"])
  })
})

describe("worth", () => {
  test("offers only the caches, the models a month idle and the copies, biggest first", () => {
    const items = worth({
      caches: 400,
      copies: { bytes: 9_000, enabled: true },
      stale: [{ id: "qwen:7b", name: "qwen", bytes: 2_000, runner: "ollama" }],
    })

    expect(items.map((item) => [item.what, item.bytes])).toEqual([
      ["copies", 9_000],
      ["model", 2_000],
      ["caches", 400],
    ])
  })

  test("says nothing is worth clearing when nothing is", () => {
    expect(worth({ caches: 0, copies: { bytes: 0, enabled: true }, stale: [] })).toEqual([])
  })

  test("does not offer the copies while their switch is off, because the button would do nothing", () => {
    expect(worth({ caches: 0, copies: { bytes: 9_000, enabled: false }, stale: [] })).toEqual([])
  })
})

describe("wentLine", () => {
  test("adds up what went, and answers nothing before the first look", () => {
    expect(wentLine(undefined)).toEqual({ count: 0, bytes: 0 })
    expect(
      wentLine({
        at: 1,
        went: [
          { name: "one", bytes: 1_000 },
          { name: "two", bytes: 500 },
        ],
        stayed: [],
      }),
    ).toEqual({ count: 2, bytes: 1_500 })
  })
})

// UTF-8 read as another code page and saved again: "·" comes out as two box-drawing marks, "…" as three letters.
describe("the words of Memory and disk", () => {
  test("say one folder and one copy in the singular", () => {
    expect(en["openrho.memoryDisk.place.unreadable.one"]).toBe("{{count}} folder could not be read")
    expect(en["openrho.memoryDisk.place.unreadable.other"]).toBe("{{count}} folders could not be read")
    expect(en["openrho.memoryDisk.copies.went.one"]).toBe("{{count}} copy went, {{size}} in all.")
    expect(en["openrho.memoryDisk.copies.went.other"]).toBe("{{count}} copies went, {{size}} in all.")
  })

  test("hold no character that was saved in the wrong encoding", async () => {
    const files = [new URL("./memory-disk-view.tsx", import.meta.url), new URL("../../runtime/i18n/en.ts", import.meta.url)]
    for (const file of files) {
      const lines = (await Bun.file(file).text()).split("\n")

      expect(lines.filter((line) => /[\u2500-\u259f\u0393\ufffd]/.test(line))).toEqual([])
    }
  })
})
