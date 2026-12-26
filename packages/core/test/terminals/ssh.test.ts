import { execFileSync } from "node:child_process"
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterAll, expect, test } from "bun:test"
import { Terminals } from "@openrho/schema/terminals"
import { Schema } from "effect"
import { Ssh } from "../../src/terminals/ssh"

// A stand-in for ssh that says, one per line, what it was given: the shell in between must change nothing.
const bin = mkdtempSync(path.join(os.tmpdir(), "rho-ssh-"))
writeFileSync(path.join(bin, "ssh"), '#!/bin/sh\nprintf "%s\\n" "$@"\n')
chmodSync(path.join(bin, "ssh"), 0o755)
afterAll(() => rmSync(bin, { recursive: true, force: true }))

const given = (host: string, target: Omit<Terminals.Target, "host"> = {}) =>
  execFileSync("/bin/sh", ["-c", Ssh.command(host, target)], {
    encoding: "utf8",
    env: { PATH: `${bin}:/usr/bin:/bin` },
  })
    .trimEnd()
    .split("\n")
const after = (words: string[]) => words.slice(words.indexOf("--") + 1)

test.skipIf(process.platform === "win32")(
  "only by key, and a machine whose fingerprint changed is never entered",
  () => {
    const words = given("me@shop")

    expect(words).toContain("StrictHostKeyChecking=ask")
    expect(words).toContain("PasswordAuthentication=no")
    expect(words).toContain("KbdInteractiveAuthentication=no")
    expect(words).toContain("ForwardAgent=no")
    expect(after(words)).toEqual(["me@shop"])
  },
)

test.skipIf(process.platform === "win32")("a port, a session of tmux there, and what it runs", () => {
  expect(given("me@shop:2222")).toContain("2222")
  expect(after(given("me@shop:2222"))).toEqual(["me@shop"])
  expect(after(given("shop", { command: "echo 'it''s' $HOME; ls" }))).toEqual(["shop", "echo 'it''s' $HOME; ls"])
  expect(after(given("shop", { tmux: { session: "it's $(id)" } }))).toEqual([
    "shop",
    `tmux new-session -A -s 'it'\\''s $(id)'`,
  ])
  expect(after(given("shop", { tmux: { session: "hq" }, command: "claude -c" }))).toEqual([
    "shop",
    "tmux new-session -A -s 'hq' 'claude -c'",
  ])
})

test.skipIf(process.platform === "win32")("a backslash and a quote arrive as they are, and in fish too", () => {
  const command = String.raw`printf %s 'a\'; echo "\\ it's" \\'`
  expect(after(given("shop", { command }))).toEqual(["shop", command])
  // Between single quotes fish reads a backslash before a quote as one letter, so none may stand inside them.
  const quoted = Ssh.command("shop", { command }).split(" -- 'shop' ")[1]!
  const parts = quoted.match(/'[^']*'|\\./g) ?? []
  expect(parts.join("")).toBe(quoted)
  expect(parts.filter((part) => part.startsWith("'") && part.includes("\\"))).toEqual([])
})

test("a host is a host, never an option or a command", () => {
  const ok = Schema.is(Terminals.Host)

  for (const host of ["shop", "me@shop", "me@10.0.0.2:22", "a-b.example.com"]) expect(ok(host)).toBe(true)
  for (const host of ["", "-oProxyCommand=id", "me@-x", "a b", "a;id", "$(id)", "a'b", "me@shop:", "a\nb"])
    expect(ok(host)).toBe(false)
})
