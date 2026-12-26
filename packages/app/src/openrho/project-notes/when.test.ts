import { expect, test } from "bun:test"
import type {
  SessionMessageAssistant,
  SessionMessageIdle,
  SessionMessageInfo,
  SessionMessageUser,
} from "@openrho/client/promise"
import {
  FILES,
  notesAsk,
  notesFolders,
  notesFree,
  notesOffer,
  notesProgress,
  notNow,
  neverForProject,
  quietFor,
  RUNS,
  type NotesInput,
} from "./when"

let seq = 0

const idle = (outcome: SessionMessageIdle["outcome"] = "succeeded"): SessionMessageIdle => ({
  type: "idle",
  id: `idle-${++seq}`,
  outcome,
  time: { created: 1 },
})

const user = (text: string): SessionMessageUser => ({ type: "user", id: `user-${++seq}`, text, time: { created: 1 } })

const tool = (name: string, path: string): SessionMessageAssistant["content"][number] => ({
  type: "tool",
  id: `tool-${++seq}`,
  name,
  state: { status: "completed", input: { path }, content: [{ type: "text", text: "" }] },
  time: { created: 1 },
})

const answer = (...content: SessionMessageAssistant["content"]): SessionMessageAssistant => ({
  type: "assistant",
  id: `answer-${++seq}`,
  agent: "build",
  model: { providerID: "test", id: "test" },
  content,
  time: { created: 1 },
})

const reads = (count: number) => answer(...Array.from({ length: count }, (_, index) => tool("read", `/p/f${index}.ts`)))

const failedTool = (name: string, path: string): SessionMessageAssistant["content"][number] => ({
  type: "tool",
  id: `tool-${++seq}`,
  name,
  state: { status: "error", input: { path }, error: { type: "unknown", message: "not found" } },
  time: { created: 1 },
})

type ToolState = Extract<SessionMessageAssistant["content"][number], { type: "tool" }>["state"]

type Metadata = Extract<ToolState, { status: "completed" }>["metadata"]

const script = (metadata: Metadata): SessionMessageAssistant["content"][number] => ({
  type: "tool",
  id: `tool-${++seq}`,
  name: "execute",
  state: { status: "completed", input: { code: "..." }, metadata, content: [{ type: "text", text: "" }] },
  time: { created: 1 },
})

const patch = (text: string): SessionMessageAssistant["content"][number] => ({
  type: "tool",
  id: `tool-${++seq}`,
  name: "patch",
  state: { status: "completed", input: { patchText: text }, content: [{ type: "text", text: "" }] },
  time: { created: 1 },
})

const ready = [idle(), idle(), idle(), reads(FILES)]

const base: NotesInput = {
  project: "p1",
  helper: false,
  working: false,
  free: true,
  readable: true,
  missing: true,
  sessionID: "s1",
  quiet: { chats: [], projects: {} },
}

const offer = (over: Partial<NotesInput> = {}, messages: readonly SessionMessageInfo[] = ready) =>
  notesOffer({ ...base, ...over }, () => messages)

test("the offer stands when the chat has its own project and has worked here", () => {
  expect(offer()).toBe(true)
})

test("each condition alone turns the offer off", () => {
  const cases: [string, Partial<NotesInput>][] = [
    ["no project folder", { project: undefined }],
    ["a helper's chat", { helper: true }],
    ["working now", { working: true }],
    ["a pull request card, an error or a question first", { free: false }],
    ["instruction files that cannot be read", { readable: false }],
    ["an instruction file already stands there", { missing: false }],
    ["whether one stands there is not known yet", { missing: undefined }],
    ["quiet in this chat", { quiet: { chats: ["s1"], projects: {} } }],
    ["quiet for good in this project", { quiet: { chats: [], projects: { p1: 2 } } }],
  ]

  for (const [name, over] of cases) expect(offer(over), name).toBe(false)
})

test("three finished runs and eight files are needed, each alone", () => {
  expect(offer({}, [idle(), idle(), reads(FILES)])).toBe(false)
  expect(offer({}, [idle(), idle(), idle(), reads(FILES - 1)])).toBe(false)
  expect(offer({}, [idle(), idle(), idle("failed"), reads(FILES)])).toBe(false)
  expect(offer({}, [idle(), idle(), idle("interrupted"), reads(FILES)])).toBe(false)
})

test("a file read twice counts once, and a changed file joins the files read", () => {
  const twice = [idle(), idle(), idle(), answer(...Array.from({ length: FILES }, () => tool("read", "/p/same.ts")))]
  expect(notesProgress(twice)).toEqual({ runs: RUNS, files: 1, written: false })

  const changed = [
    idle(),
    idle(),
    idle(),
    answer(
      ...Array.from({ length: FILES - 1 }, (_, index) => tool("read", `/p/f${index}.ts`)),
      tool("write", "/p/f0.ts"),
    ),
  ]

  expect(notesProgress(changed)).toEqual({ runs: RUNS, files: FILES - 1, written: false })
})

test("a run that wrote the notes itself leaves nothing to offer", () => {
  const wrote = [idle(), idle(), idle(), answer(...reads(FILES).content, tool("write", "/p/AGENTS.md"))]

  expect(notesProgress(wrote)).toEqual({ runs: RUNS, files: FILES + 1, written: true })
  expect(offer({}, wrote)).toBe(false)
})

test("a write of the notes in an earlier run still counts", () => {
  const wrote = [
    user("write it down"),
    answer(...reads(FILES).content, tool("write", "/p/AGENTS.md")),
    idle(),
    idle(),
    idle(),
    user("and now this"),
    answer(tool("read", "/p/f0.ts")),
  ]

  expect(notesProgress(wrote).written).toBe(true)
})

test("not now is quiet in this chat; a second one in the project is quiet for good", () => {
  const first = notNow(base.quiet, "s1", "p1")
  expect(quietFor(first, "s1", "p1")).toBe(true)
  expect(quietFor(first, "s2", "p1")).toBe(false)
  expect(quietFor(first, "s2", "p2")).toBe(false)

  const second = notNow(first, "s2", "p1")
  expect(quietFor(second, "s3", "p1")).toBe(true)
  expect(quietFor(second, "s3", "p2")).toBe(false)

  expect(notNow(base.quiet, "s1", "p1").chats).toEqual(["s1"])
})

test("never for this project is quiet for every chat in it", () => {
  const never = neverForProject(base.quiet, "p1")
  expect(quietFor(never, "s9", "p1")).toBe(true)
  expect(quietFor(never, "s9", "p2")).toBe(false)
})

test("a pull request card, an error or a question comes first", () => {
  const free = { question: false, pull: false, made: false, known: true, failed: false }
  expect(notesFree(free)).toBe(true)
  expect(notesFree({ ...free, question: true })).toBe(false)
  expect(notesFree({ ...free, pull: true })).toBe(false)
  expect(notesFree({ ...free, made: true })).toBe(false)
  expect(notesFree({ ...free, known: false })).toBe(false)
  expect(notesFree({ ...free, failed: true })).toBe(false)
})

test("no question to the engine while the chat works, and only one per chat", () => {
  const ask: Parameters<typeof notesAsk>[0] = {
    helper: false,
    working: false,
    project: "p1",
    directory: "/p",
    asked: undefined,
  }

  expect(notesAsk({ ...ask, working: true })).toBeUndefined()
  expect(notesAsk({ ...ask, helper: true })).toBeUndefined()
  expect(notesAsk({ ...ask, project: undefined })).toBeUndefined()
  expect(notesAsk({ ...ask, directory: undefined })).toBeUndefined()
  expect(notesAsk(ask)).toBe("/p")
  expect(notesAsk({ ...ask, asked: "/p" })).toBeUndefined()
})

test("the notes are looked for in every folder up to the project's own", () => {
  expect(notesFolders("/work/shop/packages/app", "/work/shop")).toEqual([
    "/work/shop/packages/app",
    "/work/shop/packages",
    "/work/shop",
  ])
  expect(notesFolders("C:\\work\\shop\\app", "C:/work/shop")).toEqual(["C:\\work\\shop\\app", "C:\\work\\shop"])
  expect(notesFolders("/work/shop", "/work/shop")).toEqual(["/work/shop"])
  expect(notesFolders("/elsewhere", "/work/shop")).toEqual(["/elsewhere", "/work/shop"])
  expect(notesFolders("/work/shop", undefined)).toEqual(["/work/shop"])
})

test("notes written with a patch count as written", () => {
  const patch: SessionMessageAssistant["content"][number] = {
    type: "tool",
    id: `tool-${++seq}`,
    name: "patch",
    state: {
      status: "completed",
      input: { patchText: "*** Begin Patch\n*** Add File: AGENTS.md\n+# Shop\n*** End Patch" },
      content: [{ type: "text", text: "" }],
    },
    time: { created: 1 },
  }

  expect(notesProgress([answer(patch)]).written).toBe(true)
  expect(offer({}, [...ready, answer(patch)])).toBe(false)
})

test("a patch that moves the notes away does not count as written, and one that moves them in does", () => {
  const away = `*** Begin Patch\n*** Update File: AGENTS.md\n*** Move to: docs/AGENTS.md\n@@\n-old\n+new\n*** End Patch`
  const into = `*** Begin Patch\n*** Update File: docs/AGENTS.md\n*** Move to: AGENTS.md\n@@\n-old\n+new\n*** End Patch`

  expect(notesProgress([...ready, answer(patch(away))], { folders: ["/p"] }).written).toBe(false)
  expect(notesProgress([...ready, answer(patch(into))], { folders: ["/p"] }).written).toBe(true)
})

test("a write of ../AGENTS.md from the chat's folder counts as written", () => {
  const wrote = [...ready, answer(tool("write", "../AGENTS.md"))]

  expect(notesProgress(wrote, { folders: ["/p/app", "/p"] })).toMatchObject({ written: true })
  expect(offer({ folders: ["/p/app", "/p"] }, wrote)).toBe(false)
  expect(notesProgress(wrote, { folders: ["/p/app"] }).written).toBe(false)
  expect(
    notesProgress([...ready, answer(tool("write", "..\\AGENTS.md"))], { folders: ["C:\\p\\app", "C:\\p"] }).written,
  ).toBe(true)
})

test("a write above the project is not the project's notes", () => {
  expect(
    notesProgress([...ready, answer(tool("write", "../../AGENTS.md"))], { folders: ["/p/app", "/p"] }).written,
  ).toBe(false)
})

test("a chat folder with a .. is read as the folder it names", () => {
  expect(notesFolders("/p/app/../app", "/p")).toEqual(["/p/app", "/p"])
  expect(notesFolders("C:\\p\\app\\..\\app", "C:\\p")).toEqual(["C:\\p\\app", "C:\\p"])
})

test("a failed read or write is not a file read or changed", () => {
  const missed = [
    idle(),
    idle(),
    idle(),
    answer(...Array.from({ length: FILES }, (_, index) => failedTool("read", `/p/nope${index}.ts`))),
  ]

  expect(notesProgress(missed)).toEqual({ runs: RUNS, files: 0, written: false })
  expect(offer({}, missed)).toBe(false)

  const denied = [
    idle(),
    idle(),
    idle(),
    answer(...Array.from({ length: FILES }, (_, index) => failedTool("write", `/p/nope${index}.ts`))),
  ]

  expect(notesProgress(denied)).toEqual({ runs: RUNS, files: 0, written: false })
  expect(offer({}, denied)).toBe(false)
})

test("a script counts as the timeline counts it: its steps and its changes with the Code Mode flag", () => {
  const read = script({
    toolCalls: Array.from({ length: FILES }, (_, index) => ({
      tool: "read",
      status: "completed",
      input: { path: `/p/f${index}.ts` },
    })),
  })

  const readMessages = [idle(), idle(), idle(), answer(read)]

  expect(notesProgress(readMessages).files).toBe(0)
  expect(notesProgress(readMessages, { scriptSteps: true }).files).toBe(FILES)
  expect(offer({}, readMessages)).toBe(false)
  expect(offer({ scriptSteps: true }, readMessages)).toBe(true)

  const changed = script({ files: Array.from({ length: FILES }, (_, index) => ({ file: `/p/f${index}.ts` })) })
  const changedMessages = [idle(), idle(), idle(), answer(changed)]

  expect(notesProgress(changedMessages).files).toBe(FILES)
  expect(notesProgress(changedMessages, { scriptDiffs: false }).files).toBe(0)
  expect(offer({}, changedMessages)).toBe(true)
  expect(offer({ scriptDiffs: false }, changedMessages)).toBe(false)
})

test("a script that wrote the notes leaves nothing to offer", () => {
  const wrote = [...ready, answer(script({ files: [{ file: "AGENTS.md" }] }))]

  expect(notesProgress(wrote, { folders: ["/p"] }).written).toBe(true)
  expect(offer({ folders: ["/p"] }, wrote)).toBe(false)
})

test("the notes in a subfolder are not the project's, and the ones above the chat's folder are", () => {
  const below = [...ready, answer(tool("write", "/p/docs/AGENTS.md"))]
  expect(notesProgress(below, { folders: ["/p"] }).written).toBe(false)
  expect(offer({ folders: ["/p"] }, below)).toBe(true)

  const above = [...ready, answer(tool("write", "/p/AGENTS.md"))]
  expect(notesProgress(above, { folders: ["/p/docs", "/p"] }).written).toBe(true)
  expect(offer({ folders: ["/p/docs", "/p"] }, above)).toBe(false)
})

test("a lowercase agents.md is not the notes by name", () => {
  const lower = [...ready, answer(tool("write", "/p/agents.md"))]

  expect(notesProgress(lower, { folders: ["/p"] }).written).toBe(false)
  expect(notesProgress([...ready, answer(tool("write", "/p/CLAUDE.md"))], { folders: ["/p"] }).written).toBe(true)
})

test("the folders above a chat stop at the drive or share root, not at a name that does not exist", () => {
  expect(notesFolders("C:\\work\\shop", "C:\\")).toEqual(["C:\\work\\shop", "C:\\work", "C:\\"])
  expect(notesFolders("\\\\server\\share\\shop\\app", "\\\\server\\share")).toEqual([
    "\\\\server\\share\\shop\\app",
    "\\\\server\\share\\shop",
    "\\\\server\\share",
  ])
  expect(notesFolders("/home/me/a\\b", "/home/me")).toEqual(["/home/me/a\\b", "/home/me"])
})
