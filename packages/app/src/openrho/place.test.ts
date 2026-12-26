import { expect, test } from "bun:test"
import { middlePath, placeLabel, placeName } from "./place"

const words = {
  home: "Your home folder",
  on: (folder: string, machine: string) => `${folder} on ${machine}`,
}

test("two folders of one name are told apart by the folder they are in", () => {
  const known = ["/home/ann/shop/site", "/home/ann/blog/site", "/home/ann/notes"]

  expect(placeName("/home/ann/shop/site", known)).toBe("shop/site")
  expect(placeName("/home/ann/blog/site", known)).toBe("blog/site")
  expect(placeName("/home/ann/notes", known)).toBe("notes")
  // And by one more when those are called the same as well.
  expect(placeName("C:\\work\\a\\web\\site", ["C:\\work\\b\\web\\site"])).toBe("a\\web\\site")
  // The same folder written twice is one folder.
  expect(placeName("/home/ann/shop/site/", ["/home/ann/shop/site"])).toBe("site")
})

test("a whole disk keeps its own name", () => {
  expect(placeName("/")).toBe("/")
  expect(placeName("C:\\")).toBe("C:\\")
})

test("a long path is cut in the middle: where it starts and the folder it ends in both stay", () => {
  const windows = `C:\\Users\\ann\\${"very-long-folder\\".repeat(10)}site`

  expect(windows.length).toBeGreaterThan(180)
  expect(middlePath(windows, 48).length).toBeLessThanOrEqual(48)
  expect(middlePath(windows, 48)).toStartWith("C:\\Users\\…\\")
  expect(middlePath(windows, 48)).toEndWith("\\very-long-folder\\site")

  const linux = `/home/ann/${"x".repeat(180)}`

  expect(middlePath(linux, 40).length).toBeLessThanOrEqual(40)
  expect(middlePath(linux, 40)).toStartWith("/home")
  expect(middlePath(linux, 40)).toEndWith("xxxx")
  expect(middlePath("/home/ann/site", 40)).toBe("/home/ann/site")
})

test("the home folder is called that, and a computer is named only when it is given", () => {
  const at = { home: "/home/ann", known: [] }

  expect(placeLabel({ ...at, directory: "/home/ann" }, words)).toBe("Your home folder")
  expect(placeLabel({ ...at, directory: "/home/ann/" }, words)).toBe("Your home folder")
  expect(placeLabel({ ...at, directory: "/home/ann/Downloads" }, words)).toBe("Downloads")
  expect(placeLabel({ ...at, directory: "/home/ann/Downloads", machine: "Studio PC" }, words)).toBe(
    "Downloads on Studio PC",
  )
  expect(placeLabel({ ...at, directory: "/home/ann", machine: "Studio PC" }, words)).toBe(
    "Your home folder on Studio PC",
  )
})
