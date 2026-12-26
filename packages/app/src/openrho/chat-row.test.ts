import { expect, test } from "bun:test"
import { resolveTemplate } from "@openrho/ui/context/i18n"
import dict from "@/runtime/i18n/en"
import { chatColor, chatRowLine, type ChatRowFields } from "./chat-row"
import type { PullSign } from "./pushed"

const words: Record<string, string> = dict

// The real English words, with the real interpolation: a missing key fails here.
const t = (key: string, values?: Record<string, string | number>) => {
  const text = words[key]

  if (text === undefined) throw new Error(`No word for ${key}`)

  return resolveTemplate(text, values)
}

/** The line as the row draws it: the words before the sign, a comma, then the sign's words. */
const shown = (fields: ChatRowFields) => {
  const line = chatRowLine(fields, t)

  return line.sign ? [line.text, line.sign.words].filter(Boolean).join(", ") : line.text
}

test("the model, then the computer when it is another, then one sign", () => {
  expect(shown({ model: "DeepSeek V4.1 Flash", computer: "Yoder", sign: { sign: "open", number: 12 } })).toBe(
    "DeepSeek V4.1 Flash, Yoder, Open",
  )
})

test("this computer is not named", () => {
  expect(shown({ model: "DeepSeek V4.1 Flash" })).toBe("DeepSeek V4.1 Flash")
  expect(shown({ model: "DeepSeek V4.1 Flash", sign: { sign: "pushed" } })).toBe("DeepSeek V4.1 Flash, Pushed")
})

test("a chat another one opened keeps started by, and the sign still comes last", () => {
  expect(
    shown({
      startedBy: "Trinity",
      model: "DeepSeek V4.1 Flash",
      computer: "Yoder",
      sign: { sign: "merged", number: 3 },
    }),
  ).toBe("Started by Trinity, DeepSeek V4.1 Flash, Yoder, Merged")
  expect(shown({ startedBy: "Trinity" })).toBe("Started by Trinity")
})

test("a chat a program started says so, before the model", () => {
  expect(shown({ startedIn: "GoRho", model: "DeepSeek V4.1 Flash" })).toBe("Started in GoRho, DeepSeek V4.1 Flash")
  expect(shown({ startedIn: "GoRho" })).toBe("Started in GoRho")
})

test("each sign has one word, and it stands once", () => {
  const signs: [PullSign, string][] = [
    ["conflict", "Conflict"],
    ["failed", "Checks failed"],
    ["changes", "Needs work"],
    ["merged", "Merged"],
    ["ready", "Reviewed"],
    ["open", "Open"],
    ["pushed", "Pushed"],
    ["draft", "Draft"],
    ["closed", "Closed"],
    ["running", "Checks running"],
    ["live", "Live"],
  ]

  for (const [sign, word] of signs) {
    const line = chatRowLine({ model: "DeepSeek", sign: { sign, number: 1 } }, t)

    expect(line.sign?.words).toBe(word)
    expect(shown({ model: "DeepSeek", sign: { sign, number: 1 } }).match(new RegExp(word, "g"))).toHaveLength(1)
  }
})

test("long names stay in their order on one line", () => {
  const model = "A model whose name is far too long for any narrow sidebar"
  const computer = "A computer named after somebody's favourite machine"
  const line = chatRowLine({ model, computer, sign: { sign: "conflict", number: 8 } }, t)

  expect(line.text).toBe(`${model}, ${computer}`)
  expect(line.sign?.words).toBe("Conflict")
  expect(shown({ model, computer, sign: { sign: "conflict", number: 8 } })).not.toContain("\n")
})

test("a helper or a copy of a chat that runs somewhere else says where", () => {
  expect(shown({ elsewhere: "shop/site", model: "DeepSeek V4.1 Flash" })).toBe("in shop/site, DeepSeek V4.1 Flash")
})

test("chats made one after another seldom share a color", () => {
  const colors = Array.from({ length: 240 }, (_, index) =>
    JSON.stringify(chatColor(`ses_0a1b2c3d${index.toString(36).padStart(3, "0")}`)),
  )

  expect(new Set(colors).size).toBe(12)
  expect(colors.filter((color, index) => color === colors[index + 1]).length).toBeLessThan(40)
})
