import { expect, test } from "bun:test"
import type { View } from "electron"
import { fileName, shown, state } from "./page"

const view = (url?: string, visible = true, children: unknown[] = []) =>
  ({
    getVisible: () => visible,
    children,
    ...(url === undefined ? {} : { webContents: { isDestroyed: () => false, getURL: () => url } }),
  }) as unknown as View

test("only a page made here, and only while it is on screen", () => {
  const slides = view("oc-preview://a1/slides.html")
  const find = (...children: unknown[]) => shown(view(undefined, true, children))?.getURL()
  expect(find(view("app://openrho/"), slides)).toBe("oc-preview://a1/slides.html")
  expect(find(view(undefined, true, [slides]))).toBe("oc-preview://a1/slides.html")
  expect(find(view("https://example.com/"))).toBeUndefined()
  expect(find(view("oc-preview://a1/slides.html", false))).toBeUndefined()
  expect(find(view(undefined, false, [slides]))).toBeUndefined()
  expect(find()).toBeUndefined()
})

test("a file name every system takes", () => {
  expect(fileName("Maple Bakery: loan / 2027?")).toBe("Maple Bakery loan 2027.pdf")
  expect(fileName("  ..  ")).toBe("Page.pdf")
  expect(fileName("nul")).toBe("Page.pdf")
  expect(fileName("x".repeat(300)).length).toBe(84)
})

test("the PDF is offered only for the page it was saved from", () => {
  const saved = { page: "oc-preview://a1/invoice.html", file: "/home/ana/Invoice.pdf" }
  expect(state(undefined, saved)).toBe("none")
  expect(state("oc-preview://a1/invoice.html", undefined)).toBe("page")
  expect(state("oc-preview://a1/invoice.html", saved)).toBe("saved")
  expect(state("oc-preview://a1/invoice.html#6", saved)).toBe("saved")
  expect(state("oc-preview://a1/slides.html", saved)).toBe("page")
})
