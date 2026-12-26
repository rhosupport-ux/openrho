import { afterAll, afterEach, describe, expect, test } from "bun:test"
import { LocalModels } from "@openrho/core/rho/local-models"
import { LocalRunner } from "@openrho/core/rho/local-runner"
import { createHash } from "node:crypto"
import { execFileSync } from "node:child_process"
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { SERVER } from "./fixture/runner-server"

const real = globalThis.fetch
const scratch = mkdtempSync(join(tmpdir(), "own-"))
afterEach(() => void (globalThis.fetch = real))
afterAll(async () => {
  await LocalRunner.quit(LocalRunner.home())
  rmSync(LocalRunner.home(), { recursive: true, force: true })
  rmSync(scratch, { recursive: true, force: true })
})

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex")
const model = new TextEncoder().encode("GGUF a small model")
const eyes = new TextEncoder().encode("GGUF its eyes")

/** The runner's program, packed as llama.cpp packs it. */
mkdirSync(join(scratch, "pack", "llama-x"), { recursive: true })
writeFileSync(join(scratch, "pack", "llama-x", "llama-server"), SERVER)
chmodSync(join(scratch, "pack", "llama-x", "llama-server"), 0o755)
execFileSync("tar", ["-czf", join(scratch, "program.tar.gz"), "-C", join(scratch, "pack"), "."])
const program = new Uint8Array(readFileSync(join(scratch, "program.tar.gz")))
const source = {
  from: "https://release.test",
  builds: [
    { card: "cpu" as const, files: [{ name: "program.tar.gz", bytes: program.length, sha256: sha256(program) }] },
  ],
}

/** Hugging Face and the release, made up. The runner on this computer is asked for real. */
const serve = (lfs = true, sent: Uint8Array = program) => {
  const asked: string[] = []
  const file = (rfilename: string, body: Uint8Array) => ({
    rfilename,
    size: body.length,
    ...(lfs ? { lfs: { sha256: sha256(body) } } : {}),
  })
  globalThis.fetch = Object.assign(
    async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input)
      if (url.startsWith("http://127.0.0.1:1")) throw new TypeError("connection refused")
      if (url.startsWith("http://127.0.0.1:")) return real(input, init)
      asked.push(url)
      if (url.startsWith("https://huggingface.co/api/models/me/Tiny-GGUF"))
        return Response.json({
          sha: "abc123",
          siblings: [file("Tiny-Q4_K_M.gguf", model), file("mmproj-F16.gguf", eyes), file("mmproj-Q8_0.gguf", model)],
        })
      if (url === "https://huggingface.co/me/Tiny-GGUF/resolve/abc123/Tiny-Q4_K_M.gguf") return new Response(model)
      if (url === "https://huggingface.co/me/Tiny-GGUF/resolve/abc123/mmproj-F16.gguf") return new Response(eyes)
      if (url === "https://release.test/program.tar.gz") return new Response(sent)
      throw new TypeError("connection refused")
    },
    { preconnect: real.preconnect },
  )
  return asked
}

const settled = async (id: string) => {
  for (;;) {
    const found = (await LocalModels.state()).downloads.find((item) => item.id === id)
    if (found?.state !== "running") return found
    await Bun.sleep(5)
  }
}

const ours = async () => (await LocalModels.state()).runners.find((item) => item.id === "openrho")!
const get = { runner: "openrho", model: "me/Tiny-GGUF", size: "Q4_K_M" } as const

describe.skipIf(process.platform === "win32")("OpenRho's own runner beside Ollama and LM Studio", () => {
  test("not there yet: the screen is told how big it is", async () => {
    const row = await ours()
    expect(row).toMatchObject({ name: "OpenRho", state: "missing", models: 0 })
    expect(row.bytes).toBeGreaterThan(1_000_000)
    expect((await LocalModels.state()).mine).toEqual([])
  })

  test("a file Hugging Face gives no fingerprint for is not fetched", async () => {
    serve(false)
    await expect(LocalModels.download(get, source)).rejects.toThrow("no fingerprint")
  })

  test("an unfinished download taken off the list leaves none of the program behind", async () => {
    serve(true, program.slice(0, 10))
    const first = await LocalModels.download(get, source)
    expect(await settled(first.id)).toMatchObject({ state: "failed" })
    const part = join(LocalRunner.home(), "downloads", "program.tar.gz.part")
    expect(existsSync(part)).toBe(true)
    await LocalModels.stop(first.id)
    expect(existsSync(part)).toBe(false)
  })

  test("one press gets the program and the model with what lets it see, and starts it", async () => {
    const asked = serve()
    const first = await LocalModels.download(get, source)
    const total = program.length + model.length + eyes.length
    expect(first).toMatchObject({ id: "openrho:me/Tiny-GGUF:Q4_K_M", state: "running", total })
    expect(await settled(first.id)).toMatchObject({ state: "done", done: total })
    expect(asked).not.toContain("https://huggingface.co/me/Tiny-GGUF/resolve/abc123/mmproj-Q8_0.gguf")
    expect(await ours()).toMatchObject({ state: "running", models: 1, card: "cpu" })
    expect((await LocalModels.state()).mine).toEqual([
      { id: "me.Tiny.Q4_K_M", name: "Tiny Q4_K_M", bytes: model.length + eyes.length, own: false },
    ])
  })

  test("stopped, started, and a model taken away again", async () => {
    serve()
    await LocalModels.quit()
    expect(await ours()).toMatchObject({ state: "stopped" })
    await LocalModels.start("openrho")
    expect(await ours()).toMatchObject({ state: "running" })
    await LocalModels.remove("me.Tiny.Q4_K_M")
    expect((await LocalModels.state()).mine).toEqual([])
    expect(existsSync(join(LocalRunner.home(), "models", "me.Tiny.Q4_K_M"))).toBe(false)
  })

  test("a runner of an earlier version is ended when the new one is fetched", async () => {
    serve()
    await LocalModels.start("openrho")
    const before = (await LocalRunner.running(LocalRunner.home()))!
    const marker = join(LocalRunner.home(), "installed.json")
    writeFileSync(marker, JSON.stringify({ ...JSON.parse(readFileSync(marker, "utf8")), version: "b1" }))
    expect(await ours()).toMatchObject({ state: "missing" })
    await LocalModels.start("openrho", source)
    expect(await settled("openrho:program")).toMatchObject({ state: "done" })
    expect((await LocalRunner.running(LocalRunner.home()))!.key).not.toBe(before.key)
    await expect(real(`${before.origin}/v1/models`)).rejects.toThrow()
  })

  test("a file of one's own is added and only forgotten", async () => {
    const file = join(scratch, "Mine.gguf")
    writeFileSync(file, "GGUF mine")
    serve()
    await LocalModels.add(file)
    expect((await LocalModels.state()).mine).toEqual([{ id: "own.Mine", name: "Mine", bytes: 9, own: true }])
    await LocalModels.remove("own.Mine")
    expect(existsSync(file)).toBe(true)
  })
})
