import { describe, expect, test } from "bun:test"
import { merge, problem, readScene, sameScene, sameWords, writeScene } from "./scene"

const bytes = (value: unknown) => new TextEncoder().encode(typeof value === "string" ? value : JSON.stringify(value))

const box = (id: string, more: Record<string, unknown> = {}) => ({
  id,
  type: "rectangle",
  x: 0,
  y: 0,
  width: 100,
  height: 60,
  version: 1,
  versionNonce: 1,
  seed: 1,
  isDeleted: false,
  ...more,
})

const file = (elements: unknown[], more: Record<string, unknown> = {}) => ({
  type: "excalidraw",
  version: 2,
  source: "https://excalidraw.com",
  elements,
  appState: { viewBackgroundColor: "#ffffff", gridSize: null },
  files: {},
  ...more,
})

describe("reading a whiteboard file", () => {
  test("an empty file is an empty board, not a broken one", () => {
    expect(problem(bytes(""))).toBeUndefined()
    expect(readScene(bytes("")).elements).toEqual([])
  })

  test("text that is no whiteboard is refused, so it is never overwritten", () => {
    expect(problem(bytes("not json"))).toBe("format")
    expect(problem(bytes({ hello: 1 }))).toBe("format")
    expect(problem(bytes({ type: "excalidraw", elements: "no" }))).toBe("format")
  })

  test("finished pieces and short ones an agent wrote are told apart", () => {
    const scene = readScene(
      bytes(file([box("a"), { type: "rectangle", id: "b", x: 200, y: 0, label: { text: "Short" } }])),
    )

    expect(scene.elements.map((item) => item.id)).toEqual(["a"])
    expect(scene.short.map((item) => item.id)).toEqual(["b"])
  })

  test("a link that is not http, https or mailto is taken off", () => {
    const scene = readScene(
      bytes(file([box("a", { link: "javascript:alert(1)" }), box("b", { link: "https://rhobear.ai" })])),
    )

    expect(scene.elements.map((item) => item.link)).toEqual([null, "https://rhobear.ai"])
  })

  test("a web page or video put into a board is never loaded by itself", () => {
    const scene = readScene(
      bytes(file([box("a", { type: "embeddable", link: "https://example.com" }), box("b", { type: "iframe" })])),
    )

    expect(scene.elements.every((item) => item.type === "rectangle")).toBe(true)
  })
})

describe("writing it back", () => {
  test("nothing in the file is lost: unknown fields and pictures stay", () => {
    const files = { p1: { id: "p1", mimeType: "image/png", dataURL: "data:image/png;base64,AA==", created: 1 } }
    const scene = readScene(bytes(file([box("a", { customData: { mine: 1 } })], { files, extra: "keep" })))
    const back = JSON.parse(new TextDecoder().decode(writeScene(scene)))

    expect(back.extra).toBe("keep")
    expect(back.files).toEqual(files)
    expect(back.elements[0].customData).toEqual({ mine: 1 })
    expect(back.appState).toEqual({ viewBackgroundColor: "#ffffff", gridSize: null })
  })

  test("what the person only looked at is no change", () => {
    const one = readScene(bytes(file([box("a")])))
    const moved = readScene(bytes(file([box("a", { x: 5, version: 2 })])))

    expect(sameScene(one, readScene(bytes(file([box("a")]))))).toBe(true)
    expect(sameScene(one, moved)).toBe(false)
  })
})

describe("the agent and the person at the same time", () => {
  test("each keeps what they did: the newer version of a piece wins, new pieces of both stay", () => {
    const mine = [box("a", { x: 50, version: 5 }), box("b"), box("mine")]
    const theirs = [box("a", { x: 9, version: 2 }), box("b", { x: 70, version: 3 }), box("theirs")]
    const result = merge({ base: [box("a"), box("b")], mine, theirs })

    expect(new Map(result.map((item) => [item.id, item.x]))).toEqual(
      new Map([
        ["a", 50],
        ["b", 70],
        ["mine", 0],
        ["theirs", 0],
      ]),
    )
  })

  test("a piece the agent took out goes, unless the person changed it since", () => {
    const base = [box("a"), box("b")]
    const mine = [box("a"), box("b", { x: 5, version: 2 })]

    expect(
      merge({ base, mine, theirs: [] })
        .filter((item) => !item.isDeleted)
        .map((item) => item.id),
    ).toEqual(["b"])
  })

  test("a piece the person deleted does not come back with the agent's file", () => {
    const base = [box("a"), box("b")]
    const mine = [box("a", { isDeleted: true, version: 2 }), box("b")]

    expect(
      merge({ base, mine, theirs: [box("a"), box("b")] })
        .filter((item) => !item.isDeleted)
        .map((item) => item.id),
    ).toEqual(["b"])
  })

  test("the newer version wins also when only the agent's copy differs", () => {
    const base = [box("a", { x: 0, version: 1 })]
    const mine = [box("a", { x: 0, version: 1 })]

    expect(merge({ base, mine, theirs: [box("a", { x: 50, version: 2 })] })[0]!.x).toBe(50)
  })

  test("an agent's copy read before the person's save does not put the box back", () => {
    // The person moved a box and the board saved it; the agent wrote a file it read before that.
    const saved = [box("a", { x: 50, version: 2 })]

    expect(merge({ base: saved, mine: saved, theirs: [box("a", { x: 0, version: 1 })] })[0]!.x).toBe(50)
  })

  test("when both changed one piece, the newer version wins", () => {
    const base = [box("a")]
    const mine = [box("a", { x: 5, version: 4 })]
    const theirs = [box("a", { x: 9, version: 6 })]

    expect(merge({ base, mine, theirs })[0]!.x).toBe(9)
  })
})

describe("a text is kept twice, as typed and as broken into lines", () => {
  const typed = (text: string, originalText?: string) => ({ ...box("t"), type: "text", text, originalText })

  test("the one the agent changed counts", () => {
    const before = typed("Leave the\nhouse", "Leave the house")

    expect(sameWords(typed("Stay home", "Leave the house"), before).originalText).toBe("Stay home")
    expect(sameWords(typed("Leave the\nhouse", "Stay home"), before).originalText).toBe("Stay home")
  })

  test("a line break Excalidraw made is not a change", () => {
    const item = typed("Leave the\nhouse", "Leave the house")

    expect(sameWords(item, item)).toBe(item)
  })

  test("without an older one, the words a person saw count", () => {
    expect(sameWords(typed("Stay home", "Leave the house")).originalText).toBe("Stay home")
    expect(sameWords(typed("Stay home")).originalText).toBe("Stay home")
  })
})

test("a field that is there but undefined is the same as one that is not there", () => {
  const plain = { id: "a", type: "rectangle", x: 1 }

  expect(sameScene({ elements: [plain], short: [] }, { elements: [{ ...plain, link: undefined }], short: [] })).toBe(
    true,
  )
})
