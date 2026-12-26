import { expect, test } from "bun:test"
import type { SessionMessageInfo } from "@openrho/client/promise"
import { madeFiles } from "./made-files"

const tool = (name: string, input: Record<string, unknown>) => ({
  type: "tool",
  id: name,
  name,
  state: { status: "completed", input, content: [] },
  time: { created: 1 },
})

const chat = (...content: unknown[]) =>
  [{ type: "user" }, { type: "assistant", content }] as unknown as readonly SessionMessageInfo[]

test("documents the agent wrote or names after it ran something", () => {
  expect(madeFiles(chat(tool("write", { path: "/w/a.ts" }), tool("write", { path: "/w/Plan.md" })))).toEqual([
    "/w/Plan.md",
  ])
  expect(madeFiles(chat(tool("write", { path: "/w/plan.excalidraw" })))).toEqual(["/w/plan.excalidraw"])
  expect(
    madeFiles(
      chat(tool("shell", { command: "python owl.py" }), { type: "text", text: "Made `owl.3mf` and `owl.glb`." }),
    ),
  ).toEqual(["owl.3mf", "owl.glb"])
  expect(
    madeFiles(
      chat(tool("shell", { command: "python make.py" }), {
        type: "text",
        text: "I made `Sales March.xlsx`, [the letter](out/letter.docx) and report.pdf. See https://a.example/x.pdf and main.ts.",
      }),
    ),
  ).toEqual(["Sales March.xlsx", "out/letter.docx", "report.pdf"])
  expect(madeFiles(chat(tool("read", { path: "a.csv" }), { type: "text", text: "`a.csv` has 3 rows" }))).toEqual([])
  expect(
    madeFiles(
      chat(tool("write", { path: "/w/out/Plan.md" }), tool("shell", {}), { type: "text", text: "In `Plan.md`." }),
    ),
  ).toEqual(["/w/out/Plan.md"])
})
