import { NodeServices } from "@effect/platform-node"
import { expect } from "bun:test"
import { Effect } from "effect"
import { chmod, mkdir, mkdtemp, readdir, rm } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { Updater } from "../src/services/updater"
import { testEffect } from "../../core/test/lib/effect"

const it = testEffect(NodeServices.layer)

// A stand-in for rhobear.ai/install: it serves the version it installs and writes a program that names it.
const installer = (version: string) => `#!/bin/sh
DEFAULT_VERSION="${version}"
MAC_VERSION="${version}"
[ "$1" = --version ] && asked="$2"
mkdir -p "$HOME/.rhobear/bin"
printf '#!/bin/sh\\necho "rho v%s"\\n' "$asked" > "$HOME/.rhobear/bin/rho.new"
chmod 755 "$HOME/.rhobear/bin/rho.new"
mv -f "$HOME/.rhobear/bin/rho.new" "$HOME/.rhobear/bin/rho"
`

const computer = (script: string, program?: string) =>
  Effect.acquireRelease(
    Effect.promise(async () => {
      const home = await mkdtemp(path.join(os.tmpdir(), "rho-upgrade-"))
      const rho = path.join(home, ".rhobear/bin/rho")
      await mkdir(path.dirname(rho), { recursive: true })
      await Bun.write(rho, "old program")
      const asked: string[] = []
      const site = Bun.serve({
        port: 0,
        fetch: (request) => {
          asked.push(new URL(request.url).pathname)
          return new Response(script)
        },
      })
      const layer = Updater.make({ execPath: program ?? rho, home, platform: "linux", site: site.url.origin })
      return { home, rho, asked, layer, site }
    }),
    (made) =>
      Effect.promise(async () => {
        await made.site.stop(true)
        await rm(made.home, { recursive: true, force: true })
      }),
  )

it.live("the copy the installer put there takes the version the site serves", () =>
  Effect.gen(function* () {
    const here = yield* computer(installer("9.9.9"))
    yield* Effect.gen(function* () {
      const updater = yield* Updater.Service
      const version = yield* updater.latest("curl")
      expect(version).toBe("9.9.9")
      yield* updater.upgrade("curl", version)
    }).pipe(Effect.provide(here.layer))
    expect(yield* Effect.promise(() => Bun.$`${here.rho}`.text())).toBe("rho v9.9.9\n")
    expect(here.asked).toContain("/install")
  }),
)

it.live("a failed install says why and leaves the program as it was", () =>
  Effect.gen(function* () {
    const here = yield* computer(
      '#!/bin/sh\nDEFAULT_VERSION="9.9.9"\necho "Error: checksum mismatch: nothing installed" >&2\nexit 1\n',
    )
    const failed = yield* Effect.gen(function* () {
      const updater = yield* Updater.Service
      return yield* updater.upgrade("curl", "9.9.9").pipe(Effect.flip)
    }).pipe(Effect.provide(here.layer))
    expect(failed.message).toContain("checksum mismatch")
    expect(yield* Effect.promise(() => Bun.file(here.rho).text())).toBe("old program")
  }),
)

it.live("a copy the installer did not put there is left alone and told the one right thing", () =>
  Effect.gen(function* () {
    for (const [program, says] of [
      ["/home/sam/.local/share/ai.rhobear.engine/2.6.0-x64/openrho-cli", "desktop app"],
      ["/usr/local/bin/rho", "curl -fsSL https://rhobear.ai/install | sh"],
    ]) {
      const here = yield* computer(installer("9.9.9"), program)
      yield* Effect.gen(function* () {
        const updater = yield* Updater.Service
        expect((yield* updater.latest("curl").pipe(Effect.flip)).message).toContain(says)
        expect((yield* updater.upgrade("curl", "9.9.9").pipe(Effect.flip)).message).toContain(says)
        const checked = yield* updater.check()
        expect(checked?.type === "unavailable" && checked.message).toContain(says)
      }).pipe(Effect.provide(here.layer))
      expect(here.asked).toEqual([])
    }
  }),
)

// Windows, with a stand-in for powershell. It fails if rho.exe is ever missing while the installer runs (a person who
// presses Escape, or closes the window, keeps a rho), or if PowerShell 7's module path reaches Windows PowerShell 5.1.
const powershell = (last: string) => `#!/bin/sh
rho="$LOCALAPPDATA/rhobear/bin/rho.exe"
[ -f "$rho" ] || { echo "no rho.exe while installing"; exit 1; }
[ -z "$PSModulePath$PSMODULEPATH" ] || { echo "PSModulePath came along"; exit 1; }
${last}
`

const windows = (last: string) =>
  Effect.acquireRelease(
    Effect.promise(async () => {
      const home = await mkdtemp(path.join(os.tmpdir(), "rho-upgrade-win-"))
      const folder = path.join(home, "rhobear/bin")
      const rho = path.join(folder, "rho.exe")
      await mkdir(folder, { recursive: true })
      const tool = path.join(home, "System32/WindowsPowerShell/v1.0/powershell.exe")
      await mkdir(path.dirname(tool), { recursive: true })
      await Bun.write(rho, "old program")
      await Bun.write(`${rho}.old-1`, "left by an earlier upgrade")
      await Bun.write(tool, powershell(last))
      await chmod(tool, 0o755)
      const site = Bun.serve({ port: 0, fetch: () => new Response("$DefaultVersion = '9.9.9'\n") })
      const layer = Updater.make({
        execPath: rho,
        home,
        platform: "win32",
        localAppData: home,
        site: site.url.origin,
        env: { PATH: "/usr/bin:/bin", SystemRoot: home, LOCALAPPDATA: home, PSModulePath: "seven" },
      })
      return { home, folder, rho, layer, site }
    }),
    (made) =>
      Effect.promise(async () => {
        await made.site.stop(true)
        await rm(made.home, { recursive: true, force: true })
      }),
  )

// What the live installer does before it can still fail: the new program is copied and moved over the old name.
const moveIn = (program: string) => `printf '${program}' > "$rho.new" && mv -f "$rho.new" "$rho"`

const upgrade = Effect.gen(function* () {
  const updater = yield* Updater.Service
  yield* updater.upgrade("curl", "9.9.9")
})

it.live("on Windows there is a rho.exe all the time, and earlier old ones are cleared away", () =>
  Effect.gen(function* () {
    const here = yield* windows(`${moveIn("#!/bin/sh\\necho new\\n")} && chmod +x "$rho"`)
    yield* upgrade.pipe(Effect.provide(here.layer))
    expect(yield* Effect.promise(() => Bun.file(here.rho).text())).toBe("#!/bin/sh\necho new\n")
    const left = yield* Effect.promise(() => readdir(here.folder))
    expect(left).not.toContain("rho.exe.old-1")
    // The one that was running stays until the next upgrade: Windows will not delete a running program.
    expect(left.filter((name) => name.startsWith("rho.exe.old-"))).toHaveLength(1)
  }),
)

it.live("on Windows a failed install keeps the program as it was", () =>
  Effect.gen(function* () {
    const here = yield* windows('echo "checksum mismatch: nothing installed"; exit 1')
    const failed = yield* upgrade.pipe(Effect.provide(here.layer), Effect.flip)
    expect(failed.message).toContain("checksum mismatch")
    expect(yield* Effect.promise(() => Bun.file(here.rho).text())).toBe("old program")
  }),
)

it.live("on Windows a new program that does not start is taken back", () =>
  Effect.forEach([moveIn("broken"), `${moveIn("broken")}; echo "it did not start"; exit 1`], (last) =>
    Effect.gen(function* () {
      const here = yield* windows(last)
      yield* upgrade.pipe(Effect.provide(here.layer), Effect.flip)
      expect(yield* Effect.promise(() => Bun.file(here.rho).text())).toBe("old program")
    }),
  ),
)
