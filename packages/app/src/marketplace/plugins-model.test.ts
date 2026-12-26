import { expect, test } from "bun:test"
import { catalog } from "./catalog"
import {
  addSheet,
  button,
  connector,
  families,
  familiesOn,
  familiesPatch,
  readFamilies,
  hostedApp,
  kindOf,
} from "./plugins-model"

const item = (id: string) => catalog.find((entry) => entry.id === id)!

test("a listing is added in one click, run on this computer, or takes the maker's steps", () => {
  expect(kindOf(item("linear"))).toBe("hosted")
  expect(kindOf(item("memory"))).toBe("local")
  expect(kindOf(item("telegram"))).toBe("steps")
})

test("a hosted listing is saved under its Marketplace name", () => {
  expect(hostedApp(item("linear"))).toEqual({
    name: "Linear",
    server: "market-linear",
    url: "https://mcp.linear.app/mcp",
  })
})

test("what needs a warning gets it in plain words at Add", () => {
  // A hosted add writes no "ask" rule: the row reads "Reads", so reading runs by itself and a change asks.
  expect(addSheet(item("stripe")).text).toContain("reads by itself and asks before it changes anything")
  expect(addSheet(item("stripe")).text).not.toContain("every action")
  expect(addSheet(item("context7")).text).toBe("It needs no account. What your agent looks up is sent to Upstash.")
  expect(addSheet(item("memory")).text).toContain("Node.js")
  // A local add is saved with the person's other connectors now, so it is there after a reload.
  expect(addSheet(item("memory")).text).toContain("saved with your other connectors")
  expect(addSheet(item("telegram"))).toMatchObject({ confirm: "Show me the steps (github.com)" })

  for (const entry of catalog) expect(addSheet(entry).text).not.toMatch(/MCP|runtime|pinned|version|127\.0\.0\.1/i)
})

test("the button says what a press does next", () => {
  expect(button("off")).toBe("Add")
  expect(button("sign-in")).toBe("Sign in")
  expect(button("failed")).toBe("Try again")
  expect(button("pending")).toBe("Adding…")
  expect(button("connected")).toBe("Added")
  expect(button("taken")).toBe("Name in use")
})

const family = (id: string) => families.find((entry) => entry.id === id)!

const rule = (action: string, effect: "ask" | "deny") => ({ action, resource: "*", effect })

test("our cards are one RHOBEAR server with only the added families switched on", () => {
  expect(connector).toEqual({ name: "RHOBEAR", server: "rhobear", url: "https://api.rhobear.ai/mcp" })
  expect(families.map((entry) => entry.id)).toEqual(["search", "imagine", "vision", "voice", "shaperho"])
  expect(familiesPatch([family("search"), family("voice")])).toEqual({
    mcp: { servers: { rhobear: { type: "remote", url: "https://api.rhobear.ai/mcp" } } },
    permissions: [
      rule("rhobear_*", "deny"),
      rule("rhobear_mcp_usage", "ask"),
      rule("rhobear_web_*", "ask"),
      rule("rhobear_speech_*", "ask"),
      rule("rhobear_voices_*", "ask"),
    ],
  })
})

test("removing the last family removes the server and leaves nothing hidden behind", () => {
  expect(familiesPatch([])).toEqual({
    mcp: { servers: { rhobear: null } },
    permissions: [rule("rhobear_*", "ask")],
  })
})

test("which families are on is read from the saved rules, the last one winning", () => {
  const on = (rules: ReturnType<typeof rule>[]) => familiesOn(rules).map((entry) => entry.id)
  expect(on(familiesPatch([family("imagine")]).permissions)).toEqual(["imagine"])
  // Search was turned off by a later deny, then pictures turned on.
  expect(on([rule("rhobear_web_*", "ask"), rule("rhobear_*", "deny"), rule("rhobear_image_*", "ask")])).toEqual([
    "imagine",
  ])
  // A server the person added by hand has no rules of ours: everything on it works.
  expect(on([rule("shell", "ask")])).toHaveLength(families.length)
})

test("a project's own rules show on the cards but are never copied into what gets saved", () => {
  const saved = {
    writable: true,
    info: {
      mcp: { servers: familiesPatch([family("search")]).mcp.servers },
      permissions: familiesPatch([family("search")]).permissions,
    },
  }

  const project = { info: { permissions: [{ action: "rhobear_image_*", resource: "*", effect: "allow" }] } }
  const read = readFamilies([saved, project])
  expect(read.added.map((entry) => entry.id)).toEqual(["search", "imagine"])
  expect(read.written.map((entry) => entry.id)).toEqual(["search"])
  // Nothing saved by us or by hand: nothing is written.
  expect(readFamilies([project]).written).toEqual([])
  // A server only a project declares is not the file we save to.
  expect(readFamilies([{ info: saved.info }, project]).written).toEqual([])
})

test("a family with any of its tools open counts as on", () => {
  const rules = [rule("rhobear_*", "deny"), rule("rhobear_voices_*", "ask")]
  expect(familiesOn(rules).map((entry) => entry.id)).toEqual(["voice"])
})
