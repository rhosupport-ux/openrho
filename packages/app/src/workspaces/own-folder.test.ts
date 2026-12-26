import { expect, test } from "bun:test"
import { ownFolder } from "./own-folder"

test("the engine's settings folder and the files put into a chat are no projects of a person", () => {
  expect(ownFolder("C:\\Users\\Sam\\.config\\rho")).toBe(true)
  expect(ownFolder("/home/sam/.config/rho/skills")).toBe(true)
  expect(ownFolder("/tmp/rho/uploads/912d5700")).toBe(true)
  expect(ownFolder("/tmp/rho-1001/uploads/912d5700")).toBe(true)
  expect(ownFolder("/tmp/rho-1001-aB3xYz/uploads/912d5700")).toBe(true)
  expect(ownFolder("/home/sam/rho-site/uploads/1")).toBe(false)
  expect(ownFolder("C:\\Users\\Sam")).toBe(false)
  expect(ownFolder("C:\\Users\\Sam\\.config\\rho-site")).toBe(false)
  expect(ownFolder("/home/sam/rho")).toBe(false)
})
