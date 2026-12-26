import { expect, test } from "bun:test"
import fs from "node:fs"
import path from "node:path"
import { dict } from "@/runtime/i18n/en"

const read = (file: string) => fs.readFileSync(path.join(import.meta.dir, "../..", file), "utf8")

// A person is not offered, or told about, a way of connecting that they cannot use. The lock stays where it is: what the
// server marks as locked is in no list, and reached any other way it shows no sign-in.
test("a locked provider is in no list and nothing says it is waiting", () => {
  expect(Object.keys(dict)).not.toContain("provider.connect.claudeAgent.locked")
  expect(Object.keys(dict)).not.toContain("provider.connect.claudeAgent.locked.description")
  expect(read("providers/connect/dialog.tsx")).toContain(".filter((row) => !locked(row))")
  expect(read("providers/connect/dialog.tsx")).toContain("!props.controller.locked()")
  expect(read("settings/providers/providers.tsx")).not.toContain("claudeAgent.locked")
  expect(read("settings/providers/providers.tsx")).toContain("!connections.waits(p)")
})
