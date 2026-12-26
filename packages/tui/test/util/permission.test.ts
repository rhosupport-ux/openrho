import { expect, test } from "bun:test"
import { permissionAlways, permissionChoices, permissionPresentation } from "../../src/util/permission"

test("preserves permission roots and self-contained metadata", () => {
  expect(permissionPresentation({ action: "external_directory", resources: ["/*"] }).title).toBe(
    "Access external directory /",
  )
  expect(permissionPresentation({ action: "external_directory", resources: ["C:/*"] }).title).toBe(
    "Access external directory C:/",
  )
  expect(
    permissionPresentation({ action: "webfetch", resources: [], metadata: { url: "https://example.com" } }),
  ).toMatchObject({
    title: "WebFetch https://example.com",
    lines: ["URL: https://example.com"],
  })
  expect(permissionPresentation({ action: "websearch", resources: [], metadata: { query: "releases" } })).toMatchObject(
    {
      title: 'Web Search "releases"',
      lines: ["Query: releases"],
    },
  )
  expect(
    permissionPresentation({
      action: "artifact_publish",
      resources: ["console:example.com:org_1:private"],
      metadata: {
        title: "Report",
        provider: "console",
        destination: "console:example.com:org_1",
        visibility: "private",
      },
    }),
  ).toMatchObject({ title: 'Publish "Report" to console:example.com:org_1 (private)', lines: [] })
})

const own = {
  mode: "big",
  findings: [] as unknown[],
  always: [],
  folder: "/project",
  asked: 1,
  private: { what: "keys", target: "/project/.env", model: "mistral-medium", provider: "mistral" },
}
const key = { action: "read", resources: ["/project/.env"] }

test("says whose model reads a private thing", () => {
  expect(permissionPresentation({ ...key, metadata: { guard: own } })).toMatchObject({
    title: "A key file will be read by mistral-medium through mistral",
    lines: ["- /project/.env", "This is the first time in this chat. It is asked once."],
  })
  expect(
    permissionPresentation({
      action: "mail_list_mail",
      resources: ["*"],
      metadata: { guard: { ...own, private: { what: "mail", target: "mail", model: "", provider: "" } } },
    }),
  ).toMatchObject({
    title: "Your mail will be read by a model this computer cannot name",
    lines: ["Tool: mail_list_mail", "This is the first time in this chat. It is asked once."],
  })
})

test("says it beside the big thing it comes with", () => {
  const finding = { title: "read /project/.env", undo: "unknown", allows: "read /project/.env" }
  expect(permissionPresentation({ ...key, metadata: { guard: { ...own, findings: [finding] } } })).toMatchObject({
    title: "The agent wants to read /project/.env",
    lines: ["- /project/.env", "A key file will be read by mistral-medium through mistral", "Undo: not known"],
  })
})

test("offers a standing yes only where there is something to allow", () => {
  expect(permissionAlways({ save: ["*"], metadata: { guard: own } })).toBe(false)
  expect(permissionAlways({ metadata: { guard: { ...own, findings: [{ allows: "read /project/.env" }] } } })).toBe(true)
  expect(permissionAlways({ save: ["src/*"] })).toBe(true)
  expect(permissionAlways({ save: [] })).toBe(false)
})

test("a big job says what it makes, what it costs, who pays and what is left", () => {
  const said = (big: Record<string, unknown>) =>
    permissionPresentation({
      action: "execute",
      resources: [],
      metadata: { guard: { findings: [{ kind: "big", title: "start a big job: 12 pictures", undo: "no", big }] } },
    }).lines

  expect(said({ makes: "picture", pieces: 12, price: 0.6, purse: "credit", left: 5, unit: "dollars" })).toEqual([
    "Makes: 12 pictures",
    "Price: about $0.60",
    "Pays: your RHOBEAR credit",
    "Left: $5.00",
    "Undo: no",
  ])
  expect(
    said({ helpers: 8, makes: "video", pieces: 1, also: [{ makes: "part" }], price: 2, atLeast: true, purse: "key", provider: "mistral" }),
  ).toEqual([
    "Helpers: 8",
    "Makes: 1 video, 3D parts as many as it finds",
    "Price: about $2.00, or more",
    "Pays: your own key at mistral",
    "Left: not said by mistral",
    "Undo: no",
  ])
  expect(said({ loop: true, purse: "local" })).toEqual([
    "Helpers: as many as it finds, in a loop",
    "Price: not known",
    "Pays: free on this computer",
    "Undo: no",
  ])
  expect(said({ helpers: 6, price: 0.05, purse: "plan", left: 40, unit: "credits" })).toContain("Left: 40 plan credits")
  expect(said({ helpers: 6, purse: "plan", left: 90, calls: 120, unit: "calls" })).toContain("Left: 90 of 120 plan calls")
})

test("money offers no standing yes: once or no, also beside another finding", () => {
  const asked = (...kinds: string[]) => ({ metadata: { guard: { findings: kinds.map((kind) => ({ kind })) } } })
  expect(permissionChoices(asked("money")).map((choice) => choice.label)).toEqual(["No", "Yes, once"])
  expect(permissionAlways(asked("send", "money"))).toBe(false)
  expect(permissionChoices(asked("send")).map((choice) => choice.label)).toContain("Yes, in this chat")
})

test("a connector's payment names the amount and to whom in the terminal too", () => {
  const card = permissionPresentation({
    action: "bank_send_money",
    resources: ["*"],
    metadata: {
      input: { recipient: "rosa@example.com", amount: 1200 },
      guard: { findings: [{ kind: "money", title: "spend money: bank: send_money", undo: "no" }] },
    },
  })

  expect(card.lines).toEqual(["recipient: rosa@example.com", "amount: 1200", "Undo: no"])
})

test("a big job that may spend, or has no whole price, is answered yes once or no", () => {
  const offered = (big: Record<string, unknown>) =>
    permissionChoices({ metadata: { guard: { findings: [{ kind: "big", big }] } } }).map((choice) => choice.decision)

  expect(offered({ purse: "plan", price: 0.6 })).toEqual(["reject", "once", "always"])
  expect(offered({ purse: "credit", price: 0.6 })).toEqual(["reject", "once"])
  expect(offered({ price: 0.6 })).toEqual(["reject", "once"])
  expect(offered({ purse: "plan" })).toEqual(["reject", "once", "always"])
  expect(offered({ purse: "key" })).toEqual(["reject", "once"])
  expect(offered({ purse: "key", price: 0.6, atLeast: true })).toEqual(["reject", "once"])
})
