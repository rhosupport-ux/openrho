import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { NodeFileSystem, NodePath } from "@effect/platform-node"
import { Effect, Layer, Schema } from "effect"
// Desktop does not depend on @openrho/util; read the CLI brand from its source, as service-launch.test.ts does.
import { cliName } from "../../../../util/src/brand"
import { CommandLinkStatus as CommandLinkStatusSchema } from "../../shared/ipc-rpc/command-link"
import {
  cmdFile,
  commandLinkPath,
  commandName,
  describeCommandLink,
  exportLine,
  pathHas,
  pathWith,
  pathWithout,
  planCommandLink,
  readCmdFile,
  updateCommandLink,
  type CommandLinkAt,
} from "./command-link"

const WINDOWS_ROOT = "C:\\Users\\me\\AppData\\Local\\Programs\\ai.rhobear.engine"

const WINDOWS_ENGINE = WINDOWS_ROOT + "\\2.6.0-x64\\openrho-cli.exe"

const WINDOWS_LINK = WINDOWS_ROOT + "\\bin\\rho.cmd"

let base: string

let home: string

let root: string

let engine: string

beforeEach(() => {
  base = mkdtempSync(path.join(tmpdir(), "openrho-command-link-"))
  home = path.join(base, "home")
  root = path.join(home, ".local/share/ai.rhobear.engine")
  engine = path.join(root, "2.6.0-x64", "openrho-cli")
  mkdirSync(path.dirname(engine), { recursive: true })
  writeFileSync(engine, "2.6.0")
})

let restorePowerShell: (() => void) | undefined

afterEach(() => {
  restorePowerShell?.()
  restorePowerShell = undefined
  rmSync(base, { recursive: true, force: true })
})

const provide = Effect.provide(Layer.mergeAll(NodeFileSystem.layer, NodePath.layer))

const update = (input: {
  mode: "status" | "start" | "add" | "remove"
  platform?: NodeJS.Platform
  env?: NodeJS.ProcessEnv
  removed?: boolean
  added?: boolean
  engine?: string
  home?: string
  root?: string
  shell?: string
}) =>
  Effect.runPromise(
    updateCommandLink({
      mode: input.mode,
      platform: input.platform ?? "linux",
      home: input.home ?? home,
      root: input.root ?? root,
      engine: input.engine ?? engine,
      env: input.env ?? { PATH: path.join(home, ".local/bin") },
      removed: input.removed ?? false,
      added: input.added ?? false,
      shell: input.shell,
    }).pipe(provide),
  )

const link = () => path.join(home, ".local/bin", commandName)

// A stand-in for powershell.exe, as script/update-config.test.ts uses: it answers the person's PATH the way
// Windows PowerShell 5.1 does, with a byte-order mark before the value, and keeps what the app writes back.
const standInPowerShell = (answer: string) => {
  const bin = path.join(base, "powershell")
  const registry = path.join(base, "registry-path.txt")

  mkdirSync(bin, { recursive: true })
  writeFileSync(registry, answer)
  writeFileSync(
    path.join(bin, "powershell.exe"),
    `#!/usr/bin/env bun
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs"
const args = process.argv.slice(2)
const script = Buffer.from(args[args.indexOf("-EncodedCommand") + 1], "base64").toString("utf16le")
const file = process.env.FAKE_REGISTRY
if (script.includes("GetValue('Path'")) {
  process.stdout.write("\\uFEFF" + (existsSync(file) ? readFileSync(file, "utf8") : ""))
  process.exit(0)
}
if (script.includes("SetValue('Path'")) {
  writeFileSync(file, process.env.OPENRHO_USER_PATH ?? "")
  process.exit(0)
}
if (script.includes("DeleteValue('Path'")) {
  rmSync(file, { force: true })
  process.exit(0)
}
process.exit(1)
`,
    { mode: 0o755 },
  )

  const before = process.env.PATH
  process.env.PATH = bin + ":" + before
  process.env.FAKE_REGISTRY = registry
  restorePowerShell = () => {
    process.env.PATH = before
    delete process.env.FAKE_REGISTRY
  }

  return registry
}

// A login shell that answers with one PATH, and records that it was asked.
const standInShell = (value: string) => {
  const file = path.join(base, "shell")
  const asked = path.join(base, "shell-asked")

  writeFileSync(file, `#!/bin/sh\ntouch ${asked}\nprintf 'PATH=${value}\\0'\n`, { mode: 0o755 })

  return { file, asked }
}

describe("the command's name", () => {
  // The terminal command must be the one the CLI answers to; brand.ts holds the only spelling.
  test("is the CLI's own name", () => {
    expect(commandName).toBe(cliName)
  })
})

describe("commandLinkPath", () => {
  test("is a link in the person's own bin folder on Linux and the Mac", () => {
    expect(commandLinkPath({ platform: "linux", home: "/home/me", root: "/home/me/.local/share/ai.rhobear.engine" })).toBe(
      "/home/me/.local/bin/rho",
    )
    expect(commandLinkPath({ platform: "darwin", home: "/Users/me", root: "/Users/me/Library/Application Support/ai.rhobear.engine" })).toBe(
      "/Users/me/.local/bin/rho",
    )
  })

  test("is a small .cmd beside the engine on Windows", () => {
    expect(commandLinkPath({ platform: "win32", home: "C:\\Users\\me", root: WINDOWS_ROOT })).toBe(
      WINDOWS_ROOT + "\\bin\\rho.cmd",
    )
  })
})

describe("the Windows .cmd", () => {
  test("starts with our mark and runs the engine it was made for, beside itself", () => {
    const text = cmdFile(WINDOWS_LINK, WINDOWS_ENGINE)

    expect(text.split("\r\n")[0]).toBe("@rem OpenRho command link")
    expect(text).toContain('"%~dp0..\\2.6.0-x64\\openrho-cli.exe" %*')
    expect(readCmdFile(text, WINDOWS_LINK)).toBe(WINDOWS_ENGINE)
  })

  test("doubles a percent so cmd keeps it in the path", () => {
    const engine = WINDOWS_ROOT + "\\2.6.0-x64\\100%\\openrho-cli.exe"
    const text = cmdFile(WINDOWS_LINK, engine)

    expect(text).toContain("100%%")
    expect(readCmdFile(text, WINDOWS_LINK)).toBe(engine)
  })

  // A folder can contain `$`: replace() reads `$&`, `$$`, `$'` and the dollar-backtick form in a string
  // replacement as patterns, and gives back a path that never existed.
  test.each(["$&", "$$", "$'", "$`"])("reads back the engine when the link's folder has %s in it", (special) => {
    const folder = `C:\\Users\\${special}x\\AppData\\Local\\Programs\\ai.rhobear.engine`
    const link = folder + "\\bin\\rho.cmd"
    const engine = folder + "\\2.6.0-x64\\openrho-cli.exe"

    expect(readCmdFile(cmdFile(link, engine), link)).toBe(engine)
  })

  test("is not ours when the first line is somebody else's", () => {
    expect(readCmdFile("@echo off\r\nsomething.exe %*\r\n", WINDOWS_LINK)).toBeUndefined()
    expect(readCmdFile("", WINDOWS_LINK)).toBeUndefined()
  })
})

describe("a Windows PATH", () => {
  const folder = "C:\\Users\\me\\AppData\\Local\\Programs\\ai.rhobear.engine\\bin"
  // 250 folders, about 5,000 signs: NSIS would cut this at 1,024, so the app must carry it whole.
  const long = Array.from({ length: 250 }, (_, index) => "C:\\Tools\\Folder" + index).join(";")

  test("is 5,000 signs long and keeps our folder exactly once", () => {
    expect(long.length).toBeGreaterThan(4000)
    expect(pathHas(long, folder, "win32")).toBe(false)

    const once = pathWith(long, folder, "win32")

    expect(once.length).toBe(long.length + 1 + folder.length)
    expect(pathHas(once, folder, "win32")).toBe(true)
    expect(once.split(folder).length - 1).toBe(1)

    const twice = pathWith(once, folder, "win32")

    expect(twice).toBe(once)
    expect(twice.split(folder).length - 1).toBe(1)
  })

  test("is not added again for a folder with a slash at the end", () => {
    const once = pathWith(long, folder + "\\", "win32")

    expect(pathWith(once, folder, "win32")).toBe(once)
    expect(pathHas(once, folder, "win32")).toBe(true)
    expect(pathHas(once, folder + "\\", "win32")).toBe(true)
    expect(once.split(folder).length - 1).toBe(1)
  })

  test("gives the long value back when our folder leaves, however it is spelled", () => {
    const once = pathWith(long, folder, "win32")

    expect(pathWithout(once, folder, "win32")).toBe(long)
    expect(pathWithout(once, folder + "\\", "win32")).toBe(long)
    expect(pathWithout(once.toUpperCase(), folder, "win32")).toBe(long.toUpperCase())
    expect(pathWithout(long, folder, "win32")).toBe(long)
  })

  test("matches without regard to case and expands what Windows stores", () => {
    expect(pathHas("C:\\Tools", "c:\\tools", "win32")).toBe(true)
    expect(pathHas("C:/Tools", "c:\\tools", "win32")).toBe(true)
    expect(pathHas("/home/me/.local/bin", "/home/me/.local/bin/", "linux")).toBe(true)
    expect(pathHas("/home/me/.local/bin", "/Home/me/.local/bin", "linux")).toBe(false)
    expect(
      pathHas("%LOCALAPPDATA%\\Programs\\ai.rhobear.engine\\bin", folder, "win32", {
        LOCALAPPDATA: "C:\\Users\\me\\AppData\\Local",
      }),
    ).toBe(true)
  })

  test("starts from our folder alone and keeps every other entry as it was", () => {
    expect(pathWith(undefined, folder, "win32")).toBe(folder)
    expect(pathWith("", folder, "win32")).toBe(folder)
    expect(pathWithout(folder, folder, "win32")).toBe("")
    expect(pathWithout("C:\\a; C:\\b ;" + folder, folder, "win32")).toBe("C:\\a; C:\\b ")
  })
})

describe("the plan", () => {
  const engine = "/home/me/.local/share/ai.rhobear.engine/2.6.0-x64/openrho-cli"
  const older = "/home/me/.local/share/ai.rhobear.engine/2.5.10-x64/openrho-cli"
  const platforms = ["linux", "darwin", "win32"] as const
  const base = (platform: NodeJS.Platform) => ({ platform, engine, takenAway: false, may: true })

  test.each(platforms)("%s: makes the link where there is none", (platform) => {
    expect(planCommandLink({ ...base(platform), at: { kind: "nothing" } })).toEqual({ action: "make" })
  })

  test.each(platforms)("%s: leaves a link that already points at the engine", (platform) => {
    expect(planCommandLink({ ...base(platform), at: { kind: "ours", target: engine } })).toEqual({ action: "already" })
  })

  test.each(platforms)("%s: renews our own link after an engine update, older or newer", (platform) => {
    expect(planCommandLink({ ...base(platform), at: { kind: "ours", target: older } })).toEqual({
      action: "renew",
      from: older,
      to: engine,
    })
    expect(planCommandLink({ ...base(platform), at: { kind: "ours", target: engine + "-other" } })).toEqual({
      action: "renew",
      from: engine + "-other",
      to: engine,
    })
  })

  test.each(platforms)("%s: never writes over a file that is not ours", (platform) => {
    expect(
      planCommandLink({ ...base(platform), at: { kind: "other", target: "/home/me/.local/bin/rho" } }),
    ).toEqual({
      action: "leave",
      why: "other",
    })
    // Even when the person presses Add It, and even when they took it away before.
    expect(planCommandLink({ ...base(platform), may: true, takenAway: true, at: { kind: "other" } })).toEqual({
      action: "leave",
      why: "taken",
    })
  })

  test.each(platforms)("%s: leaves our own separate install alone", (platform) => {
    expect(planCommandLink({ ...base(platform), at: { kind: "own", target: "/home/me/.openrho/bin/rho" } })).toEqual({
      action: "leave",
      why: "own",
    })
    expect(
      planCommandLink({ ...base(platform), at: { kind: "nothing" }, elsewhere: "/home/me/.openrho/bin/rho" }),
    ).toEqual({
      action: "leave",
      why: "own",
    })
  })

  test.each(platforms)("%s: stays away after the person took it away", (platform) => {
    expect(planCommandLink({ ...base(platform), takenAway: true, at: { kind: "nothing" } })).toEqual({
      action: "leave",
      why: "taken",
    })
    expect(planCommandLink({ ...base(platform), takenAway: true, at: { kind: "ours", target: older } })).toEqual({
      action: "leave",
      why: "taken",
    })
  })

  test("waits on the Mac until the person asks for it", () => {
    expect(planCommandLink({ ...base("darwin"), may: false, at: { kind: "nothing" } })).toEqual({
      action: "leave",
      why: "not-wanted",
    })
    // A link the person already asked for follows the engine without asking again.
    expect(planCommandLink({ ...base("darwin"), may: false, at: { kind: "ours", target: older } })).toEqual({
      action: "renew",
      from: older,
      to: engine,
    })
  })
})

describe("what Settings says", () => {
  const at = (value: CommandLinkAt) => value

  const status = (input: {
    platform: NodeJS.Platform
    at: CommandLinkAt
    targetThere?: boolean
    onPath?: boolean
    removed?: boolean
    elsewhere?: string
  }) =>
    describeCommandLink({
      platform: input.platform,
      command: commandName,
      path: "/home/me/.local/bin/rho",
      at: input.at,
      targetThere: input.targetThere ?? true,
      onPath: input.onPath ?? true,
      removed: input.removed ?? false,
      line: 'export PATH="$HOME/.local/bin:$PATH"',
      elsewhere: input.elsewhere,
    })

  test("says it works when our link is there and its folder is on PATH", () => {
    expect(status({ platform: "linux", at: at({ kind: "ours", target: "/engine/openrho-cli" }) })).toEqual({
      command: "rho",
      state: "works",
      path: "/home/me/.local/bin/rho",
      onPath: true,
      fix: "none",
    })
  })

  test("says not yet and offers Add It", () => {
    expect(status({ platform: "linux", at: at({ kind: "nothing" }), onPath: true })).toEqual({
      command: "rho",
      state: "not-yet",
      onPath: true,
      fix: "add",
    })
  })

  test("shows the line to add when the folder is not on PATH", () => {
    expect(status({ platform: "linux", at: at({ kind: "nothing" }), onPath: false })).toEqual({
      command: "rho",
      state: "not-yet",
      onPath: false,
      fix: "path",
      line: 'export PATH="$HOME/.local/bin:$PATH"',
    })
  })

  test("keeps the link but shows the line on the Mac after Add It", () => {
    expect(status({ platform: "darwin", at: at({ kind: "ours", target: "/engine/openrho-cli" }), onPath: false })).toEqual({
      command: "rho",
      state: "not-yet",
      path: "/home/me/.local/bin/rho",
      onPath: false,
      fix: "path",
      line: 'export PATH="$HOME/.local/bin:$PATH"',
    })
  })

  test("lets Add It fix the PATH on Windows", () => {
    expect(status({ platform: "win32", at: at({ kind: "ours", target: WINDOWS_ENGINE }), onPath: false })).toEqual({
      command: "rho",
      state: "not-yet",
      path: "/home/me/.local/bin/rho",
      onPath: false,
      fix: "add",
    })
  })

  test("names the file in the way", () => {
    expect(status({ platform: "linux", at: at({ kind: "other", target: "/home/me/.local/bin/rho" }) })).toEqual({
      command: "rho",
      state: "other",
      blocked: "/home/me/.local/bin/rho",
      onPath: true,
      fix: "none",
    })
  })

  test("says whose install answers when it is our own", () => {
    expect(status({ platform: "linux", at: at({ kind: "own", target: "/home/me/.openrho/bin/rho" }) })).toEqual({
      command: "rho",
      state: "own",
      path: "/home/me/.openrho/bin/rho",
      onPath: true,
      fix: "none",
    })
    expect(status({ platform: "linux", at: at({ kind: "nothing" }), elsewhere: "/home/me/bin/rho" })).toEqual({
      command: "rho",
      state: "own",
      path: "/home/me/bin/rho",
      onPath: true,
      fix: "none",
    })
  })

  test("says it works when a link is there anyway, though the person took it away before", () => {
    expect(
      status({ platform: "linux", at: at({ kind: "ours", target: "/engine/openrho-cli" }), removed: true }),
    ).toEqual({
      command: "rho",
      state: "works",
      path: "/home/me/.local/bin/rho",
      onPath: true,
      fix: "none",
    })
  })

  test("says it was taken away, and offers Add It to bring it back", () => {
    expect(status({ platform: "linux", at: at({ kind: "nothing" }), removed: true })).toEqual({
      command: "rho",
      state: "removed",
      onPath: true,
      fix: "add",
    })
  })
})

describe("the link on this computer", () => {
  test("is made at start when the bin folder exists, and follows a new engine", async () => {
    mkdirSync(path.join(home, ".local/bin"), { recursive: true })

    expect((await update({ mode: "start" })).status).toMatchObject({ state: "works", path: link() })
    expect(lstatSync(link()).isSymbolicLink()).toBe(true)
    expect(readlinkSync(link())).toBe(engine)

    const newer = path.join(root, "2.7.0-x64", "openrho-cli")
    mkdirSync(path.dirname(newer), { recursive: true })
    writeFileSync(newer, "2.7.0")

    expect((await update({ mode: "start", engine: newer })).status).toMatchObject({ state: "works" })
    expect(readlinkSync(link())).toBe(newer)
  })

  test("is not made when the bin folder is neither on PATH nor there, and the line says what to add", async () => {
    const result = await update({ mode: "start", env: { PATH: "/usr/bin" } })

    expect(existsSync(link())).toBe(false)
    expect(result.status).toMatchObject({ state: "not-yet", fix: "path", line: 'export PATH="$HOME/.local/bin:$PATH"' })
  })

  test("is made when the person presses Add It, even without the bin folder", async () => {
    const result = await update({ mode: "add", env: { PATH: "/usr/bin" } })

    expect(lstatSync(link()).isSymbolicLink()).toBe(true)
    expect(result).toMatchObject({ remember: "added" })
    expect(result.status).toMatchObject({ state: "not-yet", path: link(), fix: "path" })
  })

  test("goes away when the person takes it away, and does not come back at the next start", async () => {
    mkdirSync(path.join(home, ".local/bin"), { recursive: true })
    await update({ mode: "start" })

    const removed = await update({ mode: "remove" })

    expect(existsSync(link())).toBe(false)
    expect(removed).toMatchObject({ remember: "removed" })
    expect(removed.status).toMatchObject({ state: "removed" })

    const started = await update({ mode: "start", removed: true })

    expect(existsSync(link())).toBe(false)
    expect(started.status).toMatchObject({ state: "removed" })
  })

  test("comes back when the person presses Add It after taking it away", async () => {
    mkdirSync(path.join(home, ".local/bin"), { recursive: true })
    await update({ mode: "remove" })

    const added = await update({ mode: "add", removed: true })

    expect(lstatSync(link()).isSymbolicLink()).toBe(true)
    expect(added).toMatchObject({ remember: "added" })
    expect(added.status).toMatchObject({ state: "works" })
  })

  test("leaves a file that is not ours, and says where it is", async () => {
    mkdirSync(path.join(home, ".local/bin"), { recursive: true })
    writeFileSync(link(), "#!/bin/sh\n")

    const result = await update({ mode: "start" })

    expect(readFileSync(link(), "utf8")).toBe("#!/bin/sh\n")
    expect(result.status).toMatchObject({ state: "other", blocked: link() })

    expect((await update({ mode: "remove" })).status).toMatchObject({ state: "other" })
    expect(readFileSync(link(), "utf8")).toBe("#!/bin/sh\n")
  })

  test("leaves our own separate install alone", async () => {
    const own = path.join(home, ".openrho/bin/rho")
    mkdirSync(path.dirname(own), { recursive: true })
    writeFileSync(own, "rho", { mode: 0o755 })
    mkdirSync(path.join(home, ".local/bin"), { recursive: true })
    symlinkSync(own, link())

    const result = await update({ mode: "start" })

    expect(readlinkSync(link())).toBe(own)
    expect(result.status).toMatchObject({ state: "own", path: own })
  })

  test("leaves our own separate install on PATH alone when there is no link yet", async () => {
    const own = path.join(home, "bin/rho")
    mkdirSync(path.dirname(own), { recursive: true })
    writeFileSync(own, "rho", { mode: 0o755 })

    const result = await update({ mode: "start", env: { PATH: path.dirname(own) } })

    expect(existsSync(link())).toBe(false)
    expect(result.status).toMatchObject({ state: "own", path: own })
  })

  test("waits on the Mac until the person presses Add It", async () => {
    mkdirSync(path.join(home, ".local/bin"), { recursive: true })

    const started = await update({ mode: "start", platform: "darwin" })

    expect(existsSync(link())).toBe(false)
    expect(started.status).toMatchObject({ state: "not-yet" })

    const added = await update({ mode: "add", platform: "darwin" })

    expect(lstatSync(link()).isSymbolicLink()).toBe(true)
    expect(added.status).toMatchObject({ state: "works" })
  })

  // A copy that lost its execute bit, or a folder of that name, is not an install that answers: the command must
  // be linked, not called the person's own.
  test.each([
    { what: "a file without an execute bit", make: (file: string) => writeFileSync(file, "#!/bin/sh\nexit 1\n", { mode: 0o644 }) },
    { what: "a folder", make: (file: string) => mkdirSync(file) },
  ])("does not call $what on the PATH the person's own install", async ({ make }) => {
    const other = path.join(home, "bin")
    const bin = path.join(home, ".local/bin")
    mkdirSync(other, { recursive: true })
    mkdirSync(bin, { recursive: true })
    make(path.join(other, commandName))

    const result = await update({ mode: "start", env: { PATH: other + ":" + bin } })

    expect(result.status).toMatchObject({ state: "works", path: link() })
    expect(readlinkSync(link())).toBe(engine)
  })

  // The folder may refuse the removal at that moment: the command still answers, so Settings must say so and the
  // next start must keep trying.
  test.skipIf(process.getuid?.() === 0)("keeps saying the command works when the link cannot be taken away", async () => {
    const bin = path.join(home, ".local/bin")
    mkdirSync(bin, { recursive: true })
    await update({ mode: "start" })

    chmodSync(bin, 0o555)

    try {
      const removed = await update({ mode: "remove" })

      expect(existsSync(link())).toBe(true)
      expect(removed.status).toMatchObject({ state: "works", path: link() })
      expect(removed.remember).toBeUndefined()
    } finally {
      chmodSync(bin, 0o755)
    }
  })

  // About is read long after the app started, and the person may have added the printed line and opened a new
  // terminal since. The login shell knows the new PATH; the copy the app took at start does not.
  test.skipIf(process.platform === "win32")("judges by the login shell's PATH when About asks again", async () => {
    const bin = path.join(home, ".local/bin")
    mkdirSync(bin, { recursive: true })
    await update({ mode: "add", env: { PATH: "/usr/bin" } })
    const shell = standInShell(bin + ":/usr/bin")

    const result = await update({ mode: "status", env: { PATH: "/usr/bin" }, shell: shell.file })

    expect(result.status).toMatchObject({ state: "works", onPath: true })
    expect(existsSync(shell.asked)).toBe(true)
  })

  // A start has just asked the login shell; asking again would run the person's rc files on every launch.
  test.skipIf(process.platform === "win32")("does not ask the login shell again at start", async () => {
    const bin = path.join(home, ".local/bin")
    mkdirSync(bin, { recursive: true })
    const shell = standInShell("/usr/bin")

    await update({ mode: "start", env: { PATH: bin }, shell: shell.file })

    expect(existsSync(shell.asked)).toBe(false)
  })

  // Settings reads this over the desktop RPC; a field added here and not there would be dropped at the wire.
  test("the status crosses the wire as it is", () => {
    const status = describeCommandLink({
      platform: "linux",
      command: commandName,
      path: link(),
      at: { kind: "ours", target: engine },
      targetThere: true,
      onPath: false,
      removed: false,
      line: 'export PATH="$HOME/.local/bin:$PATH"',
    })

    expect(Schema.decodeUnknownSync(CommandLinkStatusSchema)(status)).toEqual(status)
  })

  test("keeps the line it shows in step with the folder", () => {
    expect(exportLine("/home/me/.local/bin", "/home/me")).toBe('export PATH="$HOME/.local/bin:$PATH"')
    expect(exportLine("/opt/bin", "/home/me")).toBe('export PATH="/opt/bin:$PATH"')
  })
})

// Windows keeps entries such as %USERPROFILE%\bin as they were written, and Windows PowerShell 5.1 writes a
// byte-order mark before redirected output. Either one reaching the registry changes the person's own PATH.
describe("the person's PATH on Windows", () => {
  test.skipIf(process.platform === "win32")(
    "is written back as it was, without a mark and with its first entry intact",
    async () => {
      const folder = WINDOWS_ROOT + "\\bin"
      // The value an older build left behind already starts with a mark, and this PowerShell writes another one.
      const registry = standInPowerShell("\uFEFFC:\\Windows\\system32;C:\\Tools;%USERPROFILE%\\bin")
      const cwd = process.cwd()

      try {
        // The .cmd's Windows path is one long name on this machine: keep what it writes inside the test's folder.
        process.chdir(base)

        const result = await update({
          mode: "start",
          platform: "win32",
          home: "C:\\Users\\me",
          root: WINDOWS_ROOT,
          engine: WINDOWS_ENGINE,
          env: { PATH: "C:\\Windows" },
        })

        const written = readFileSync(registry, "utf8")

        expect(written.charCodeAt(0)).not.toBe(0xfeff)
        expect(written).toBe("C:\\Windows\\system32;C:\\Tools;%USERPROFILE%\\bin;" + folder)
        expect(result.status).toMatchObject({ state: "works", onPath: true, path: WINDOWS_LINK })
        expect(readFileSync(WINDOWS_LINK, "utf8").split("\r\n")[0]).toBe("@rem OpenRho command link")
      } finally {
        process.chdir(cwd)
      }
    },
  )
})
