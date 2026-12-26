import { describe, expect, test } from "bun:test"
import { ClaudeWindows } from "@openrho/core/plugin/provider/claude-agent/claude/windows"

const NPM = String.raw`@ECHO off
GOTO start
:find_dp0
SET dp0=%~dp0
EXIT /b
:start
SETLOCAL
CALL :find_dp0
"%dp0%\..\@anthropic-ai\claude-code\bin\claude.exe"   %*
`.replaceAll("\n", "\r\n")

const own = (body: string) => `@echo off\r\n${body}\r\n`

const files: Record<string, string> = {
  "C:\\Users\\sam\\bin\\claude.CMD": own('call "C:\\tools\\node_modules\\.bin\\claude.cmd" %*'),
  "C:\\tools\\node_modules\\.bin\\claude.cmd": NPM,
  "C:\\work\\claude.cmd": own('set CLAUDE_CONFIG_DIR=C:\\work\\account\r\n"C:\\tools\\claude.exe" %*'),
  "C:\\loop\\claude.cmd": own('"%~dp0claude.cmd" %*'),
  "C:\\relative\\claude.cmd": own('"claude.exe" %*'),
}

const program = (file: string) => ClaudeWindows.program(file, (name) => files[name])

describe("the program behind a Windows claude script", () => {
  test("npm's launcher leads to claude.exe", () => {
    expect(program("C:\\tools\\node_modules\\.bin\\claude.cmd")).toBe(
      "C:\\tools\\node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe",
    )
  })

  test("a person's own script in front of npm's is followed too", () => {
    expect(program("C:\\Users\\sam\\bin\\claude.CMD")).toBe(
      "C:\\tools\\node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe",
    )
  })

  test("a script that does more than pass the call on is run as it is", () => {
    for (const file of ["C:\\work\\claude.cmd", "C:\\loop\\claude.cmd", "C:\\relative\\claude.cmd", "C:\\gone.cmd"])
      expect(program(file)).toBe(file)
  })

  test("only a script on Windows needs its own way to start", () => {
    expect(ClaudeWindows.spawn("C:\\work\\claude.cmd", "win32")).toBeFunction()
    expect(ClaudeWindows.spawn("C:\\tools\\claude.exe", "win32")).toBeUndefined()
    expect(ClaudeWindows.spawn("/usr/bin/claude", "linux")).toBeUndefined()
    expect(program("/usr/bin/claude")).toBe("/usr/bin/claude")
  })
})
