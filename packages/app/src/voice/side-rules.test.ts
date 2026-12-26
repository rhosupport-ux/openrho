import { expect, test } from "bun:test"
import { sideRules } from "./side-rules"

const CORE = `${import.meta.dir}/../../../core/src`

type Rules = ReturnType<typeof sideRules>

// The server's own judge, so these tests speak of what is really refused. The app may not import core, so it is
// read by its path.
const { PermissionPolicy }: {
  PermissionPolicy: {
    fromRules: (rules: Rules) => object
    evaluate: (policy: object, action: string, resource: string) => { effect: string }
  }
} = await import(`${CORE}/permission/policy.ts`)

const judge = (...own: Parameters<typeof sideRules>) => {
  const policy = PermissionPolicy.fromRules(sideRules(...own))

  return (action: string, resource = "*") => PermissionPolicy.evaluate(policy, action, resource).effect
}

const everything = { action: "*", resource: "*", effect: "allow" } as const

test("it reads and searches, and passes words on", () => {
  const may = judge([everything])
  expect(["read", "glob", "grep", "websearch", "tell_main_chat", "stop_main_chat"].map((action) => may(action))).toEqual(
    Array.from({ length: 6 }, () => "allow"),
  )
})

test("every tool of ours that is not for reading is refused, by the names in their own code", async () => {
  const may = judge([everything])
  const names = new Set<string>(["execute", "gmail_send_mail", "stripe_create_refund", "todowrite"])

  for await (const file of new Bun.Glob("tool/plugin/*.ts").scan(CORE)) {
    const text = await Bun.file(`${CORE}/${file}`).text()
    for (const found of text.matchAll(/\b(?:permission|action): "(\w+)"|^export const name = "(\w+)"$/gm))
      names.add(found[1] ?? found[2]!)
  }

  expect(names.size).toBeGreaterThan(15)
  expect([...names].filter((name) => may(name) !== "deny").toSorted()).toEqual([
    "external_directory",
    "glob",
    "grep",
    "read",
    "websearch",
  ])
})

test("what the person closed stays closed, in the agent or in the chat, whatever name they wrote it under", () => {
  const may = judge(
    [
      everything,
      { action: "read", resource: "*.env", effect: "ask" },
      { action: "read", resource: "*.env.example", effect: "allow" },
      { action: "*", resource: "secrets/*", effect: "deny" },
      { action: "external_directory", resource: "*", effect: "ask" },
    ],
    [{ action: "web*", resource: "*", effect: "deny" }],
  )

  expect(may("read", "src/index.ts")).toBe("allow")
  expect(may("read", "secrets/key.txt")).toBe("deny")
  expect(may("grep", "secrets/key.txt")).toBe("deny")
  expect(may("read", ".env")).toBe("deny")
  expect(may("read", ".env.example")).toBe("allow")
  expect(may("external_directory", "/etc/*")).toBe("deny")
  expect(may("websearch", "prices")).toBe("deny")
})

test("a person who is asked for everything, or whose rules are not known, gets a side chat that only talks", () => {
  expect(judge([{ action: "*", resource: "*", effect: "ask" }])("read", "a.ts")).toBe("deny")
  expect(judge()("read", "a.ts")).toBe("deny")
  expect(judge()("tell_main_chat")).toBe("allow")
})
