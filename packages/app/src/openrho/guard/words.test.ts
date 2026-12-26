import { expect, test } from "bun:test"
import type { Guard } from "@openrho/schema/guard"
import { dict } from "@/runtime/i18n/en"
import type { T } from "../use-t"
import { formTitle, panelName, SAYS, shownCode, undo, wants, wantsTool, whereItIs, withTool } from "./words"

// SAFETY: the English dictionary is a flat string map, as the i18n test requires of every locale.
const english = dict as Record<string, string>

const t: T = Object.assign(
  (key: string, params?: Record<string, string | number>) => {
    const text = english[key] ?? key

    return params ? text.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(params[name] ?? "")) : text
  },
  {
    count: (key: string, count: number, params?: Record<string, string | number>) =>
      t(`${key}.${count === 1 ? "one" : "other"}`, { ...params, count }),
  },
)

const question = (item: Guard.Finding): Guard.Question => ({
  mode: "big",
  findings: [item],
  always: item.always,
  folder: "/home/sam/shop",
  asked: 0,
})

const finding = (input: Partial<Guard.Finding> & Pick<Guard.Finding, "say" | "title">): Guard.Finding => ({
  kind: "rules",
  target: "/api/experimental/rhobear/keys",
  undo: "yes",
  key: input.say,
  allows: input.title,
  always: [],
  ...input,
})

const page = () =>
  finding({
    kind: "publish",
    say: "publish.page",
    title: "share a page from this computer with everybody",
    target: "a page from this computer",
    key: "publish.page",
    allows: "share a page from this computer",
  })

const ACTIONS = [
  ["account.key", "make an API key for your RHOBEAR account"],
  ["account.key.revoke", "remove an API key from your RHOBEAR account"],
  ["account.checkout", "open a checkout for your RHOBEAR account"],
  ["account.deskrho", "change DeskRho for your RHOBEAR account"],
  ["account.deskrho.open", "open DeskRho for your RHOBEAR account"],
  ["account.remote", "change whether your phone may steer this computer"],
  ["account.remove", "remove this computer from your RHOBEAR account"],
  ["account.move", "move a chat between this computer and an always-on server"],
  ["account.move.keys", "move a chat to an always-on server, with files that hold keys"],
] as const

test("a page share says it shares a page, and where it goes", () => {
  expect(wants(t, page())).toBe("share a page from this computer with everybody")
  expect(whereItIs(t, question(page()))).toBe("everybody with the link")
  expect(undo(t, page())).toEqual({ text: "Yes", no: false })
})

test("a deletion says on which computer it happens", () => {
  const gone = question(
    finding({ kind: "delete", say: "delete.folder", title: "delete old", target: "/home/sam/shop/old" }),
  )

  expect(whereItIs(t, gone)).toBe("shop/old, on this computer")
  expect(whereItIs(t, gone, "Studio")).toBe("shop/old, on Studio")
  expect(whereItIs(t, { ...gone, findings: [{ ...gone.findings[0]!, count: 2 }] }, "Studio")).toBe(
    "shop/old, on Studio. 2 files",
  )
})

test("an install and a setting name another computer too", () => {
  const add = finding({ kind: "install", say: "install.add", title: "install", target: "cowsay" })

  expect(wants(t, add)).toBe("install cowsay on this computer")
  expect(wants(t, add, "Studio")).toBe("install cowsay on Studio")
  expect(wants(t, finding({ say: "system.settings", title: "change" }), "Studio")).toBe("change a setting of Studio")
})

test("an account action says what it would do with the account", () => {
  for (const [say, title] of ACTIONS) expect([say, wants(t, finding({ say, title }))]).toEqual([say, title])
})

test("the card shows the route a script calls", () => {
  const asked = question(finding({ say: "account.key", title: "make an API key for your RHOBEAR account" }))

  expect(
    shownCode(asked, {
      resources: ["openrho api post /api/experimental/rhobear/keys"],
      metadata: { method: "POST", url: "openrho:///api/experimental/rhobear/keys" },
    }),
  ).toBe("openrho:///api/experimental/rhobear/keys")

  expect(
    shownCode(
      { ...asked, command: "openrho api post /api/experimental/rhobear/keys" },
      { resources: [], metadata: { url: "openrho:///x" } },
    ),
  ).toBe("openrho api post /api/experimental/rhobear/keys")

  expect(shownCode(undefined, { resources: ["git status", "git diff"] })).toBe("git status\ngit diff")
})

test("the card does not say twice what its rows already say", () => {
  const send = finding({
    kind: "connector",
    say: "connector.send",
    title: "send something with mail",
    target: "mail",
    key: "tool:mail:send",
    allows: "mail: send",
  })

  expect(
    shownCode(question(send), {
      resources: ["*"],
      metadata: { input: { to: "sam@example.com", body: "Hello" } },
    }),
  ).toBeUndefined()
})

test("the new account actions and the page share have their own sentence", () => {
  const known = new Set<string>(SAYS)

  for (const say of [...ACTIONS.map(([say]) => say), "publish.page"])
    expect([say, known.has(say), Object.hasOwn(english, `openrho.guard.say.${say}`)]).toEqual([say, true, true])
})

const toWeb = {
  kind: "send",
  say: "send.web",
  title: "send",
  undo: "no",
  allows: "",
  always: [],
  key: "send:web",
} as const

test("a question about sending always ends with where it goes", () => {
  expect(wants(t, { ...toWeb, target: "api.example.com" })).toBe("send something to api.example.com")
  expect(wants(t, { ...toWeb, target: "" })).toBe("send something to an address that is not in the script")
})

test("a connector's tool is asked about by names a person knows", () => {
  const connector = { server: "family-calendar", tool: "list_events" }
  expect(wantsTool(t, { action: "family-calendar_list_events", metadata: { connector } })).toBe(
    "use Family calendar: list events",
  )
  expect(wantsTool(t, { action: "webfetch" })).toBe("use webfetch")
})

test("a question from a live panel says so, and whose panel it is", () => {
  const connector = { server: "family-calendar", tool: "delete_event" }

  expect(panelName(t, { connector, app: true })).toBe("A panel from Family calendar")
  // The agent's own call of the same tool.
  expect(panelName(t, { connector })).toBeUndefined()
  expect(panelName(t, undefined)).toBeUndefined()
})

test("a big thing a connector does names the connector as its row does, and the tool it uses", () => {
  const change = finding({
    kind: "connector",
    say: "connector.write",
    title: "change something in family-calendar",
    target: "family-calendar",
    key: "tool:family-calendar:update_event",
    allows: "family-calendar: update_event",
  })

  expect(wants(t, change)).toBe("change something in Family calendar")
  expect(withTool(change)).toBe("Family calendar: update event")
  // Met inside a script, the key carries the script's own mark behind it.
  expect(withTool({ ...change, key: `${change.key}#run.sh:1a2b` })).toBe("Family calendar: update event")
  expect(withTool({ ...change, key: "" })).toBe("Family calendar")
})

test("a connector's form says who asks and for which tool", () => {
  const title = "cake-box is requesting input for place_order"
  const metadata = { kind: "mcp-elicitation", server: "cake-box", asker: "place_order", message: "Before I order" }
  expect(formTitle(t, { title, metadata })).toBe("Cake box needs your answer for: place order")
  // Without a tool, or for a sign-in, the form's own title stands.
  expect(formTitle(t, { title: "Sign in to Notion", metadata: { kind: "mcp-elicitation", server: "Notion" } })).toBe(
    "Sign in to Notion",
  )
})

test("every sentence the card knows has its English words, the big job's too", () => {
  expect(SAYS.filter((say) => !Object.hasOwn(english, `openrho.guard.say.${say}`))).toEqual([])
  expect(SAYS).toContain("big")
})

test("a record without its target still says a whole sentence", () => {
  expect(wants(t, { kind: "wipe", say: "wipe", title: "wipe" })).toBe("wipe something")
  expect(wants(t, { kind: "money", say: "money", title: "spend money:" })).toBe("spend money: something")
})

test("a payment keeps its amount on the card when it also names to whom", () => {
  const money = question(finding({ say: "money", title: "spend money: bank: send_money", kind: "money" }))
  const input = { recipient: "rosa@example.com", amount: 1200 }

  expect(shownCode(money, { resources: ["*"], metadata: { input } })).toBe("recipient: rosa@example.com\namount: 1200")
})
