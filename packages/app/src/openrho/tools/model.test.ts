import { describe, expect, test } from "bun:test"
import {
  follow,
  hitsOf,
  isRoom,
  modelOf,
  needsCredit,
  picturesOf,
  priceWords,
  tooLittle,
  voicesOf,
  type Answer,
  type Press,
  type Run,
} from "./model"

const press: Press = { tool: "shaperho.make", operation: "press-0001", input: { prompt: "a bear" } }

function following(answers: (Answer | Error)[], stopAfter?: number) {
  const sent: Press[] = []
  const shown: Run[] = []
  const stop = new AbortController()

  const done = follow({
    press,
    signal: stop.signal,
    show: (run) => shown.push(run),
    wait: async () => {},
    use: async (asked) => {
      sent.push(asked)

      if (sent.length === stopAfter) stop.abort()
      const answer = answers[sent.length - 1]

      if (!answer || answer instanceof Error) throw answer ?? new Error("asked too often")

      return answer
    },
  })

  return { done, sent, shown }
}

describe("a press followed to its end", () => {
  test("a long make is asked about with the same press, never started again", async () => {
    const working: Answer = { ok: true, result: { status: "working", step: "shape" } }
    const run = following([working, working, { ok: true, result: { status: "done" } }])
    await run.done

    expect(new Set(run.sent.map((item) => item.operation))).toEqual(new Set(["press-0001"]))
    expect(run.sent).toHaveLength(3)
    expect(run.shown.at(-1)).toEqual({ at: "done", result: { status: "done" } })
    expect(run.shown).toContainEqual({ at: "working", step: "shape" })
  })

  test("a lost answer is not sent again by itself", async () => {
    const run = following([new Error("offline")])
    await run.done

    expect(run.sent).toHaveLength(1)
    expect(run.shown.at(-1)).toEqual({ at: "unsure" })
  })

  test("one lost check on a make that is under way is asked again by itself, with the same press", async () => {
    const working: Answer = { ok: true, result: { status: "working" } }
    const run = following([working, new Error("offline"), working, { ok: true, result: { status: "done" } }])
    await run.done

    expect(run.sent).toHaveLength(4)
    expect(new Set(run.sent.map((item) => item.operation)).size).toBe(1)
    expect(run.shown.some((item) => item.at === "unsure")).toBe(false)
    expect(run.shown.at(-1)?.at).toBe("done")
  })

  test("a make that cannot be reached for minutes ends in no answer, not in asking for ever", async () => {
    const run = following([{ ok: true, result: { status: "working" } }])
    await run.done

    expect(run.sent.length).toBeGreaterThan(10)
    expect(run.sent.length).toBeLessThan(100)
    expect(run.shown.at(-1)).toEqual({ at: "unsure" })
  })

  test("a make that is still starting is under way, not refused", async () => {
    const run = following([
      { ok: false, code: "forge_make_starting", message: "Still starting" },
      { ok: true, result: { status: "done" } },
    ])

    await run.done

    expect(run.shown.at(-1)?.at).toBe("done")
  })

  test("another account signed in: nothing more is sent and nothing more is shown", async () => {
    const run = following([{ ok: true, result: { status: "working" } }], 1)
    await run.done

    expect(run.sent).toHaveLength(1)
    expect(run.shown).toEqual([{ at: "working" }])
  })

  test("an empty purse is told apart from every other refusal", async () => {
    const run = following([{ ok: false, code: "allowance_exhausted", message: "Empty" }])
    await run.done

    expect(needsCredit(run.shown.at(-1)!)).toBe(true)
    expect(needsCredit({ at: "refused", code: "image_invalid", message: "" })).toBe(false)
  })
})

describe("what an answer may show", () => {
  test("only web addresses are shown or opened", () => {
    expect(
      picturesOf({
        images: [
          { id: "a", url: "javascript:alert(1)" },
          { id: "b", url: "https://x.y/b.png" },
        ],
      }),
    ).toEqual([{ id: "b", url: "https://x.y/b.png", width: 1024, height: 1024 }])
    expect(
      hitsOf({
        results: [
          { title: "x", url: "file:///etc/passwd" },
          { title: "", url: "http://a.b/c" },
        ],
      }),
    ).toEqual([{ title: "http://a.b/c", url: "http://a.b/c", about: "", host: "a.b" }])
    expect(modelOf({ model: { glb: "https://x.y/m.glb", stl: "data:text/html,x" } }).files).toEqual([
      { kind: "GLB", url: "https://x.y/m.glb" },
    ])
  })

  test("a price under a cent is not said as nothing", () => {
    expect(priceWords(0.0008)).toBe("$0.0008")
    expect(priceWords(0.001)).toBe("$0.001")
    expect(priceWords(0.026)).toBe("$0.026")
    expect(priceWords(0.0264)).toBe("$0.0264")
    expect(priceWords(0.59)).toBe("$0.59")
    expect(priceWords(0.5)).toBe("$0.50")
    expect(priceWords(0.125)).toBe("$0.125")
  })

  test("only a voice that can read new words now is offered", () => {
    const voices = [
      { id: "ash", name: "Ash", speakable: true, notice: "Goes to a host" },
      { id: "old", name: "Old", speakable: false },
    ]

    expect(voicesOf({ voices })).toEqual([{ id: "ash", name: "Ash", notice: "Goes to a host" }])
  })

  test("credit below the most a use can cost is too little; a plan or an unread purse is not judged", () => {
    expect(tooLittle({ kind: "credit", unit: "dollars", left: 0.1 }, 0.59)).toBe(true)
    expect(tooLittle({ kind: "credit", unit: "dollars", left: 0.59 }, 0.59)).toBe(false)
    expect(tooLittle({ kind: "plan", unit: "calls", left: 0 }, 0.59)).toBe(false)
    expect(tooLittle({ kind: "credit", unit: "dollars", left: 0.1, planFirst: true }, 0.59)).toBe(false)
    expect(tooLittle(undefined, 0.59)).toBe(false)
  })

  test("only a screen of ours opens by its name", () => {
    expect(isRoom("computer")).toBe(true)
    expect(isRoom("imagine")).toBe(true)
    expect(isRoom("servers")).toBe(false)
  })
})
