import { expect, test } from "bun:test"
import { seedProject } from "./seed"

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
