import { describe, expect, test } from "bun:test"
import fs from "fs"
import os from "os"
import path from "path"
import { pathToFileURL } from "url"

const module = pathToFileURL(path.join(import.meta.dir, "../src/global-roots.ts")).href

describe("global roots", () => {
  test("uses XDG overrides", () => {
    const root = path.join(os.tmpdir(), "openrho-xdg-overrides")
    const env = {
      XDG_DATA_HOME: path.join(root, "data"),
      XDG_CACHE_HOME: path.join(root, "cache"),
      XDG_CONFIG_HOME: path.join(root, "config"),
      XDG_STATE_HOME: path.join(root, "state"),
    }

    expect(run(env)).toEqual({
      data: path.join(env.XDG_DATA_HOME, "openrho"),
      cache: path.join(env.XDG_CACHE_HOME, "openrho"),
      config: path.join(env.XDG_CONFIG_HOME, "openrho"),
      state: path.join(env.XDG_STATE_HOME, "openrho"),
      tmp: path.join(os.tmpdir(), "openrho"),
    })
  })

  test("empty XDG overrides use home directory defaults", () => {
    const home = path.join(os.tmpdir(), "openrho-xdg-home")

    expect(
      run({
        XDG_DATA_HOME: "",
        XDG_CACHE_HOME: "",
        XDG_CONFIG_HOME: "",
        XDG_STATE_HOME: "",
        ...(process.platform === "win32" ? { USERPROFILE: home } : { HOME: home }),
      }),
    ).toEqual({
      data: path.join(home, ".local", "share", "openrho"),
      cache: path.join(home, ".cache", "openrho"),
      config: path.join(home, ".config", "openrho"),
      state: path.join(home, ".local", "state", "openrho"),
      tmp: path.join(os.tmpdir(), "openrho"),
    })
  })

  test.skipIf(process.platform === "win32")("a tmp folder that is someone else's is left to them", () => {
    const uid = process.getuid!()
    const tmp = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), "openrho-two-people-"))
    try {
      expect(run({ TMPDIR: tmp }).tmp).toBe(path.join(tmp, "openrho"))
      fs.mkdirSync(path.join(tmp, "openrho"))
      expect(run({ TMPDIR: tmp }).tmp).toBe(path.join(tmp, "openrho"))
      // Only root can give a folder away; /usr is root's for everyone else.
      if (uid === 0) fs.chownSync(path.join(tmp, "openrho"), 12345, 12345)
      if (uid === 0) expect(run({ TMPDIR: tmp }).tmp).toBe(path.join(tmp, "openrho-0"))
      else expect(run({ TMPDIR: "/" }, "usr").tmp).toBe(`/usr-${uid}`)
      if (uid !== 0) return
      fs.mkdirSync(path.join(tmp, "openrho-0"))
      fs.chownSync(path.join(tmp, "openrho-0"), 12345, 12345)
      expect(run({ TMPDIR: tmp }).tmp).toMatch(/openrho-0-\w{6}$/)
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true })
    }
  })

  test.skipIf(process.platform === "win32")("nobody else can look into the tmp folder, a new one or an old one", () => {
    const tmp = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), "openrho-closed-"))
    const start = () => {
      const result = Bun.spawnSync({
        cmd: [
          process.execPath,
          "-e",
          `const { Effect } = await import("effect")
           const { Global } = await import(${JSON.stringify(pathToFileURL(path.join(import.meta.dir, "../src/global.ts")).href)})
           console.log(await Effect.runPromise(Global.Service.pipe(Effect.map((g) => g.tmp), Effect.provide(Global.layerWith({})))))`,
        ],
        cwd: path.join(import.meta.dir, ".."),
        env: {
          ...process.env,
          TMPDIR: tmp,
          XDG_DATA_HOME: path.join(tmp, "home"),
          XDG_CACHE_HOME: path.join(tmp, "home"),
          XDG_CONFIG_HOME: path.join(tmp, "home"),
          XDG_STATE_HOME: path.join(tmp, "home"),
        },
      })
      expect(result.exitCode, result.stderr.toString()).toBe(0)
      return result.stdout.toString().trim()
    }
    try {
      const folder = start()
      expect(path.dirname(folder)).toBe(tmp)
      expect(fs.statSync(folder).mode & 0o777).toBe(0o700)
      fs.chmodSync(folder, 0o775)
      expect(start()).toBe(folder)
      expect(fs.statSync(folder).mode & 0o777).toBe(0o700)
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true })
    }
  })
})

function run(env: Record<string, string>, app = "openrho") {
  const result = Bun.spawnSync({
    cmd: [
      process.execPath,
      "-e",
      `const { roots } = await import(${JSON.stringify(module)}); console.log(JSON.stringify(roots(${JSON.stringify(app)})))`,
    ],
    env: { ...process.env, ...env },
    stdout: "pipe",
    stderr: "pipe",
  })

  expect(result.exitCode, result.stderr.toString()).toBe(0)
  return JSON.parse(result.stdout.toString())
}
