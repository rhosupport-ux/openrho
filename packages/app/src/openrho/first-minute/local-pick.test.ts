import { expect, test } from "bun:test"
import fs from "node:fs"
import path from "node:path"
import { dict } from "@/runtime/i18n/en"
import { pickLocal } from "./local-pick"

type Row = { model: string; fit: "well" | "tight" | "no"; locked: boolean; tools: boolean }
const row = (model: string, fit: Row["fit"] = "well"): Row => ({ model, fit, locked: false, tools: true })

test("what runs well here, takes tools and may be fetched is offered, three at most", async () => {
  const list = [row("no/big", "no"), row("a/one"), row("b/two", "tight"), row("c/three"), row("d/four"), row("e/five")]
  const found = await pickLocal(async () => list)
  expect(found.map((item) => item.model)).toEqual(["a/one", "c/three", "d/four"])
})

test("a lookup that fails is not told as nothing fitting", async () => {
  await expect(pickLocal(() => Promise.reject(new Error("offline")))).rejects.toThrow("offline")
  expect(dict["openrho.first.local.unreachable" as keyof typeof dict]).toBeTruthy()
  expect(fs.readFileSync(path.join(import.meta.dir, "slides/setup.tsx"), "utf8")).toContain("openrho.first.local.unreachable")
})
