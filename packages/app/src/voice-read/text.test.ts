import { expect, test } from "bun:test"
import { spokenText } from "./spoken"
import { createSpokenText } from "./text"
import { textParts } from "./parts"

test("emits complete sentences as the answer grows, without repeating them", () => {
  const stream = createSpokenText()
  const first = "This is the first complete answer sentence."
  const second = "This is the next complete answer sentence."

  expect(stream.push(`${first} Next words`)).toEqual([first])
  expect(stream.push(`${first} ${second} More`)).toEqual([second])
  expect(stream.push(`${first} ${second} More`, true)).toEqual(["More"])
})

test("holds a tiny fragment until there is enough to say", () => {
  const stream = createSpokenText()

  expect(stream.push("Yes.")).toEqual([])
  expect(stream.push("Yes. Now the rest of the answer is ready.\nAnd")).toEqual([
    "Yes. Now the rest of the answer is ready.",
  ])
})

test("never speaks code, tables, links, or long paths", () => {
  const text = spokenText(
    'Before the example.\n```js\nconst secret = 1\n```\n| Head | Other |\n| --- | --- |\n| private | cells |\nUse `hiddenCode()` and [the page](https://example.test/private) at /a/very/long/path/that/should/not/be/read.ts.\n```py\nprint("no")\n```',
  )

  expect(text).toContain("Before the example.")
  expect(text.match(/a code block/g)).toHaveLength(1)
  expect(text).not.toContain("secret")
  expect(text).not.toContain("private")
  expect(text).not.toContain("hiddenCode")
  expect(text).not.toContain("example.test")
  expect(text).not.toContain("/a/very/long")
  expect(text).toContain("the page")
})

test("a number with a point is one number, however the text comes in", () => {
  const stream = createSpokenText()

  expect(stream.push("The whole check of the shop took 3.")).toEqual([])
  expect(stream.push("The whole check of the shop took 3.5 seconds. Next")).toEqual([
    "The whole check of the shop took 3.5 seconds.",
  ])
})

test("keeps words that only look like a path, and plain names in code marks", () => {
  expect(spokenText("It runs 24/7 on Mac and/or Windows. Set `rate` to 2.")).toBe(
    "It runs 24/7 on Mac and/or Windows. Set rate to 2.",
  )
  expect(spokenText("I changed pages/shop.tsx and ~/notes/plan.md today.")).toBe("I changed a path and a path today.")
})

test("the automatic reading names a reply's text parts as their Listen bars do", () => {
  const parts = textParts({
    id: "msg_1",
    type: "assistant",
    agent: "build",
    model: { providerID: "p", id: "m" },
    time: { created: 1 },
    content: [
      { type: "reasoning", text: "hm" },
      { type: "text", text: "First." },
      { type: "tool", id: "call_1" },
      { type: "text", text: "Second" },
    ],
  } as unknown as Parameters<typeof textParts>[0])

  expect(parts).toEqual([
    { key: "msg_1:text:0", text: "First.", over: true },
    { key: "msg_1:text:1", text: "Second", over: false },
  ])
})
