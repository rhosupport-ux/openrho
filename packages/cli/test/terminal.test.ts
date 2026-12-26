import { execFileSync } from "node:child_process"
import { existsSync } from "node:fs"
import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { afterAll, beforeAll, expect, test } from "bun:test"
import { binaryPath } from "@opencode/pty"
import { isolatedEnv } from "./fixture/environment"

// The real command in a real window: an outer tmux of the test's own is that window, and what is opened in it is a window
// of an inner one. Neither is the tmux of whoever runs this.
const entry = path.join(import.meta.dir, "../src/index.ts")
const binary = process.platform === "win32" ? undefined : (process.env.OPENRHO_PTY_BIN ?? binaryPath)
const ready = (() => {
  try {
    return binary !== undefined && existsSync(binary) && execFileSync("tmux", ["-V"]).length > 0
  } catch {
    return false
  }
})()
const real = ready ? test : test.skip

let root = ""
let env: Record<string, string | undefined> = {}
let server: Bun.Subprocess<"ignore", "pipe", "ignore"> | undefined
let address = ""

const tmux = (place: "outer" | "inner", ...args: string[]) =>
  execFileSync("tmux", ["-f", "/dev/null", ...args], {
    encoding: "utf8",
    env: { ...env, TMUX: undefined, TMUX_TMPDIR: path.join(root, place) } as NodeJS.ProcessEnv,
  }).trimEnd()
const screen = () => tmux("outer", "capture-pane", "-p", "-t", "=desk:")
const keys = (...sent: string[]) => tmux("outer", "send-keys", "-t", "=desk:", ...sent)
const rho = (...args: string[]) => [process.execPath, "run", entry, ...args].map((arg) => `'${arg}'`).join(" ")

async function until(look: () => boolean) {
  while (!look()) await Bun.sleep(50)
}
const command = async (...args: string[]) => {
  const child = Bun.spawn([process.execPath, "run", entry, "terminal", ...args, "--server", address], {
    env,
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
  })
  const [out, error] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text()])
  return { out: out + error, code: await child.exited }
}

beforeAll(async () => {
  if (!ready) return
  root = await fs.mkdtemp(path.join(os.tmpdir(), "rho-terminal-"))
  await Promise.all(["outer", "inner"].map((place) => fs.mkdir(path.join(root, place))))
  env = isolatedEnv(root, {
    OPENRHO_PASSWORD: "secret",
    OPENRHO_PTY_BIN: binary,
    SHELL: "/bin/sh",
    TMUX: undefined,
    TMUX_PANE: undefined,
    TMUX_TMPDIR: path.join(root, "inner"),
  })
  server = Bun.spawn([process.execPath, "run", entry, "serve", "--port", "0"], {
    env,
    stdin: "ignore",
    stdout: "pipe",
    stderr: "ignore",
  })
  const reader = server.stdout.getReader()
  let said = ""
  while (!address) {
    const part = await reader.read()
    if (part.done) throw new Error(`The server ended: ${said}`)
    said += new TextDecoder().decode(part.value)
    address = /http:\/\/127\.0\.0\.1:\d+/.exec(said)?.[0] ?? ""
  }
  reader.releaseLock()
}, 120_000)

afterAll(async () => {
  if (!ready) return
  server?.kill()
  await server?.exited
  for (const place of ["outer", "inner"] as const)
    try {
      tmux(place, "kill-server")
    } catch {}
  await fs.rm(root, { recursive: true, force: true })
})

real(
  "a short name opens its tmux window in this one: typed into, left running, and there again",
  async () => {
    tmux("inner", "new-session", "-d", "-s", "hq", "-n", "one", "-x", "100", "-y", "30", "sh")
    tmux("inner", "new-window", "-d", "-t", "=hq:", "-n", "claude", "sh")
    expect((await command("claude-a", "--tmux", "hq:claude")).out).toContain("claude-a is saved.")
    const list = await command()
    expect(list.out).toMatch(/claude-a +done +hq:claude +sh/)

    tmux("outer", "new-session", "-d", "-s", "desk", "-x", "72", "-y", "18", "sh")
    // The bare form, as a person types it.
    keys(rho("claude-a", "--server", address), "Enter")
    const shown = () => tmux("inner", "list-clients", "-F", "#{window_name} #{client_width}x#{client_height}")
    await until(() => shown() === "claude 72x18")
    keys("echo in-$((40+2))", "Enter")
    await until(() => screen().includes("in-42"))
    expect(tmux("inner", "capture-pane", "-p", "-t", "=hq:claude")).toContain("in-42")
    expect(tmux("inner", "capture-pane", "-p", "-t", "=hq:one")).not.toContain("in-42")
    // Nothing of ours is on that screen, not even a line.
    expect(screen()).not.toMatch(/rho|claude-a/)

    // The window grows, and the terminal with it.
    tmux("outer", "resize-window", "-t", "=desk:", "-x", "90", "-y", "24")
    await until(() => shown() === "claude 90x24")

    keys("C-]")
    await until(() => screen().includes("claude-a goes on. Back in: rho claude-a"))
    // The shell it was started from works as before, and the window it showed was typed nothing.
    keys("echo out-$((1+1))", "Enter")
    await until(() => screen().includes("out-2"))
    expect(tmux("inner", "list-windows", "-t", "=hq", "-F", "#{window_name}")).toBe("one\nclaude")

    keys(rho("terminal", "claude-a", "--server", address), "Enter")
    await until(
      () =>
        screen()
          .split("\n")
          .some((line) => line === "in-42") && !screen().includes("Back in"),
    )
    // As a window sends Ctrl+] once a program has switched on the newer key protocol.
    keys("-l", "\x1b[93;5u")
    await until(() => screen().includes("claude-a goes on. Back in: rho claude-a"))

    keys("clear", "Enter")
    await until(() => !screen().includes("Back in"))
    keys(rho("claude-a", "--server", address), "Enter")
    await until(() => shown() === "claude 90x24")
    keys("exit", "Enter")
    await until(() => screen().includes("claude-a ended."))
  },
  90_000,
)

real(
  "from inside itself it says so, and an unknown name says how to make one",
  async () => {
    tmux("inner", "new-session", "-d", "-s", "loop", "-x", "110", "-y", "30", "sh")
    await command("self", "--tmux", "loop")
    const inside = () => tmux("inner", "capture-pane", "-p", "-J", "-t", "=loop:")
    tmux("inner", "send-keys", "-t", "=loop:", rho("terminal", "self", "--server", address), "Enter")
    await until(() => inside().includes("This is self already"))
    const unknown = await command("nobody")
    expect(unknown.code).not.toBe(0)
    expect(unknown.out).toContain('No terminal is called "nobody"')
    expect((await command("self", "--forget")).out).toContain("Forgot self. Its terminal goes on.")
    expect((await command()).out).not.toContain("self ")
  },
  90_000,
)

real(
  "a mistyped command ends in the help: no server is asked for what is no name, and one that is not there is no error",
  async () => {
    let asked = 0
    const listener = Bun.serve({
      port: 0,
      hostname: "127.0.0.1",
      fetch: () => {
        asked++
        return new Response(null, { status: 500 })
      },
    })
    try {
      tmux("outer", "new-session", "-d", "-s", "typo", "-x", "110", "-y", "60", "sh")
      const seen = () => tmux("outer", "capture-pane", "-p", "-J", "-t", "=typo:")
      const type = (...args: string[]) => tmux("outer", "send-keys", "-t", "=typo:", rho(...args), "Enter")
      type("log+in", "--server", `http://127.0.0.1:${listener.port}`)
      await until(() => seen().includes('No directory or command named "log+in"'))
      expect(asked).toBe(0)
      type("logn", "--server", "http://127.0.0.1:1")
      await until(() => seen().includes('No directory or command named "logn"'))
    } finally {
      await listener.stop(true)
    }
  },
  60_000,
)
