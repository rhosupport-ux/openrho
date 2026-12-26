import { expect, test } from "bun:test"
import path from "node:path"
import { GuardJudge } from "../src/guard/judge"
import { GuardPlace } from "../src/guard/place"

const place = GuardPlace.make({
  folder: "/home/sam/shop",
  roots: ["/home/sam/shop"],
  home: "/home/sam",
  rules: path.posix,
  exists: () => true,
  own: [],
  scratch: "/tmp",
})

const look = {
  read: () => undefined,
  exists: () => undefined,
  count: () => undefined,
  branch: () => undefined,
  alias: () => undefined,
  own: () => false,
}

// A script's `openrho://` call is judged as this command (codemode/fetch.ts).
const asks = (call: string) =>
  GuardJudge.judge({ action: "shell", resources: [`openrho api ${call}`], mode: "big", place, look })

const says = (call: string) => asks(call).map((item) => item.say)

test("a script asks before it puts a page of this computer where everybody can open it", () => {
  expect(says("post /api/experimental/rhobear/pages")).toEqual(["publish.page"])
})

test("a script asks before it uses the person's account or lets a phone steer this computer", () => {
  for (const [call, say] of [
    ["post /api/experimental/rhobear/keys", "account.key"],
    ["delete /api/experimental/rhobear/keys/key_1", "account.key.revoke"],
    ["post /api/experimental/rhobear/checkout", "account.checkout"],
    ["put /api/experimental/rhobear/deskrho", "account.deskrho"],
    ["post /api/experimental/rhobear/deskrho/open", "account.deskrho.open"],
    ["put /api/experimental/rhobear/remote", "account.remote"],
    ["put /api/experimental/rhobear/remote/chat/ses_1", "account.remote"],
    ["delete /api/experimental/rhobear/remote/machine", "account.remove"],
    ["delete /api/experimental/rhobear/remote/old", "account.remote"],
  ])
    expect([call, says(call)]).toEqual([call, [say]])
})

test("a script that uses one of our tools spends the person's credit, so it is asked as money", () => {
  const door = "/api/experimental/rhobear/tools"

  for (const [call, title] of [
    [`post ${door}/image.generate`, "spend money: a picture from Imagine"],
    [`post ${door}/image.edit`, "spend money: a picture from Imagine"],
    [`post ${door}/shaperho.make`, "spend money: a 3D model from ShapeRho"],
    [`post ${door}//Shaperho.make`, "spend money: a 3D model from ShapeRho"],
    [`post ${door}/%73peech.transcribe`, "spend money: one of our tools"],
    // One that is new here, or no tool at all, is asked about too, and its name is not put on the card.
    [`post ${door}/free.of.charge`, "spend money: one of our tools"],
  ])
    expect([call, asks(call!).map((item) => item.title)]).toEqual([call, [title]])
  expect(asks(`post ${door}/web.search`)[0]).toMatchObject({ kind: "money", always: [] })
  // The list of voices, what each tool costs, and what is left are only read.
  for (const call of [`post ${door}/voices.list`, `get ${door}`, `get ${door}/purse`])
    expect([call, says(call)]).toEqual([call, []])
})

test("a script that orders pictures spends the person's credit, so it is asked as money each time", () => {
  expect(asks("post /api/experimental/rhobear/picture")[0]).toMatchObject({
    kind: "money",
    title: "spend money: pictures from Imagine",
  })
  // Choosing one that is there costs nothing.
  expect(asks("put /api/experimental/agent/shop-helper/picture")).toEqual([])
})

test("pictures ordered through another of your computers are asked as money too", () => {
  expect(asks("post /api/experimental/rhobear/computers/pc1/c/api/experimental/rhobear/picture").map((item) => item.title)).toEqual([
    "spend money: pictures from Imagine",
    "use another of your computers",
  ])
})

test("the question says what the script would do with the account", () => {
  expect(asks("post /api/experimental/rhobear/keys").map((item) => item.title)).toEqual([
    "make an API key for your RHOBEAR account",
  ])
  expect(asks("post /api/experimental/rhobear/pages").map((item) => item.title)).toEqual([
    "share a page from this computer with everybody",
  ])
})

test("a page share is allowed as a page share, and an account action only for this chat", () => {
  expect(asks("post /api/experimental/rhobear/pages")[0]).toMatchObject({
    say: "publish.page",
    target: "a page from this computer",
    allows: "share a page from this computer",
  })
  expect(asks("post /api/experimental/rhobear/keys")[0]).toMatchObject({
    say: "account.key",
    allows: "make an API key for your RHOBEAR account",
    always: [],
  })
})

test("a doubled slash, an escaped letter, a capital or a backslash does not walk past the rules", () => {
  for (const route of [
    "/api//experimental/rhobear/keys",
    "/api/experimental//rhobear/keys",
    "/api/experimental/rhobear//keys",
    "/api/experimental/rhobear/%6beys",
    "/api/experimental/rhobear/%6B%45%59%53",
    "/API/EXPERIMENTAL/RHOBEAR/KEYS",
    "/api/experimental/rhobear\\keys",
    "/api/x\\..\\experimental/rhobear/keys",
    "/api/x\\%2e%2e\\experimental/rhobear/keys",
    "/api/x/../experimental/rhobear/keys",
  ])
    expect([route, says(`post ${route}`)]).toEqual([route, ["account.key"]])
  for (const route of ["/api/experimental/rhobear//pages", "/api/experimental/rhobear/%70ages"])
    expect([route, says(`post ${route}`)]).toEqual([route, ["publish.page"]])
  // The older rules in the same place read the path the same way.
  expect(says("put /api//guard")).toEqual(["rules"])
  expect(says("get /api//credential/foo")).toEqual(["secret.read"])
  // Opening a shell or typing into the person's own window, the same as the older doors to one.
  const door = says("post /api/experimental/persistent-pty")
  expect(door).toHaveLength(1)
  expect(says("post /api/experimental/terminals/open")).toEqual(door)
  expect(says("post /api/experimental/terminals/pty_1/input")).toEqual(door)
})

test("reading them, and taking a page back, asks nothing", () => {
  for (const call of [
    "get /api/experimental/rhobear/pages",
    "delete /api/experimental/rhobear/pages/pg_1",
    "get /api/experimental/rhobear/remote",
    "get /api/experimental/rhobear/servers",
  ])
    expect([call, says(call)]).toEqual([call, []])
})

// The door to the person's other computers (server/computers-route.ts): what stands behind it is another computer's API.
test("a script asks before it reaches another of the person's computers, also only to read there", () => {
  const door = "/api/experimental/rhobear/computers/22222222-2222-4222-8222-222222222222/c"

  for (const call of [
    `get ${door}/api/fs/read/home/sam/taxes.pdf`,
    `get ${door}/api/session`,
    `post ${door}/api/session/ses_1/prompt`,
    `post ${door}/api/experimental/fs/write`,
    `post /api//experimental/RHOBEAR/computers/22222222-2222-4222-8222-222222222222/%63/api/session`,
  ])
    expect([call, says(call)]).toEqual([call, ["account.computer"]])

  // A card's answer and what the agent may do are the person's on that computer as on this one.
  expect(says(`post ${door}/api/session/ses_1/permission/per_1/reply`)).toEqual(["rules"])
  expect(says(`put ${door}/api/session/ses_1/guard`)).toEqual(["rules"])
  expect(says(`delete ${door}/api/guard/grant/gra_1`)).toEqual(["rules"])
  expect(says(`put ${door}/api/experimental/notice-rules/quiet`)).toEqual(["rules"])
  // Which computers there are is no more than a list of names.
  expect(says("get /api/experimental/rhobear/computers")).toEqual([])
})

test("a script asks before it sends a chat to a server, takes it back, or answers for a server", () => {
  const chat = "/api/experimental/rhobear/keep-running/ses_1"
  for (const call of [
    `post ${chat}/go`,
    `post ${chat}/back`,
    `post ${chat}/give-up`,
    `post ${chat}/run-here`,
    "post /api/experimental/keep-running/back",
    "put /api/experimental/keep-running/mov_1/piece/abc",
    "get /api/experimental/keep-running/mov_1/piece/abc",
  ])
    expect([call, says(call)]).toEqual([call, ["account.move"]])
  expect(asks(`post ${chat}/go`)[0]).toMatchObject({ always: [] })
  // That files with keys go along is said, not found out.
  expect(says(`post ${chat}/go-with-keys`)).toEqual(["account.move.keys"])
  // Where a chat is, and what would come along, is only read.
  expect(says("get /api/experimental/rhobear/keep-running")).toEqual([])
  expect(says(`get ${chat}`)).toEqual([])
})

test("a yes to one other computer is not a yes to the next", () => {
  const key = (id: string) => asks(`get /api/experimental/rhobear/computers/${id}/c/api/session`)[0]?.key

  expect(key("a")).toBeDefined()
  expect(key("a")).not.toBe(key("b"))
})

test("how agents may reach the person is the person's to change, as what they may do is", () => {
  for (const call of [
    "put /api/experimental/notice-rules/quiet",
    "put /api/experimental/notice-rules/kind",
    "put /api/experimental/notice-rules/agent",
    "put /api//experimental/%6eotice-rules/agent",
  ])
    expect([call, says(call)]).toEqual([call, ["rules"]])
})
