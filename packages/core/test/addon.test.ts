import { describe, expect, test } from "bun:test"
import { createHash } from "node:crypto"
import { mkdir, mkdtemp, readdir, rm, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import * as tar from "tar"
import { Addon } from "@openrho/core/addon"

async function pack(name: string, version: string, extra?: (directory: string) => Promise<void>) {
  const source = await mkdtemp(path.join(tmpdir(), "addon-src-"))
  const directory = path.join(source, "package")
  await mkdir(directory)
  await writeFile(path.join(directory, "package.json"), JSON.stringify({ name, version }))
  await writeFile(path.join(directory, "gui-experimental.cjs"), "module.exports = {}")
  await extra?.(directory)
  const file = path.join(source, `${name}-${version}.tgz`)
  await tar.c({ gzip: true, file, cwd: source }, ["package"])
  const bytes = new Uint8Array(await Bun.file(file).arrayBuffer())
  await rm(source, { recursive: true, force: true })
  return bytes
}

const origin = "https://downloads.test"
const entry = (bytes: Uint8Array, over: Partial<Record<string, unknown>> = {}) => ({
  name: "rho-orb",
  title: "Rho orb",
  line: "A small orb.",
  price: "Free",
  version: "1.0.0",
  app: ">=2.5.10",
  url: `${origin}/rho-orb-1.0.0.tgz`,
  sha256: createHash("sha256").update(bytes).digest("hex"),
  size: bytes.byteLength,
  ...over,
})

async function setup(app = "2.5.10", os = "linux-x64") {
  const root = await mkdtemp(path.join(tmpdir(), "addon-"))
  const on = new Set<string>()
  const files = new Map<string, Uint8Array>()
  const state = { entries: [] as unknown[], reachable: true }
  const env: Addon.Env = {
    root,
    list: `${origin}/packages.json`,
    app,
    os,
    fetch: async (url) => {
      if (!state.reachable) throw new Error("offline")
      if (url === `${origin}/packages.json`) return Response.json({ packages: state.entries })
      const bytes = files.get(url)
      return bytes ? new Response(bytes) : new Response("missing", { status: 404 })
    },
    enabled: async () => [...on],
    plugin: async (directory, value) => void (value ? on.add(directory) : on.delete(directory)),
  }
  const publish = async (version: string, over: Partial<Record<string, unknown>> = {}) => {
    const bytes = await pack("rho-orb", version)
    const url = `${origin}/rho-orb-${version}.tgz`
    files.set(url, bytes)
    state.entries = [entry(bytes, { version, url, ...over })]
    return bytes
  }
  return { env, on, files, state, publish, root }
}

const installed = (root: string, ...parts: string[]) => path.join(root, "rho-orb", ...parts)

describe("add-ons", () => {
  test("get downloads, checks, unpacks and turns on; off keeps the files; remove deletes them", async () => {
    const t = await setup()
    await t.publish("1.0.0")
    expect((await Addon.list(t.env)).items).toMatchObject([{ name: "rho-orb", on: false, update: false }])
    await Addon.install(t.env, "rho-orb")
    expect([...t.on]).toEqual([installed(t.root, "1.0.0")])
    expect(await Bun.file(installed(t.root, "1.0.0", "gui-experimental.cjs")).exists()).toBe(true)
    expect((await Addon.list(t.env)).items).toMatchObject([{ installed: "1.0.0", on: true }])
    await Addon.turn(t.env, "rho-orb", false)
    expect([...t.on]).toEqual([])
    expect((await Addon.list(t.env)).items).toMatchObject([{ installed: "1.0.0", on: false }])
    await Addon.turn(t.env, "rho-orb", true)
    await Addon.remove(t.env, "rho-orb")
    expect([...t.on]).toEqual([])
    expect(await readdir(t.root)).toEqual([])
  })

  test("a download that does not match its sha256 is refused and nothing is unpacked", async () => {
    const t = await setup()
    await t.publish("1.0.0", { sha256: "0".repeat(64) })
    await expect(Addon.install(t.env, "rho-orb")).rejects.toThrow("does not match")
    expect(await readdir(t.root)).toEqual([])
    expect([...t.on]).toEqual([])
  })

  test("a package that is not what the list says is refused", async () => {
    const t = await setup()
    const bytes = await pack("rho-orb", "9.9.9")
    t.files.set(`${origin}/rho-orb-1.0.0.tgz`, bytes)
    t.state.entries = [entry(bytes)]
    await expect(Addon.install(t.env, "rho-orb")).rejects.toThrow("not rho-orb 1.0.0")
    expect([...t.on]).toEqual([])
    expect((await Addon.list(t.env)).items).toMatchObject([{ on: false }])
  })

  test("entries that could write elsewhere or come from elsewhere are not listed", async () => {
    const t = await setup()
    const bytes = await t.publish("1.0.0")
    t.state.entries = [
      entry(bytes, { name: "../evil" }),
      entry(bytes, { name: "a", version: "../1" }),
      entry(bytes, { name: "b", url: "https://elsewhere.test/b.tgz" }),
      entry(bytes, { name: "c", app: ">=3.0.0" }),
      { name: "d" },
    ]
    expect((await Addon.list(t.env)).items).toEqual([])
    await expect(Addon.install(t.env, "b")).rejects.toThrow("not in the list")
  })

  test("links inside a package are left out", async () => {
    const t = await setup()
    const bytes = await pack("rho-orb", "1.0.0", (directory) => symlink("/etc/hostname", path.join(directory, "link")))
    t.files.set(`${origin}/rho-orb-1.0.0.tgz`, bytes)
    t.state.entries = [entry(bytes)]
    await Addon.install(t.env, "rho-orb")
    expect(await readdir(installed(t.root, "1.0.0"))).not.toContain("link")
  })

  test("update swaps the version, keeps it off when it was off, and an unreachable list hides nothing installed", async () => {
    const t = await setup()
    await t.publish("1.0.0")
    await Addon.install(t.env, "rho-orb")
    await t.publish("1.1.0")
    expect((await Addon.list(t.env)).items).toMatchObject([{ installed: "1.0.0", version: "1.1.0", update: true }])
    await Addon.install(t.env, "rho-orb")
    expect([...t.on]).toEqual([installed(t.root, "1.1.0")])
    expect(await readdir(installed(t.root))).not.toContain("1.0.0")
    await Addon.turn(t.env, "rho-orb", false)
    await t.publish("1.2.0")
    await Addon.install(t.env, "rho-orb")
    expect([...t.on]).toEqual([])
    t.state.reachable = false
    expect(await Addon.list(t.env)).toMatchObject({ unreachable: true, items: [{ installed: "1.2.0" }] })
  })

  test("a development build takes any package", async () => {
    const t = await setup("local")
    await t.publish("1.0.0")
    expect((await Addon.list(t.env)).items).toHaveLength(1)
  })

  test("a card is hidden on a system it has no package for", async () => {
    const windows = await setup("2.5.10", "win32-x64")
    const mac = await setup("2.5.10", "darwin-arm64")
    for (const t of [windows, mac]) await t.publish("1.0.0", { os: ["win32"] })
    expect((await Addon.list(windows.env)).items).toHaveLength(1)
    expect((await Addon.list(mac.env)).items).toEqual([])
    await expect(Addon.install(mac.env, "rho-orb")).rejects.toThrow("not in the list")
    // An entry may name the processor too, as DriveRho's does.
    await windows.publish("1.0.0", { os: ["win32-x64"] })
    expect((await Addon.list(windows.env)).items).toHaveLength(1)
    await windows.publish("1.0.0", { os: ["win32-arm64"] })
    expect((await Addon.list(windows.env)).items).toEqual([])
  })

  test("a delete that Windows refuses for a moment is tried again", async () => {
    let calls = 0
    await Addon.retry(async () => {
      calls++
      if (calls < 3) throw Object.assign(new Error("locked"), { code: "EBUSY" })
    }, 1)
    expect(calls).toBe(3)
    await expect(
      Addon.retry(async () => {
        throw Object.assign(new Error("gone wrong"), { code: "EIO" })
      }, 1),
    ).rejects.toThrow("gone wrong")
  })
})
