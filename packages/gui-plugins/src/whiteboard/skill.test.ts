import { describe, expect, test } from "bun:test"
import fs from "node:fs"
import path from "node:path"
import { problem, readScene } from "./scene"

const skill = path.join(import.meta.dir, "../../../../.openrho/skills/whiteboard/SKILL.md")

describe("the whiteboard skill's example", () => {
  test("is a whiteboard file the app can read, with boxes and an arrow that holds them", () => {
    const text = fs.readFileSync(skill, "utf8")
    const block = /\`\`\`json\n([\s\S]*?)\n\`\`\`/.exec(text)

    expect(block).toBeTruthy()
    const bytes = new TextEncoder().encode(block![1])
    const scene = readScene(bytes)

    expect(problem(bytes)).toBeUndefined()
    expect(scene.short.map((item) => item.id)).toEqual(["front-door", "hall", "door-hall"])
    expect(scene.short[0]!.label).toEqual({ text: "Front door" })

    const arrow = scene.short[2]!
    expect(arrow.start).toEqual({ id: "front-door" })
    expect(arrow.end).toEqual({ id: "hall" })
  })
})
