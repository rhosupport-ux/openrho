import { expect, test } from "bun:test"
import { picturesOfWords } from "./clipboard"

const png = { type: "image/png" }

test("cells copied from a spreadsheet are pasted as their words, not as the picture beside them", () => {
  expect(picturesOfWords([png], "Month\tSales\r\nJuly\t3120.40\r\n")).toBe(true)
  expect(picturesOfWords([png], "42")).toBe(true)
})

test("a picture without words, a copied picture file and any other file stay files", () => {
  expect(picturesOfWords([png], "")).toBe(false)
  expect(picturesOfWords([png], "Holiday in Yuma.PNG")).toBe(false)
  expect(picturesOfWords([png, png], "a.png\nb.jpg")).toBe(false)
  expect(picturesOfWords([{ type: "application/pdf" }], "Invoice.pdf")).toBe(false)
})
