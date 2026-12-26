import { execFileSync } from "node:child_process"
import { existsSync } from "node:fs"
import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { binaryPath } from "@opencode/pty"
import type { Terminals } from "@openrho/schema/terminals"
import { Effect, Exit, Scope } from "effect"
import { HttpServer } from "effect/http"
import { it } from "../../core/test/lib/effect"
import { HttpApi } from "effect/http-api"
import { Api } from "../src/api"
import { PairedDevices } from "../src/paired-devices"
import { ServerProcess } from "../src/process"

// A real server, the real terminal program and a real tmux of its own (TMUX_TMPDIR), never the one of whoever runs this.
const binary = process.platform === "win32" ? undefined : (process.env.OPENRHO_PTY_BIN ?? binaryPath)
const hasTmux = (() => {
  try {
    return execFileSync("tmux", ["-V"]).length > 0
  } catch {
    return false
  }
})()
const live = binary !== undefined && existsSync(binary) ? it.live : it.live.skip
const withTmux = hasTmux ? live : it.live.skip

const kept = { ...process.env }
let root = ""
beforeAll(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), "rho-terminals-"))
  await fs.mkdir(path.join(root, "tmux"))
  delete process.env.TMUX
  if (binary) process.env.OPENRHO_PTY_BIN = binary
  process.env.SHELL = "/bin/sh"
  process.env.TMUX_TMPDIR = path.join(root, "tmux")
})
afterAll(async () => {
  if (hasTmux) tmuxQuiet("kill-server")
  for (const key of ["OPENRHO_PTY_BIN", "SHELL", "TMUX_TMPDIR", "TMUX"])
    if (kept[key] === undefined) delete process.env[key]
    else process.env[key] = kept[key]
  await fs.rm(root, { recursive: true, force: true })
})

const tmux = (...args: string[]) => execFileSync("tmux", ["-f", "/dev/null", ...args], { encoding: "utf8" }).trimEnd()
const tmuxQuiet = (...args: string[]) => {
  try {
    execFileSync("tmux", args, { stdio: "ignore" })
  } catch {}
}
const sessions = () => tmux("list-sessions", "-F", "#{session_name}").split("\n")

let count = 0
const options = () => {
  const dir = path.join(root, `server-${++count}`)
  return {
    hostname: "127.0.0.1",
    port: 0,
    password: "secret",
    app: { version: "test-version" },
    database: { path: `${dir}.db` },
    pty: { root: `${dir}-pty` },
    fs: { filewatcher: false },
  }
}
const start = (given = options()) =>
  ServerProcess.start<never, never>(given).pipe(Effect.map((server) => api(HttpServer.formatAddress(server.address))))

const basic = (password: string) => `Basic ${btoa(`opencode:${password}`)}`
type Answer = { readonly status: number; readonly body: any }

const api = (base: string, password = "secret") => {
  const call = async (method: string, at: string, body?: unknown): Promise<Answer> => {
    const response = await fetch(`${base}${at}`, {
      method,
      headers: {
        authorization: basic(password),
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const text = await response.text()
    return { status: response.status, body: text ? JSON.parse(text) : undefined }
  }
  const at = "/api/experimental/terminals"
  const list = async (): Promise<Terminals.List> => (await call("GET", at)).body.data
  const open = async (body: Terminals.OpenInput): Promise<Terminals.Tile & { id: string }> => {
    const answer = await call("POST", `${at}/open`, body)
    if (answer.status !== 200) throw new Error(JSON.stringify(answer))
    return answer.body.data
  }
  const numbers = new Map<string, number>()
  const type = (id: string, viewer: string, text: string, size = { cols: 80, rows: 24 }, n?: number) => {
    const next = n ?? (numbers.get(viewer) ?? 0) + 1
    numbers.set(viewer, next)
    return call("POST", `${at}/${id}/input`, { viewer, n: next, data: Buffer.from(text).toString("base64"), ...size })
  }
  return {
    base,
    at,
    call,
    list,
    open,
    type,
    events: async () => {
      const abort = new AbortController()
      const response = await fetch(`${base}/api/event`, {
        headers: { authorization: basic(password) },
        signal: abort.signal,
      })
      let text = ""
      void (async () => {
        for await (const part of response.body!) text += Buffer.from(part).toString()
      })().catch(() => {})
      await until(() => text.includes("server.connected"))
      return { text: () => text, close: () => abort.abort() }
    },
    stream: (id: string, viewer: string, after?: number) =>
      view(base, password, `${at}/${id}/stream?viewer=${viewer}${after === undefined ? "" : `&after=${after}`}`),
  }
}

/** One open viewer, as a phone is one: it keeps every event and what they draw. */
async function view(base: string, password: string, at: string) {
  const abort = new AbortController()
  const response = await fetch(`${base}${at}`, { headers: { authorization: basic(password) }, signal: abort.signal })
  if (!response.ok) throw Object.assign(new Error(await response.text()), { status: response.status })
  const events: Terminals.StreamEvent[] = []
  const state = { text: "", over: false }
  const reader = response.body!.getReader()
  void (async () => {
    const decoder = new TextDecoder()
    let pending = ""
    while (true) {
      const part = await reader.read().catch(() => ({ done: true as const, value: undefined }))
      if (part.done) break
      pending += decoder.decode(part.value, { stream: true })
      while (pending.includes("\n\n")) {
        const frame = pending.slice(0, pending.indexOf("\n\n"))
        pending = pending.slice(frame.length + 2)
        const data = frame.split("\n").find((line) => line.startsWith("data: "))
        if (!data) continue
        const event = JSON.parse(data.slice(6)) as Terminals.StreamEvent
        events.push(event)
        if (event.type === "output") state.text += Buffer.from(event.data, "base64").toString("latin1")
      }
    }
    state.over = true
  })()
  return { events, state, close: () => abort.abort() }
}

/** Looks again until it is so; what never comes ends with the test's own time. */
async function until<A>(look: () => A | Promise<A>): Promise<NonNullable<A>> {
  while (true) {
    const found = await look()
    if (found) return found as NonNullable<A>
    await Bun.sleep(30)
  }
}
const run = <A>(body: (server: ReturnType<typeof api>) => Promise<A>) =>
  Effect.gen(function* () {
    const server = yield* start()
    return yield* Effect.promise(() => body(server))
  })
const tile = async (server: ReturnType<typeof api>, key: string) =>
  (await server.list()).terminals.find((item) => item.key === key)

describe("the person's own terminals", () => {
  live(
    "a shell without a chat: typed into, seen, and no chat's list or reading meets it",
    () =>
      run(async (server) => {
        const shell = await server.open({ size: { cols: 70, rows: 20 } })
        const phone = await server.stream(shell.id, "phone")
        expect((await server.type(shell.id, "phone", "echo it-$((40+2))\r", { cols: 60, rows: 15 })).status).toBe(204)
        await until(() => phone.state.text.includes("it-42"))
        const now = await until(async () => {
          const found = await tile(server, shell.key)
          return found?.lines.some((line) => line === "it-42") && found
        })
        expect(now).toMatchObject({ id: shell.id, state: "done", cols: 60, rows: 15, folder: os.homedir() })
        expect((await server.call("GET", "/api/experimental/persistent-pty")).body.data).toEqual([])
        expect((await server.call("GET", "/api/experimental/session/ses_other/terminal/read")).body.data).toBeNull()
        phone.close()
      }),
    30_000,
  )

  live(
    "needs you: a bell turns the sign, looking does not, typing does",
    () =>
      run(async (server) => {
        const it = await server.open({ command: "while read line; do printf 'ready\\a'; done" })
        const viewer = await server.stream(it.id, "a")
        await server.type(it.id, "a", "go\r")
        await until(() => viewer.events.some((event) => event.type === "state" && event.terminal.state === "needs_you"))
        const second = await server.stream(it.id, "b")
        expect((await tile(server, it.key))?.state).toBe("needs_you")
        await server.type(it.id, "b", "x")
        await until(async () => (await tile(server, it.key))?.state === "working")
        await until(async () => (await tile(server, it.key))?.state === "quiet")
        viewer.close()
        second.close()
      }),
    30_000,
  )

  live(
    "a connection that breaks goes on from the last place, without a letter twice",
    () =>
      run(async (server) => {
        const it = await server.open({ command: 'stty -echo; while read line; do echo "<$line>"; done' })
        const first = await server.stream(it.id, "a")
        const begin = first.events
        await until(() => begin.some((event) => event.type === "reset"))
        expect(begin.map((event) => event.type).slice(0, 2)).toEqual(["pane", "reset"])
        await server.type(it.id, "a", "one\r")
        await until(() => first.state.text.includes("<one>"))
        const last = first.events.findLast((event) => event.type === "output")!
        first.close()
        await server.type(it.id, "a", "two\r")
        await until(async () => (await tile(server, it.key))?.lines.includes("<two>"))
        const again = await server.stream(it.id, "a", last.type === "output" ? last.seq : 0)
        await until(() => again.state.text.includes("<two>"))
        expect(again.state.text).not.toContain("<one>")
        expect(again.events.some((event) => event.type === "reset")).toBe(false)
        const pane = again.events[0]
        const output = again.events.find((event) => event.type === "output")!
        // The old output ends exactly at the place the first event names, so the phone knows when to answer again.
        expect(pane.type === "pane" && output.type === "output" && pane.terminal.lastSeq).toBe(
          output.type === "output" ? output.seq : -1,
        )
        const strange = await server.stream(it.id, "c", 99_999_999)
        await until(() => strange.events.some((event) => event.type === "reset"))
        again.close()
        strange.close()
      }),
    30_000,
  )

  live(
    "the same number is typed once, also when it comes twice at the same time",
    () =>
      run(async (server) => {
        const it = await server.open({ command: 'stty -echo; while read line; do echo "<$line>"; done' })
        const viewer = await server.stream(it.id, "a")
        await Promise.all([1, 1, 1].map((n) => server.type(it.id, "a", "once\r", undefined, n)))
        await server.type(it.id, "a", "end\r", undefined, 2)
        await until(() => viewer.state.text.includes("<end>"))
        expect(viewer.state.text.match(/<once>/g)).toHaveLength(1)
        viewer.close()
      }),
    30_000,
  )

  live(
    "the size is the one of who typed last, told in its place in the output, with the modes",
    () =>
      run(async (server) => {
        const it = await server.open({
          command: "printf '\\033[?1h\\033[?2004h\\033[?1049h'; while read line; do stty size; done",
          size: { cols: 100, rows: 30 },
        })
        const desk = await server.stream(it.id, "desk")
        const phone = await server.stream(it.id, "phone")
        await server.type(it.id, "phone", "\r", { cols: 44, rows: 20 })
        await until(() => desk.state.text.includes("20 44"))
        const resize = await until(() => desk.events.find((event) => event.type === "resize"))
        expect(resize).toMatchObject({ cols: 44, rows: 20 })
        expect(desk.events.indexOf(resize)).toBeLessThan(
          desk.events.findIndex(
            (event) => event.type === "output" && Buffer.from(event.data, "base64").toString().includes("20 44"),
          ),
        )
        const fresh = await server.stream(it.id, "fresh")
        const reset = await until(() => fresh.events.find((event) => event.type === "reset"))
        const screen = reset.type === "reset" ? Buffer.from(reset.checkpoint, "base64").toString() : ""
        for (const mode of ["?1h", "?2004h", "?1049h"]) expect(screen).toContain(mode)
        ;[desk, phone, fresh].forEach((item) => item.close())
      }),
    30_000,
  )

  live(
    "a name whose terminal is open is not given to another machine: what is typed would go to the first",
    () =>
      run(async (server) => {
        const set = (name: string, target: Terminals.Target) => server.call("PUT", `${server.at}/names/${name}`, target)
        const saved = async () => (await server.call("GET", `${server.at}/names`)).body.data
        const first = { command: "while read line; do echo one; done" }
        expect((await set("shop", first)).status).toBe(200)
        const it = await server.open({ name: "shop" })

        const other = await set("shop", { host: "me@two" })
        expect(other.status).toBe(400)
        expect(other.body.message).toBe('"shop" is open and runs something else. End it first, or take another name')
        expect(await saved()).toMatchObject([{ name: "shop", target: first }])
        // The same once more is no other one, and forgetting the name does not free it while it runs.
        expect((await set("shop", { ...first, cwd: os.tmpdir() })).status).toBe(200)
        await server.call("DELETE", `${server.at}/names/shop`)
        expect((await set("shop", { command: "date" })).status).toBe(400)

        await server.call("POST", `${server.at}/${it.id}/stop`, {})
        await until(async () => (await set("shop", { host: "me@two" })).status === 200)
        expect(await saved()).toMatchObject([{ name: "shop", target: { host: "me@two" } }])
      }),
    30_000,
  )

  live(
    "another machine: a window of tmux is refused rather than another one opened, and no host is said in words",
    () =>
      run(async (server) => {
        const target = { host: "me@two", tmux: { session: "hq", window: "claude" } }
        const window = await server.call("PUT", `${server.at}/names/shop`, target)
        expect([window.status, window.body.message]).toEqual([
          400,
          "On another machine name only the session of tmux, not a window in it",
        ])
        expect((await server.call("POST", `${server.at}/open`, target)).status).toBe(400)
        const none = await server.call("PUT", `${server.at}/names/shop`, { host: "ssh -p 2222 me@two" })
        expect(none.status).toBe(400)
        expect(none.body.message).toContain("Another machine is written like me@my-server or me@my-server:2222")
        expect(JSON.stringify(none.body)).not.toContain("RegExp")
        expect((await server.call("GET", `${server.at}/names`)).body.data).toEqual([])
      }),
    30_000,
  )

  live(
    "a program that ends says how, and is not opened by its old number again",
    () =>
      run(async (server) => {
        // It ends before anybody can look: why it did is still told, by its name.
        await server.call("PUT", `${server.at}/names/quick`, { command: "echo cannot go in; exit 255" })
        await server.open({ name: "quick" })
        const quick = async () => (await server.call("GET", `${server.at}/names`)).body.data[0]
        await until(async () => (await quick()).last !== undefined)
        expect((await quick()).last).toMatchObject({ state: "stopped", exitCode: 255 })
        expect((await quick()).last.lines.at(-1)).toBe("cannot go in")

        const bad = await server.open({ command: "read line; exit 3" })
        const viewer = await server.stream(bad.id, "a")
        await server.type(bad.id, "a", "\r")
        const exit = await until(() => viewer.events.find((event) => event.type === "exit"))
        expect(exit).toMatchObject({ terminal: { state: "stopped", exitCode: 3 } })
        await until(() => viewer.state.over)
        expect((await server.type(bad.id, "a", "x")).body).toMatchObject({ kind: "terminal_ended" })
        const none = await server.call("POST", `${server.at}/pty_persistent_999/input`, {
          viewer: "a",
          n: 1,
          data: "eA==",
          cols: 80,
          rows: 24,
        })
        expect([none.status, none.body.kind]).toEqual([404, "terminal_gone"])
      }),
    30_000,
  )

  live(
    "a program that does not read: refused, not piled up, and the number may come again",
    () =>
      run(async (server) => {
        const it = await server.open({ command: "stty raw -echo; sleep 600" })
        const big = "x".repeat(32 * 1024)
        const answers = await Promise.all(
          Array.from({ length: 12 }, (_, i) => server.type(it.id, `v${i}`, big, undefined, 1)),
        )
        expect(answers.some((answer) => answer.status === 429)).toBe(true)
        expect((await server.type(it.id, "a", "x".repeat(32 * 1024 + 1))).status).toBe(400)
        expect((await server.call("POST", `${server.at}/${it.id}/stop`, {})).status).toBe(204)
      }),
    40_000,
  )

  live(
    "the same name opened three times at once is one terminal",
    () =>
      run(async (server) => {
        await server.call("PUT", `${server.at}/names/twice`, { command: "cat" })
        const all = await Promise.all([1, 2, 3].map(() => server.open({ name: "twice" })))
        expect(new Set(all.map((item) => item.id)).size).toBe(1)
        expect((await server.list()).terminals).toHaveLength(1)
      }),
    30_000,
  )

  live(
    "a chat's own terminal does not open through this door",
    () =>
      run(async (server) => {
        const chat = (
          await server.call("POST", "/api/experimental/session/ses_chat/terminal", {
            command: "/bin/cat",
            args: [],
            cwd: root,
            title: "chat",
            env: {},
          })
        ).body.data
        expect((await server.type(chat.id, "a", "x")).status).toBe(404)
        expect((await server.list()).terminals.some((item) => item.id === chat.id)).toBe(false)
      }),
    30_000,
  )
})

describe("tmux", () => {
  const fresh = (session: string, ...windows: string[]) => {
    tmuxQuiet("kill-session", "-t", `=${session}`)
    tmux("new-session", "-d", "-s", session, "-n", windows[0], "-x", "120", "-y", "40", "sh")
    for (const window of windows.slice(1)) tmux("new-window", "-d", "-t", `=${session}:`, "-n", window, "sh")
  }

  withTmux(
    "windows stand there by themselves; a name opens one; two of one session show two windows",
    () =>
      run(async (server) => {
        fresh("hq", "one", "two", "three")
        await server.call("PUT", `${server.at}/names/claude-a`, { tmux: { session: "hq", window: "two" } })
        const before = await server.list()
        expect(before.tmux).toBe("ready")
        expect(
          before.terminals
            .filter((item) => item.tmux?.session === "hq")
            .map((item) => [item.tmux?.window, item.name, item.id]),
        ).toEqual([
          ["one", undefined, undefined],
          ["two", "claude-a", undefined],
          ["three", undefined, undefined],
        ])
        const two = await server.open({ name: "claude-a", size: { cols: 50, rows: 20 } })
        const one = await server.open({ tmux: { session: "hq", window: "one" }, size: { cols: 90, rows: 25 } })
        expect((await server.open({ name: "claude-a" })).id).toBe(two.id)
        const [a, b] = [await server.stream(two.id, "a"), await server.stream(one.id, "b")]
        await server.type(two.id, "a", "echo in-$((1+1))\r", { cols: 50, rows: 20 })
        await until(() => a.state.text.includes("in-2"))
        expect(b.state.text).not.toContain("in-2")
        expect(tmux("list-windows", "-t", "=hq", "-F", "#{window_name} #{window_width}")).toBe(
          "one 90\ntwo 50\nthree 120",
        )
        expect((await server.list()).terminals.filter((item) => item.tmux?.session === "hq")).toHaveLength(3)
        a.close()
        b.close()
        expect((await server.call("POST", `${server.at}/${two.id}/stop`, {})).status).toBe(204)
        await until(() => sessions().filter((name) => name.startsWith("openrho_")).length === 1)
        expect(tmux("list-windows", "-t", "=hq", "-F", "#{window_name}")).toBe("one\ntwo\nthree")
        await server.call("POST", `${server.at}/${one.id}/stop`, { end: true })
        await until(() => tmux("list-windows", "-t", "=hq", "-F", "#{window_name}") === "two\nthree")
      }),
    40_000,
  )

  withTmux(
    "a name given to one window stays with it: beside another of the same name, renamed, and never moves to the other",
    () =>
      run(async (server) => {
        fresh("twins", "claude", "claude", "other")
        const ids = tmux("list-windows", "-t", "=twins", "-F", "#{window_id}").split("\n")
        const named = async () =>
          (await server.list()).terminals
            .filter((item) => item.tmux?.session === "twins")
            .map((item) => [ids.indexOf(item.key.slice(item.key.lastIndexOf(":") + 1)), item.name])
            .toSorted()
        const key = (id: string) => `tmux:twins:${id}`
        const second = { tmux: { session: "twins", window: ids[1]! } }
        expect((await server.call("PUT", `${server.at}/names/claude-a`, second)).status).toBe(200)
        const holds = [
          [0, undefined],
          [1, "claude-a"],
          [2, undefined],
        ]
        expect(await named()).toEqual(holds)
        expect((await server.open({ name: "claude-a" })).key).toBe(key(ids[1]!))

        // tmux calls a window after its program unless it is told not to.
        tmux("rename-window", "-t", ids[1]!, "sleep")
        expect(await named()).toEqual(holds)
        expect((await server.open({ name: "claude-a" })).key).toBe(key(ids[1]!))

        // Its window is closed: the name does not go over to the other one that is called the same.
        tmux("kill-window", "-t", ids[1]!)
        await until(async () => (await named()).length === 2)
        expect(await named()).toEqual([holds[0], holds[2]])
        expect((await server.call("POST", `${server.at}/open`, { name: "claude-a" })).body.kind).toBe("terminal_gone")
      }),
    40_000,
  )

  withTmux(
    "a named window that is gone is started again by its command, and tmux started anew is read by the window's name",
    () =>
      run(async (server) => {
        fresh("again", "main", "work")
        const id = () => tmux("list-windows", "-t", "=again", "-F", "#{window_name} #{window_id}")
        const number = (name: string) => new RegExp(`^${name} (@\\d+)$`, "m").exec(id())?.[1]
        const target = { tmux: { session: "again", window: number("work")! }, command: "exec sh" }
        await server.call("PUT", `${server.at}/names/shop`, target)
        tmux("kill-window", "-t", number("work")!)
        const made = await server.open({ name: "shop" })
        expect(made.key).toBe(`tmux:again:${number("work")}`)
        tmux("rename-window", "-t", number("work")!, "vim")
        // Opened again it is the same one, not one more.
        expect((await server.open({ name: "shop" })).id).toBe(made.id)
        await server.call("POST", `${server.at}/${made.id}/stop`, {})

        tmux("kill-server")
        await Bun.sleep(1_100)
        // Other numbers now: the old one's is another window's.
        fresh("filler", ...Array.from({ length: 8 }, (_, at) => `f${at}`))
        fresh("again", "main", "work")
        expect((await server.open({ name: "shop" })).key).toBe(`tmux:again:${number("work")}`)
        tmux("rename-window", "-t", number("work")!, "vim")
        expect((await server.list()).terminals.find((item) => item.name === "shop")?.tmux?.window).toBe("vim")
      }),
    40_000,
  )

  withTmux(
    "when the program in a window ends, or its session is closed, the terminal ends: it never shows another window",
    () =>
      run(async (server) => {
        fresh("ends", "one", "two")
        // A person may have set that a closed session leads to the next one. Not here.
        tmux("set-option", "-g", "detach-on-destroy", "off")
        const two = await server.open({ tmux: { session: "ends", window: "two" } })
        const view = await server.stream(two.id, "a")
        await server.type(two.id, "a", "exit\r")
        await until(() => view.events.some((event) => event.type === "exit"))
        const typed = await server.type(two.id, "a", "echo wrong-place\r")
        expect(typed.body).toMatchObject({ kind: "terminal_ended" })
        expect(tmux("capture-pane", "-p", "-t", "=ends:one")).not.toContain("wrong-place")
        expect(tmux("list-windows", "-t", "=ends", "-F", "#{window_name}")).toBe("one")

        fresh("whole", "one", "two")
        const one = await server.open({ tmux: { session: "whole", window: "one" } })
        const other = await server.stream(one.id, "a")
        tmux("kill-session", "-t", "=whole")
        await until(() => other.events.some((event) => event.type === "exit"))
        await until(() => !tmux("list-sessions", "-F", "#{session_name}").includes("openrho_"))
      }),
    40_000,
  )

  withTmux(
    "closing a view types nothing into the person's windows, and ending one leaves the others",
    () =>
      run(async (server) => {
        const heard = (name: string) => fs.readFile(path.join(root, `heard-${name}`), "latin1")
        const listen = (name: string) => `stty raw -echo; exec cat > ${path.join(root, `heard-${name}`)}`
        for (const round of [0, 1, 2, 3, 4, 5]) {
          const session = `close${round}`
          tmux("new-session", "-d", "-s", session, "-n", "one", listen(`${round}-one`))
          tmux("new-window", "-d", "-t", `=${session}:`, "-n", "two", listen(`${round}-two`))
          const one = await server.open({ tmux: { session, window: "one" } })
          await Bun.sleep(300)
          await server.call("POST", `${server.at}/${one.id}/stop`, { end: round > 2 })
          await Bun.sleep(300)
          expect([await heard(`${round}-one`), await heard(`${round}-two`)]).toEqual(["", ""])
          expect(tmux("list-windows", "-t", `=${session}`, "-F", "#{window_name}")).toBe(round > 2 ? "two" : "one\ntwo")
        }
      }),
    40_000,
  )

  withTmux(
    "a bell shows on its own window only, open or not, and goes with the answer",
    () =>
      run(async (server) => {
        fresh("bells", "one", "two")
        const key = async (window: string) =>
          (await server.list()).terminals.find((item) => item.tmux?.session === "bells" && item.tmux.window === window)!
        const one = await server.open({ tmux: { session: "bells", window: "one" } })
        tmux("send-keys", "-t", "=bells:two", "printf '\\a'", "Enter")
        await until(async () => (await key("two")).state === "needs_you")
        expect((await key("one")).state).toBe("done")
        const two = await server.open({ tmux: { session: "bells", window: "two" } })
        expect(two.state).toBe("needs_you")
        await server.type(two.id, "a", "\r")
        await until(async () => (await key("two")).state === "done")
        await until(() => tmux("list-windows", "-t", "=bells", "-F", "#{window_bell_flag}") === "0\n0")
        await server.call("POST", `${server.at}/${two.id}/stop`, {})
        expect((await key("two")).state).toBe("done")
        expect(one.key).not.toBe(two.key)
      }),
    40_000,
  )

  withTmux(
    "a name with a command starts what is not there; without one it says so",
    () =>
      run(async (server) => {
        tmuxQuiet("kill-session", "-t", "=later")
        tmuxQuiet("kill-session", "-t", "=half;")
        // tmux takes a last ";" as the end of its own command.
        await server.call("PUT", `${server.at}/names/half`, {
          tmux: { session: "half;", window: "w;" },
          command: "echo with-half; cat;",
        })
        const half = await server.open({ name: "half" })
        await until(async () => (await tile(server, half.key))?.lines.includes("with-half"))
        await server.call("PUT", `${server.at}/names/codex`, {
          tmux: { session: "later", window: "codex" },
          command: "echo hello-codex; exec sh",
        })
        await server.call("PUT", `${server.at}/names/lost`, { tmux: { session: "nowhere" } })
        const codex = await server.open({ name: "codex" })
        await until(async () => (await tile(server, codex.key))?.lines.includes("hello-codex"))
        expect(codex.tmux).toMatchObject({ session: "later", window: "codex" })
        // By its number it cannot be started: the new one would get another number, one more at each try.
        await server.call("PUT", `${server.at}/names/ninth`, {
          tmux: { session: "later", window: "9" },
          command: "cat",
        })
        for (const _ of [1, 2])
          expect((await server.call("POST", `${server.at}/open`, { name: "ninth" })).body.kind).toBe("terminal_gone")
        expect(tmux("list-windows", "-t", "=later", "-F", "#{window_name}")).toBe("codex")
        const lost = await server.call("POST", `${server.at}/open`, { name: "lost" })
        expect([lost.status, lost.body.kind]).toEqual([404, "terminal_gone"])
        expect(lost.body.message).toContain('"nowhere"')
        expect((await server.call("POST", `${server.at}/open`, { name: "nobody" })).body.kind).toBe("name_unknown")
        expect((await server.call("PUT", `${server.at}/names/${encodeURIComponent("a b")}`, {})).status).toBe(400)
      }),
    40_000,
  )

  withTmux(
    "after the server starts anew it still knows which window each terminal shows",
    () =>
      Effect.gen(function* () {
        fresh("stay", "main")
        const given = options()
        const scope = yield* Scope.make()
        const before = yield* start(given).pipe(Scope.provide(scope))
        const it = yield* Effect.promise(() => before.open({ tmux: { session: "stay" } }))
        const own = yield* Effect.promise(() => before.open({ command: "cat" }))
        const handoff = (yield* Effect.promise(() => before.call("POST", "/api/experimental/persistent-pty/handoff")))
          .body.handoff
        yield* Scope.close(scope, Exit.void)
        const after = yield* start({ ...given, pty: { ...given.pty, handoff } } as typeof given)
        yield* Effect.promise(async () => {
          const now = await after.list()
          expect(now.terminals.find((item) => item.key === it.key)).toMatchObject({
            id: it.id,
            tmux: { session: "stay", window: "main" },
          })
          expect(now.terminals.find((item) => item.key === own.key)?.id).toBe(own.id)
          expect((await after.open({ tmux: { session: "stay" } })).id).toBe(it.id)
        })
      }),
    40_000,
  )
})

describe("a phone", () => {
  test("every route with a terminal or a shell in it is behind the switch", () => {
    const found: string[] = []
    HttpApi.reflect(Api, {
      onGroup: () => {},
      onEndpoint: ({ endpoint }) => {
        if (/pty|shell|terminal/i.test(endpoint.path) && !PairedDevices.isTerminalRoute(endpoint.path))
          found.push(`${endpoint.method} ${endpoint.path}`)
      },
    })
    // The names of the shells that are there, and the switch itself, which only the computer turns.
    expect(found.toSorted()).toEqual(["GET /api/config/shell", "PUT /api/pair/:deviceID/terminals"])
  })

  live(
    "is let in, shown by name while it looks, and shut out of every terminal when its switch is off",
    () =>
      run(async (server) => {
        const wrote = path.join(root, "a-phone-wrote-this")
        const pair = (await server.call("POST", "/api/pair")).body
        const code = pair.code ?? new URL(pair.url ?? pair.urls?.[0]).pathname.split("/").at(-1)
        const session = await (
          await fetch(`${server.base}/auth/connect/${code}`, {
            headers: { accept: "application/json", "x-opencode-device-name": "Somebody%27s%20phone" },
          })
        ).json()
        const phone = api(server.base, session.token ?? session.password)
        const it = await phone.open({ command: "cat" })
        const view = await phone.stream(it.id, "p")
        await until(async () => (await tile(server, it.key))?.phones[0] === "Somebody's phone")
        const device = (await server.call("GET", "/api/pair")).body.devices[0]
        expect(device.terminals).toBe(true)
        expect((await phone.call("PUT", `/api/pair/${device.id}/terminals`, { on: true })).status).toBe(403)
        expect((await server.call("PUT", `/api/pair/${device.id}/terminals`, { on: false })).status).toBe(204)
        await until(() => view.state.over)
        const chat = "/api/experimental/session/ses_x"
        const shut: ReadonlyArray<readonly [string, string, unknown?]> = [
          ["GET", phone.at],
          ["GET", "/api/experimental/%74erminals"],
          ["GET", "/api/experimental/persistent-pty"],
          ["GET", `/api/experimental/persistent-pty/${it.id}/snapshot`],
          ["GET", `${chat}/terminal`],
          ["GET", "/api/pty"],
          ["POST", "/api/pty", { command: "/bin/sh", args: ["-c", `touch ${wrote}`] }],
          ["GET", "/api/shell"],
          ["GET", "/api/shell/sh_x/output"],
          ["POST", "/api/shell", { command: `touch ${wrote}` }],
          ["POST", "/api/session/ses_x/shell", { command: `touch ${wrote}` }],
        ]
        // The router ends an address at `;` as well.
        for (const [method, at, body] of shut)
          for (const end of ["", ";x", "?a=b", ";x?a=b"]) {
            const answer = await phone.call(method, at + end, body)
            expect([method, at + end, answer.status, answer.body?.kind]).toEqual([
              method,
              at + end,
              403,
              "terminals_off",
            ])
          }
        await Bun.sleep(200)
        expect(existsSync(wrote)).toBe(false)
        // Nor does it hear of one: the events hold the whole command.
        const [far, here] = [await phone.events(), await server.events()]
        await server.open({ command: "echo own-words; cat" })
        await server.call("POST", "/api/experimental/session/ses_x/terminal", {
          ...{ command: "/bin/cat", args: ["chat-words"], cwd: root, title: "chat", env: {} },
        })
        await until(() => here.text().includes("chat-words") && here.text().includes("terminals.changed"))
        await until(() => far.text().includes("terminals.changed"))
        await Bun.sleep(200)
        expect(here.text()).not.toContain("own-words")
        expect(far.text()).not.toMatch(/own-words|chat-words|persistent-pty/)
        far.close()
        here.close()
        expect((await phone.call("GET", "/api/health")).status).not.toBe(403)
        expect((await tile(server, it.key))?.phones).toEqual([])
        await server.call("PUT", `/api/pair/${device.id}/terminals`, { on: true })
        expect((await phone.call("GET", phone.at)).status).toBe(200)
      }),
    40_000,
  )
})
