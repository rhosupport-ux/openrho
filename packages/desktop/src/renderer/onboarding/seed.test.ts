import { expect, test } from "bun:test"
import { addFirstFolder, seedProject } from "./seed"

test("a model list that can't be read yet does not stop the first launch", async () => {
  const added: string[] = []

  await seedProject({
    add: async () => void added.push("project"),
    lists: [
      () => Promise.reject(Object.assign(new Error(undefined), { code: "service_starting" })),
      async () => void added.push("models"),
    ],
  })

  expect(added).toEqual(["project", "models"])
})

test("a project that can't be added still does", async () => {
  await expect(seedProject({ add: () => Promise.reject(new Error("no project")), lists: [] })).rejects.toThrow(
    "no project",
  )
})

test("the first folder is added once an engine that was being replaced answers", async () => {
  let asked = 0
  let waited = 0

  const added = await addFirstFolder({
    register: async () => {
      if (++asked < 3) throw new Error("gone")

      return "folder"
    },
    add: () => Promise.reject(new Error("not needed")),
    retryable: () => true,
    wait: async () => void waited++,
  })

  expect({ added, asked, waited }).toEqual({ added: "folder", asked: 3, waited: 2 })
})

test("a first folder the engine refuses is reported, not asked for again", async () => {
  let asked = 0

  const added = await addFirstFolder({
    register: async () => {
      asked++
      throw new Error("no such folder")
    },
    add: async () => "reported",
    retryable: () => false,
    wait: () => Promise.reject(new Error("must not wait")),
  })

  expect({ added, asked }).toEqual({ added: "reported", asked: 1 })
})
