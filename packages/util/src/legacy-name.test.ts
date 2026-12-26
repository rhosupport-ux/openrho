import { expect, test } from "bun:test"
import {
  adoptOldEnvironment,
  currentId,
  currentScript,
  earlierPlace,
  oldDatabase,
  oldConfigNames,
  oldProjectFolder,
  currentPackage,
} from "./legacy-name.js"

test("what earlier releases wrote is still named as they wrote it", () => {
  expect(oldConfigNames).toEqual(["opencode.json", "opencode.jsonc"])
  expect(oldProjectFolder).toBe(".opencode")
})

test("before the rename the environment is left as it is", () => {
  const env = { OPENCODE_PASSWORD: "made-up", OPENCODE_CONFIG: "a.json" }
  adoptOldEnvironment(env, "OPENCODE_")
  expect(env).toEqual({ OPENCODE_PASSWORD: "made-up", OPENCODE_CONFIG: "a.json" })
})

test("after it, settings are copied, passwords moved, hand-over secrets gone", () => {
  const env: Record<string, string | undefined> = {
    OPENCODE_CONFIG: "a.json",
    OPENCODE_PASSWORD: "made-up",
    OPENCODE_PTY_HANDOFF: "made-up",
    OPENCODE_SERVICE_RELEASE_KEY: "made-up",
    OPENCODE_SOMETHING_ELSE: "x",
  }
  adoptOldEnvironment(env, "OPENRHO_")
  expect(env).toEqual({
    OPENCODE_CONFIG: "a.json",
    OPENRHO_CONFIG: "a.json",
    OPENRHO_PASSWORD: "made-up",
    OPENCODE_SOMETHING_ELSE: "x",
  })
})

test("only a default database of ours has an earlier one", () => {
  expect(oldDatabase("/data/openrho.db")).toBe("/data/opencode.db")
  expect(oldDatabase("C:\\data\\openrho-local.db")).toBe("C:\\data\\opencode-local.db")
  expect(oldDatabase("/data/mine.db")).toBeUndefined()
  expect(oldDatabase("/data/opencode.db")).toBeUndefined()
})

test("a command id of an earlier release has one of ours only after the rename", () => {
  expect(currentId("opencode.status", "openrho.")).toBe("openrho.status")
  expect(currentId("opencode.status", "opencode.")).toBeUndefined()
  expect(currentId("input.undo", "openrho.")).toBeUndefined()
  expect(currentId("opencode_session_move", "openrho_")).toBe("openrho_session_move")
  expect(currentId("opencode_session_move", "opencode_")).toBeUndefined()
  expect(currentId("opencode.status", "openrho_")).toBeUndefined()
})

test("a script saved by an earlier release finds its tools after the rename", () => {
  const saved = 'const all = await tools.opencode.session.list({})\nreturn { note: "opencode.session", all }'
  expect(currentScript(saved, "openrho")).toBe(saved.replace("tools.opencode.", "tools.openrho."))
  expect(currentScript(saved, "opencode")).toBe(saved)
  expect(currentScript("tools.opencode_extra.read()", "openrho")).toBe("tools.opencode_extra.read()")
})

test("an organization's settings have an earlier place only after the rename", () => {
  expect(earlierPlace("/etc/openrho")).toBe("/etc/opencode")
  expect(earlierPlace("/Library/Managed Preferences/ai.openrho.managed.plist")).toBe(
    "/Library/Managed Preferences/ai.opencode.managed.plist",
  )
  expect(earlierPlace("/etc/opencode")).toBe("/etc/opencode")
})

test("a model package saved or published under an earlier scope is ours", () => {
  expect(currentPackage("@opencode/ai/providers/openai/responses", "@openrho/")).toBe(
    "@openrho/ai/providers/openai/responses",
  )
  expect(currentPackage("@opencode-ai/ai/providers/google", "@openrho/")).toBe("@openrho/ai/providers/google")
  expect(currentPackage("@opencode/ai/providers/google", "@opencode/")).toBe("@opencode/ai/providers/google")
  expect(currentPackage("@ai-sdk/openai", "@openrho/")).toBe("@ai-sdk/openai")
})
