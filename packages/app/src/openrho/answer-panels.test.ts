import { expect, test } from "bun:test"
import { splitAnswer } from "../../public/visual-widgets/parse.mjs"
import { ANSWER_PANELS } from "./answer-panels"

test("every panel the model is shown is one this app draws", () => {
  const examples = ANSWER_PANELS.split("\n").filter((line) => line.startsWith("{"))
  expect(examples).toHaveLength(8)
  expect(ANSWER_PANELS).toContain("\n```widget\n{")

  for (const example of examples)
    expect(splitAnswer(`Here.\n\n\`\`\`widget\n${example}\n\`\`\`\n\nWhy.`).map((part) => part.kind), example).toEqual([
      "text",
      "widget",
      "text",
    ])
})
