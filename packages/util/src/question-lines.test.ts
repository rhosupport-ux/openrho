import { expect, test } from "bun:test"
import { questionLines } from "./question-lines.js"

test("takes every line of a list as one question, without its mark", () => {
  expect(
    questionLines("1. What does it cost?\r\n2) Who made it?\n\n- [ ] When is it done?\n  • Is 3.5 mm enough?\n* \n"),
  ).toEqual(["What does it cost?", "Who made it?", "When is it done?", "Is 3.5 mm enough?"])
})

test("leaves a line that only looks like a list as it is", () => {
  expect(questionLines("3.5 mm or 4 mm?\n-5 degrees, is that too cold?")).toEqual([
    "3.5 mm or 4 mm?",
    "-5 degrees, is that too cold?",
  ])
})
