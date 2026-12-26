import { expect, test } from "bun:test"
import { OURS } from "../src/component/dialog-theme-list"
import { allThemes, getSkinThemes } from "../src/theme"

test("each of our color sets has its name in the list, and each name a color set", () => {
  expect(Object.keys(OURS)).toEqual(["rhobear", ...Object.keys(getSkinThemes())])
  for (const id of Object.keys(OURS)) expect(Object.keys(allThemes())).toContain(id)
})
