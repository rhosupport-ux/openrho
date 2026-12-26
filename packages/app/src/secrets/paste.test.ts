import { describe, expect, test } from "bun:test"
import type { Prompt } from "@/composer/state"
import { promptText } from "./cover"
import { findSecrets } from "./find"
import { createSecretPaste } from "./paste"

// Built at run time from pieces, so no line of this file reads like a key.
const key = ["s", "k", "-", "proj", "-", "Zx9".repeat(20)].join("")

const second = ["s", "k", "-", "proj", "-", "Qw7".repeat(20)].join("")

/** How the store behaves, and how often the editor's undo steps were dropped. */
type StoreMood = { fails: boolean; refuses?: string; hangs: boolean; undoDropped: number; wait?: Promise<void> }

/** A message box and a store that keeps the engine's promise: never overwrite, know a value again. */
function box(start = "") {
  let prompt: Prompt = [{ type: "text", content: start, start: 0, end: start.length }]
  let cursor = start.length
  const kept = new Map<string, string>()
  const state: StoreMood = { fails: false, hangs: false, undoDropped: 0 }

  const paste = createSecretPaste({
    patience: 20,
    door: {
      async keep({ name, value }) {
        if (state.hangs) await new Promise(() => undefined)
        await state.wait

        if (state.fails || state.refuses === value) throw new Error(`refused ${value}`)
        const same = [...kept].find((entry) => entry[1] === value)?.[0]

        if (same) return { name: same, scope: "project", projectID: "p", added: false }
        let free = name

        for (let index = 2; kept.has(free); index++) free = `${name}_${index}`
        kept.set(free, value)

        return { name: free, scope: "project", projectID: "p", added: true }
      },
      remove: async (entry) => void kept.delete(entry.name),
      names: async () => new Set(kept.keys()),
    },
    prompt: () => prompt,
    cursor: () => cursor,
    setPrompt: (next, at) => {
      prompt = next
      cursor = at ?? cursor
    },
    resetUndo: () => void state.undoDropped++,
  })

  return {
    paste,
    kept,
    state,
    type: (content: string) => {
      prompt = [{ type: "text", content, start: 0, end: content.length }]
      cursor = content.length
    },
    set: (next: Prompt) => {
      prompt = next
    },
    prompt: () => prompt,
    text: () => promptText(prompt),
    cursor: () => cursor,
    // Everything the app writes down or sends comes from these.
    known: () => JSON.stringify([prompt, paste.notice(), paste.entries()]),
  }
}

describe("a pasted key", () => {
  test("goes to the store and only its name stands in the message", async () => {
    const it = box("use ")
    await it.paste.coverPaste(`${key} here`)

    expect(it.text()).toBe("use PASTED_OPENAI_API_KEY here")
    expect(it.kept.get("PASTED_OPENAI_API_KEY")).toBe(key)
    expect(it.known()).not.toContain(key)
    expect(it.paste.notice()).toEqual({ type: "covered", names: ["PASTED_OPENAI_API_KEY"], held: false })
    expect(it.paste.entries()).toEqual([{ name: "PASTED_OPENAI_API_KEY", scope: "project", projectID: "p" }])
    expect(it.paste.beforeSend()).toBe(true)
    expect(findSecrets(it.text())).toEqual([])
  })

  test("is not in the message while the store is still thinking, and nothing is sent then", async () => {
    const it = box("use ")
    let answer = () => {}

    it.state.wait = new Promise((resolve) => (answer = resolve))
    const covering = it.paste.coverPaste(key)

    expect(it.text()).toBe("use ")
    expect(it.paste.beforeSend()).toBe(false)
    answer()
    await covering
    expect(it.text()).toBe("use PASTED_OPENAI_API_KEY")
  })

  test("lands where it was pasted, also when the person writes on meanwhile", async () => {
    const it = box("use ")
    const wait = Promise.withResolvers<void>()
    it.state.wait = wait.promise
    const covering = it.paste.coverPaste(key)
    it.type("use hello")
    wait.resolve()
    await covering
    expect(it.text()).toBe("use PASTED_OPENAI_API_KEYhello")
    expect(it.cursor()).toBe(it.text().length)
  })

  test("two at once keep their order, and Send waits for both", async () => {
    const it = box("use ")
    const first = Promise.withResolvers<void>()
    it.state.wait = first.promise
    const one = it.paste.coverPaste(`${key} `)
    await Bun.sleep(0)
    it.state.wait = undefined
    await it.paste.coverPaste(second)
    expect(it.paste.beforeSend()).toBe(false)
    first.resolve()
    await one
    expect(it.paste.beforeSend()).toBe(true)
    expect(it.prompt().flatMap((part) => (part.type === "secret" ? [it.kept.get(part.name)] : []))).toEqual([
      key,
      second,
    ])
    expect(it.known()).not.toContain(key)
  })

  test.each([
    ["the first", key, second],
    ["the second", second, key],
  ])("two at once and the store takes all but %s: none is lost", async (_, refused, taken) => {
    const it = box("use ")
    it.state.refuses = refused
    await Promise.all([it.paste.coverPaste(`${key} `), it.paste.coverPaste(second)])
    const names = it.prompt().flatMap((part) => (part.type === "secret" ? [part.name] : []))
    expect(new Set(names).size).toBe(2)
    expect(it.paste.notice().type).toBe("unreachable")
    expect([...it.kept.values()]).toEqual([taken])
    it.state.refuses = undefined
    expect(await it.paste.beforeSend()).toBe(true)
    expect(it.prompt().flatMap((part) => (part.type === "secret" ? [it.kept.get(part.name)] : []))).toEqual([
      key,
      second,
    ])
  })

  test("one paste with two keys, the first refused: each name is its own key's", async () => {
    const it = box()
    it.state.refuses = key
    await it.paste.coverPaste(`${key} ${second}`)
    it.state.refuses = undefined
    expect(await it.paste.beforeSend()).toBe(true)
    expect(it.prompt().flatMap((part) => (part.type === "secret" ? [it.kept.get(part.name)] : []))).toEqual([
      key,
      second,
    ])
    expect(it.known()).not.toContain(key)
  })

  test("keeps its name when it is pasted again, and Undo still takes it out", async () => {
    const it = box()
    await it.paste.coverPaste(`${key} `)
    await it.paste.coverPaste(key)

    expect(it.text()).toBe("PASTED_OPENAI_API_KEY PASTED_OPENAI_API_KEY")
    it.paste.undo()
    expect(it.text()).toBe(`${key} ${key}`)
    expect(it.kept.size).toBe(0)
  })

  test("never takes the place of another key, and says which name it got", async () => {
    const it = box()
    it.kept.set("PASTED_OPENAI_API_KEY", "somebody's own")
    await it.paste.coverPaste(`${key} ${second}`)

    expect(it.kept.get("PASTED_OPENAI_API_KEY")).toBe("somebody's own")
    expect(it.text()).toBe("PASTED_OPENAI_API_KEY_2 PASTED_OPENAI_API_KEY_3")
    expect(it.paste.notice()).toMatchObject({ type: "covered", other: "PASTED_OPENAI_API_KEY_2" })
  })
})

describe("a key that was typed or dropped", () => {
  test("is covered at Send, and the message waits for a look", async () => {
    const it = box()
    it.type(`use ${key}`)

    expect(await it.paste.beforeSend()).toBe(false)
    expect(it.text()).toBe("use PASTED_OPENAI_API_KEY")
    expect(it.known()).not.toContain(key)
    expect(it.state.undoDropped).toBe(1)
    expect(it.paste.notice()).toMatchObject({ type: "covered", held: true })
    expect(it.paste.beforeSend()).toBe(true)
  })

  test("a message without one never waits", () => {
    const it = box("hello")

    expect(it.paste.beforeSend()).toBe(true)
  })
})

describe("when the store does not take it", () => {
  for (const how of ["fails", "hangs"] as const)
    test(`it ${how}: the key stays covered, the message waits, and Send tries again`, async () => {
      const it = box()
      it.state[how] = true
      it.kept.set("PASTED_OPENAI_API_KEY", "somebody's own")
      await it.paste.coverPaste(`${key} and ${second}`)

      expect(it.text()).toBe("PASTED_OPENAI_API_KEY and PASTED_OPENAI_API_KEY_2")
      expect(it.known()).not.toContain(key)
      expect(it.paste.notice().type).toBe("unreachable")
      expect(await it.paste.beforeSend()).toBe(false)

      it.state[how] = false
      expect(await it.paste.beforeSend()).toBe(true)
      expect(it.text()).toBe("PASTED_OPENAI_API_KEY_2 and PASTED_OPENAI_API_KEY_3")
      expect(it.kept.get("PASTED_OPENAI_API_KEY_2")).toBe(key)
      expect(it.kept.get("PASTED_OPENAI_API_KEY_3")).toBe(second)
    })
})

describe("send it as text", () => {
  test("puts it back, takes it out of the store, and does not cover it again", async () => {
    const it = box("the id is ")
    await it.paste.coverPaste(key)
    it.paste.undo()

    expect(it.text()).toBe(`the id is ${key}`)
    expect(it.kept.size).toBe(0)
    expect(it.paste.notice().type).toBe("none")
    expect(it.paste.beforeSend()).toBe(true)
  })

  test("leaves a key in the store that was there before", async () => {
    const it = box()
    it.kept.set("MY_KEY", key)
    await it.paste.coverPaste(key)

    expect(it.text()).toBe("MY_KEY")
    it.paste.undo()
    expect(it.kept.get("MY_KEY")).toBe(key)
  })

  test("the line goes when the name is deleted from the message", async () => {
    const it = box()
    await it.paste.coverPaste(key)
    it.type("never mind")

    expect(it.paste.notice().type).toBe("none")
  })
})

describe("a store that is slow or away", () => {
  test("a draft whose key was never kept does not go out, and says the key has to be pasted again", async () => {
    const first = box()
    first.state.fails = true
    await first.paste.coverPaste(key)
    first.paste.done()
    // The same box, opened again: only the name is left.
    first.state.fails = false
    expect(await first.paste.beforeSend()).toBe(false)
    expect(first.paste.notice()).toEqual({ type: "gone", names: ["PASTED_OPENAI_API_KEY"] })
  })

  test("a draft whose key is kept goes out", async () => {
    const first = box()
    await first.paste.coverPaste(key)
    first.paste.done()
    expect(await first.paste.beforeSend()).toBe(true)
  })

  test("a store that kept the key after our patience gives it back for Send it as text", async () => {
    const slow = box()
    slow.state.wait = new Promise((resolve) => setTimeout(resolve, 40))
    await slow.paste.coverPaste(key)
    expect(slow.paste.notice().type).toBe("unreachable")
    await new Promise((resolve) => setTimeout(resolve, 60))
    expect(await slow.paste.beforeSend()).toBe(true)
    slow.paste.undo()
    await new Promise((resolve) => setTimeout(resolve, 5))
    expect([...slow.kept]).toEqual([])
  })

  test("sent as text before the slow store answered: the key does not stay there", async () => {
    const slow = box()
    slow.state.wait = new Promise((resolve) => setTimeout(resolve, 40))
    await slow.paste.coverPaste(key)
    slow.paste.undo()
    await new Promise((resolve) => setTimeout(resolve, 60))
    expect([...slow.kept]).toEqual([])
  })
})

describe("a message that changes while the store thinks", () => {
  test("a typed key the person took out again does not stay in the store", async () => {
    const it = box(`use ${key}`)
    const sending = it.paste.beforeSend()
    it.type("never mind")

    expect(await sending).toBe(false)
    expect(it.text()).toBe("never mind")
    expect([...it.kept.values()]).toEqual([])
  })

  test("sent as text and away before the slow store answered: the key does not stay there", async () => {
    const it = box()
    const answer = Promise.withResolvers<void>()
    it.state.wait = answer.promise
    await it.paste.coverPaste(key)
    it.paste.undo()
    it.paste.done()
    answer.resolve()
    await new Promise((resolve) => setTimeout(resolve, 5))

    expect(it.text()).toBe(key)
    expect([...it.kept.values()]).toEqual([])
  })

  test("the same key pasted right after it was taken out is kept", async () => {
    const it = box()
    await it.paste.coverPaste(key)
    it.paste.undo()
    it.paste.done()
    it.type("")
    await it.paste.coverPaste(key)

    expect(it.kept.get("PASTED_OPENAI_API_KEY")).toBe(key)
    expect(it.paste.entries()).toHaveLength(1)
  })

  test("a file that joins it stays", async () => {
    const it = box(`use ${key}`)
    const sending = it.paste.beforeSend()
    it.set([...it.prompt(), { type: "path", id: "p1", filename: "a.png", mime: "image/png", path: "/tmp/a.png" }])
    await sending

    expect(it.prompt().map((part) => part.type)).toEqual(["text", "secret", "path"])
  })
})

test("the name of a file that looks like a key does not hold the message", () => {
  const it = box()
  const content = `@${key}.txt`
  it.set([{ type: "file", path: `${key}.txt`, content, start: 0, end: content.length }])

  expect(it.paste.beforeSend()).toBe(true)
  expect(it.kept.size).toBe(0)
})
