import { afterAll, describe, expect, test } from "bun:test"
import { LocalRunner } from "@openrho/core/rho/local-runner"
import { createHash } from "node:crypto"
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { SERVER } from "./fixture/runner-server"

const scratch = mkdtempSync(join(tmpdir(), "runner-"))
const roots: string[] = []

afterAll(async () => {
  for (const root of roots) await LocalRunner.quit(root)
  rmSync(scratch, { recursive: true, force: true })
})

/** A runner that is already installed, in a folder of its own. */
function installed(name: string) {
  const root = join(scratch, name)
  mkdirSync(join(root, "program"), { recursive: true })
  writeFileSync(join(root, "program", "llama-server"), SERVER)
  chmodSync(join(root, "program", "llama-server"), 0o755)
  writeFileSync(
    join(root, "installed.json"),
    JSON.stringify({ version: "b13368", card: "cpu", program: "program/llama-server", skipped: [] }),
  )
  roots.push(root)
  return root
}

const runs = (root: string) =>
  readFileSync(join(root, "program", "llama-server.runs"), "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line) as { args: string[]; cwd: string })

const listed = async (at: LocalRunner.Address) => {
  const answer = await fetch(`${at.origin}/v1/models`, { headers: { authorization: `Bearer ${at.key}` } })
  return ((await answer.json()) as { data: { id: string }[] }).data.map((model) => model.id)
}

/** Something of the person's own that happens to have the number written in state.json. */
const bystander = () => Bun.spawn(["sleep", "30"])

const stateOf = (root: string) =>
  JSON.parse(readFileSync(join(root, "state.json"), "utf8")) as { pid?: number; owner?: number; off?: boolean }

const gone = async (pid: number) => {
  for (let tries = 0; tries < 40; tries++) {
    if (!(await Bun.file(`/proc/${pid}/stat`).exists())) return true
    if ((await Bun.file(`/proc/${pid}/stat`).text()).includes(") Z ")) return true
    await Bun.sleep(50)
  }
  return false
}

const look = (root: string) =>
  Bun.spawn([process.execPath, join(import.meta.dir, "fixture", "runner-look.ts"), root], {
    cwd: join(import.meta.dir, ".."),
    stdout: "inherit",
    stderr: "inherit",
  }).exited

const gguf = (path: string, text = "GGUFxxxx") => {
  mkdirSync(join(path, ".."), { recursive: true })
  writeFileSync(path, text)
  return path
}

describe.skipIf(process.platform === "win32")("running OpenRho's own runner", () => {
  test("only this computer and only with the key; one server, however often it is asked for", async () => {
    const root = installed("start")
    await LocalRunner.addFile(root, gguf(join(scratch, "files", "Small-Q4.gguf")))
    const [first, second] = await Promise.all([LocalRunner.start(root), LocalRunner.start(root)])
    expect(second).toEqual(first)
    expect(await LocalRunner.running(root)).toEqual(first)
    expect(first.origin).toStartWith("http://127.0.0.1:")
    expect((await fetch(`${first.origin}/v1/models`)).status).toBe(401)
    expect(await listed(first)).toEqual(["own.Small-Q4"])
    expect(runs(root)).toHaveLength(1)
    const { args } = runs(root)[0]!
    expect(args).not.toContain(first.key)
    expect(args.slice(0, 2)).toEqual(["--host", "127.0.0.1"])
    expect(args[args.indexOf("--sleep-idle-seconds") + 1]).toBe("300")
    // What a model may think or write is llama.cpp's and the model's own to say.
    expect(args.filter((arg) => /^(-n|--predict|--n-predict|-c|--ctx-size|--reasoning-budget)$/.test(arg))).toEqual([])
  })

  test("stopped stays stopped until it is started again", async () => {
    const root = installed("quit")
    await LocalRunner.addFile(root, gguf(join(scratch, "files", "Stay.gguf")))
    const first = await LocalRunner.start(root)
    await LocalRunner.quit(root)
    expect(await LocalRunner.running(root)).toBeUndefined()
    await expect(listed(first)).rejects.toThrow()
    expect(await LocalRunner.ensure(root)).toBeUndefined()
    await LocalRunner.start(root)
    expect(await LocalRunner.ensure(root)).toBeDefined()
  })

  test("starts by itself only when there is a model to run", async () => {
    const root = installed("ensure")
    expect(await LocalRunner.ensure(root)).toBeUndefined()
    await LocalRunner.addFile(root, gguf(join(scratch, "files", "Now.gguf")))
    expect(await listed((await LocalRunner.ensure(root))!)).toEqual(["own.Now"])
  })

  test("while it is still coming up, nobody is given an address too early and nothing said is lost", async () => {
    const root = installed("slow")
    await LocalRunner.addFile(root, gguf(join(scratch, "files", "Early.gguf")))
    process.env.FAKE_START_MS = "600"
    try {
      const starting = LocalRunner.start(root)
      await Bun.sleep(250)
      const [at, added] = await Promise.all([
        LocalRunner.ensure(root),
        LocalRunner.addFile(root, gguf(join(scratch, "files", "Meanwhile.gguf"))),
      ])
      expect(await listed(at!)).toEqual(["own.Early", added.id])
      await starting

      await LocalRunner.quit(root)
      const again = LocalRunner.start(root).catch(() => undefined)
      await LocalRunner.quit(root)
      await again
      expect(await LocalRunner.running(root)).toBeUndefined()
      expect(await LocalRunner.ensure(root)).toBeUndefined()
    } finally {
      delete process.env.FAKE_START_MS
    }
  })

  test("a server another run left behind is used again, a dead one is not waited for", async () => {
    const root = installed("adopt")
    writeFileSync(join(root, "state.json"), JSON.stringify({ pid: 999_999_999, port: 9, key: "gone" }))
    expect(await LocalRunner.running(root)).toBeUndefined()
    await LocalRunner.addFile(root, gguf(join(scratch, "files", "Again.gguf")))
    expect((await LocalRunner.start(root)).key).not.toBe("gone")
  })

  test("a stranger who answers everything at the old port is not ours and is never given the key", async () => {
    const root = installed("stranger")
    const sent: (string | null)[] = []
    const stranger = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch: (request) => {
        sent.push(request.headers.get("authorization"))
        return Response.json({ data: [] })
      },
    })
    const theirs = bystander()
    const state = JSON.stringify({ pid: theirs.pid, port: stranger.port, key: "secret" })
    writeFileSync(join(root, "state.json"), state)
    expect(await LocalRunner.running(root)).toBeUndefined()
    expect(sent.filter((header) => header !== null)).toEqual([])
    await LocalRunner.quit(root)
    await Bun.sleep(100)
    expect(theirs.exitCode).toBeNull()
    expect(theirs.signalCode).toBeNull()
    expect(stateOf(root)).toEqual({ off: true })
    writeFileSync(join(root, "state.json"), state)
    await LocalRunner.addFile(root, gguf(join(scratch, "files", "Mine.gguf")))
    expect((await LocalRunner.start(root)).origin).not.toEndWith(`:${stranger.port}`)
    theirs.kill()
    stranger.stop(true)
  })

  test("a port is believed only while the number saved with it runs our program", async () => {
    const root = installed("mimic")
    const sent: (string | null)[] = []
    // Behaves like our server: turns away a caller without a key, and takes any key.
    const mimic = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch: (request) => {
        const key = request.headers.get("authorization")
        sent.push(key)
        return key ? Response.json({ data: [] }) : new Response("no", { status: 401 })
      },
    })
    const theirs = bystander()
    for (const pid of [999_999_999, theirs.pid]) {
      writeFileSync(join(root, "state.json"), JSON.stringify({ pid, port: mimic.port, key: "secret" }))
      expect(await LocalRunner.running(root)).toBeUndefined()
    }
    expect(sent).toEqual([])
    theirs.kill()
    mimic.stop(true)
  })

  // Linux only: the test reads /proc to see that a process has ended.
  test.skipIf(process.platform !== "linux")(
    "a runner another engine left is ended by the next one only when that engine is gone",
    async () => {
      const root = installed("orphan")
      await LocalRunner.addFile(root, gguf(join(scratch, "files", "Left.gguf")))
      await LocalRunner.start(root)
      const left = stateOf(root)
      // Its engine (this test) is alive: a second engine that comes and goes leaves it running.
      await look(root)
      expect(await LocalRunner.running(root)).toBeDefined()
      expect(await gone(left.pid!)).toBe(false)
      // Its engine is dead: whoever takes it over ends it.
      writeFileSync(join(root, "state.json"), JSON.stringify({ ...left, owner: 999_999_999 }))
      await look(root)
      expect(await gone(left.pid!)).toBe(true)
    },
  )

  test("a runner that does not start is not tried again until Start or a new list", async () => {
    const root = installed("broken")
    const tried = join(root, "tried")
    writeFileSync(join(root, "program", "llama-server"), `#!/bin/sh\necho x >> "${tried}"\nexit 1\n`)
    const times = () => readFileSync(tried, "utf8").trim().split("\n").length
    await LocalRunner.addFile(root, gguf(join(scratch, "files", "Broken.gguf")))
    expect(await LocalRunner.ensure(root)).toBeUndefined()
    expect(await LocalRunner.ensure(root)).toBeUndefined()
    expect(times()).toBe(1)
    await expect(LocalRunner.start(root)).rejects.toThrow("did not start")
    expect(times()).toBe(2)
    await LocalRunner.addFile(root, gguf(join(scratch, "files", "Another.gguf")))
    await LocalRunner.ensure(root)
    expect(times()).toBe(3)
  })

  test("says so when it is not there to start", async () => {
    await expect(LocalRunner.start(join(scratch, "nothing"))).rejects.toThrow("not on this computer yet")
  })

  test("a file of one's own is listed and forgotten, never deleted; a bad one is refused in words", async () => {
    const root = installed("own")
    const file = gguf(join(scratch, "mine", "My Model v2.gguf"))
    const added = await LocalRunner.addFile(root, file)
    expect(added).toMatchObject({ id: "own.My-Model-v2", name: "My Model v2", own: true, file })
    expect((await LocalRunner.addFile(root, file)).id).toBe(added.id)
    expect((await LocalRunner.addFile(root, gguf(join(scratch, "other", "My Model v2.gguf")))).id).toBe(
      "own.My-Model-v2-2",
    )
    await expect(LocalRunner.addFile(root, "relative.gguf")).rejects.toThrow("whole path")
    await expect(LocalRunner.addFile(root, gguf(join(scratch, "mine", "notes.txt")))).rejects.toThrow(".gguf")
    await expect(LocalRunner.addFile(root, gguf(join(scratch, "mine", "fake.gguf"), "nope"))).rejects.toThrow(
      "not a GGUF",
    )
    await expect(LocalRunner.addFile(root, gguf(join(scratch, "a#b", "x.gguf")))).rejects.toThrow("; or #")
    await expect(LocalRunner.addFile(root, join(scratch, "mine", "gone.gguf"))).rejects.toThrow("no file")
    await LocalRunner.remove(root, added.id)
    expect((await LocalRunner.models(root)).map((model) => model.id)).toEqual(["own.My-Model-v2-2"])
    expect(existsSync(file)).toBe(true)
  })

  test("a model we fetch is checked, listed to the running server, and deleted with its folder", async () => {
    const root = installed("bring")
    const body = new TextEncoder().encode("GGUF the model")
    const picture = new TextEncoder().encode("GGUF the eyes")
    const server = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch: (request) => new Response(request.url.endsWith("mmproj-F16.gguf") ? picture : body),
    })
    const file = (name: string, bytes: Uint8Array) => ({
      name,
      url: `http://127.0.0.1:${server.port}/${name}`,
      bytes: bytes.length,
      sha256: createHash("sha256").update(bytes).digest("hex"),
    })
    await LocalRunner.addFile(root, gguf(join(scratch, "files", "First.gguf")))
    const at = await LocalRunner.start(root)
    const seen: number[] = []
    const model = await LocalRunner.bring(root, {
      id: "maker.Tiny.Q4_K_M",
      name: "Tiny Q4_K_M",
      files: [file("Tiny-Q4_K_M.gguf", body)],
      mmproj: file("mmproj-F16.gguf", picture),
      progress: (here) => seen.push(here),
    })
    server.stop(true)
    expect(model).toMatchObject({ own: false, bytes: body.length + picture.length })
    expect(seen.at(-1)).toBe(body.length + picture.length)
    expect(await listed(at)).toEqual(["own.First", "maker.Tiny.Q4_K_M"])
    // Relative to where the server runs, so no folder of the person's can cut the line short.
    expect(readFileSync(join(root, "models.ini"), "utf8")).toContain(
      "[maker.Tiny.Q4_K_M]\nmodel = maker.Tiny.Q4_K_M/Tiny-Q4_K_M.gguf\nmmproj = maker.Tiny.Q4_K_M/mmproj-F16.gguf\n",
    )
    expect(runs(root)[0]!.cwd).toEndWith(join("bring", "models"))
    await LocalRunner.remove(root, model.id)
    expect(existsSync(join(root, "models", "maker.Tiny.Q4_K_M"))).toBe(false)
    expect(await listed(at)).toEqual(["own.First"])
  })
})
