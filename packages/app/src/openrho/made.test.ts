import { describe, expect, test } from "bun:test"
import type { SessionMessageInfo } from "@openrho/client/promise"
import { inFolder, madeInLastTurn, normalizePath } from "./made"

type Json = Record<string, string | { file: string; status: string }[]>

const tool = (name: string, input: Json, metadata: Json, status = "completed", text = "") => ({
  type: "tool",
  id: `${name}-${JSON.stringify(input)}`,
  name,
  state: { status, input, metadata, content: [{ type: "text", text }], error: { type: "unknown", message: "Failed" } },
  time: { created: 1 },
})

// What the engine's write tool answers: "Created" for a new file, "Wrote" over an old one.
const wrote = (file: string, verb = "Created") =>
  tool("write", { path: file }, { file }, "completed", `${verb} file successfully: ${file}`)

const script = (...files: { file: string; status: string }[]) => tool("execute", { code: "" }, { files })

let count = 0

const user = () => ({ type: "user", id: `msg_${++count}`, text: "Hello", time: { created: 1 } })

const assistant = (...content: unknown[]) => ({
  type: "assistant",
  id: `msg_${++count}`,
  time: { created: 1 },
  content,
})

// SAFETY: the rule reads only these fields of a message.
const chat = (...messages: unknown[]) => messages as SessionMessageInfo[]

const patch = (file: string, status: string) => tool("patch", { patch: "" }, { files: [{ file, status }] })

describe("madeInLastTurn", () => {
  test("a new page is the thing to show, whichever tool wrote it", () => {
    expect(madeInLastTurn(chat(user(), assistant(wrote("index.html"))))).toBe("index.html")
    expect(madeInLastTurn(chat(user(), assistant(patch("index.html", "added"))))).toBe("index.html")
    expect(madeInLastTurn(chat(user(), assistant(script({ file: "site/index.html", status: "added" }))))).toBe(
      "site/index.html",
    )
  })

  test("a page beats its pictures, and the site's front page beats its other pages", () => {
    const files = ["logo.png", "site/index.html", "site/about.html", "site/menu.html"].map((file) => wrote(file))
    expect(madeInLastTurn(chat(user(), assistant(...files)))).toBe("site/index.html")
  })

  test("the front page nearest the top wins", () => {
    const files = ["site/blog/index.html", "site/index.html"].map((file) => wrote(file))
    expect(madeInLastTurn(chat(user(), assistant(...files)))).toBe("site/index.html")
  })

  test("with no page, the last picture shows", () => {
    expect(madeInLastTurn(chat(user(), assistant(wrote("a.svg"), wrote("b.PNG"), wrote("notes.md"))))).toBe("b.PNG")
  })

  test("a page made early in a long turn still counts", () => {
    expect(madeInLastTurn(chat(user(), assistant(wrote("index.html")), assistant(wrote("style.css"))))).toBe(
      "index.html",
    )
  })

  test("a change to a page that was already there opens nothing", () => {
    expect(madeInLastTurn(chat(user(), assistant(wrote("index.html", "Wrote"))))).toBeUndefined()
    expect(madeInLastTurn(chat(user(), assistant(patch("index.html", "modified"))))).toBeUndefined()
  })

  test("a page made and then changed in the same turn is still new", () => {
    expect(madeInLastTurn(chat(user(), assistant(wrote("a.html"), patch("a.html", "modified"))))).toBe("a.html")
  })

  test("only the last turn counts", () => {
    expect(madeInLastTurn(chat(user(), assistant(wrote("index.html")), user(), assistant()))).toBeUndefined()
  })

  test("a page made and then deleted, and one that failed to write, show nothing", () => {
    expect(madeInLastTurn(chat(user(), assistant(wrote("a.html"), patch("a.html", "deleted"))))).toBeUndefined()
    expect(madeInLastTurn(chat(user(), assistant(tool("write", { path: "a.html" }, {}, "error"))))).toBeUndefined()
  })

  test("reports, caches and dependencies are not what the person asked for", () => {
    const files = ["node_modules/x/index.html", "coverage/index.html", ".cache/a.png", "app\\node_modules\\x\\i.html"]
    expect(madeInLastTurn(chat(user(), assistant(...files.map((file) => wrote(file)))))).toBeUndefined()
  })

  test("a hidden folder above the workspace does not hide the page", () => {
    expect(madeInLastTurn(chat(user(), assistant(wrote("/home/me/.work/site/index.html"))))).toBe(
      "/home/me/.work/site/index.html",
    )
  })

  test("an empty chat makes nothing", () => {
    expect(madeInLastTurn([])).toBeUndefined()
  })
})

describe("inFolder", () => {
  test("relative paths and absolute ones under the chat's folder", () => {
    expect(inFolder("site/index.html", "/work")).toBe(true)
    expect(inFolder("/work/index.html", "/work/")).toBe(true)
    expect(inFolder("c:\\Work\\index.html", "C:\\work")).toBe(true)
  })
  test("not a neighbour, nor a way out", () => {
    expect(inFolder("/work-2/index.html", "/work")).toBe(false)
    expect(inFolder("../index.html", "/work")).toBe(false)
    expect(inFolder("/work/../index.html", "/work")).toBe(false)
  })
})

describe("a path that climbs", () => {
  const inside = (path: string, directory: string) => inFolder(normalizePath(path), directory)

  test("is judged by where it ends", () => {
    expect(inside("/work/site/../index.html", "/work")).toBe(true)
    expect(inside("/work/../secret.html", "/work")).toBe(false)
    expect(inside("/work/./site//../../work-2/a.html", "/work")).toBe(false)
    expect(inside("../../index.html", "/work")).toBe(false)
    expect(normalizePath("../../index.html")).toBe("../../index.html")
    expect(normalizePath("/../../work/index.html")).toBe("/work/index.html")
  })

  test("on Windows too, with either slash", () => {
    expect(inside("C:\\work\\site\\..\\index.html", "C:\\work")).toBe(true)
    expect(inside("C:\\work\\..\\secret.html", "C:\\work")).toBe(false)
    expect(inside("C:/work/site/..\\..\\secret.html", "C:\\work")).toBe(false)
    expect(inside("\\\\host\\share\\work\\..\\secret.html", "\\\\host\\share\\work")).toBe(false)
  })
})
