import { mkdir, mkdtemp, realpath, rm, symlink } from "node:fs/promises"
import path from "node:path"
import os from "node:os"
import type { ThemeSource } from "../../src/context/theme"

export const emptyThemeSource: ThemeSource = { discover: () => Promise.resolve({}) }

export async function tmpdir() {
  const directory = await realpath(await mkdtemp(path.join(os.tmpdir(), "openrho-tui-test-")))
  return {
    path: directory,
    async [Symbol.asyncDispose]() {
      await rm(directory, { recursive: true, force: true })
    },
  }
}

// Copies a plugin from fixture/plugin into a temporary directory that resolves this package's dependencies.
export async function copyPlugin(name: string) {
  const root = await tmpdir()
  const directory = path.join(root.path, name)
  const entry = path.join(directory, "tui.tsx")
  await mkdir(directory)
  await symlink(path.join(import.meta.dir, "../../node_modules"), path.join(directory, "node_modules"))
  await Bun.write(entry, Bun.file(path.join(import.meta.dir, "plugin", name, "tui.tsx")))
  return { directory, entry, [Symbol.asyncDispose]: root[Symbol.asyncDispose] }
}

/** Longer than a card that asks waits before it takes a key: see `createAnswerGuard`. */
export const cardQuiet = () => Bun.sleep(560)

/** Presses one key several times, apart as a person does it: a key held down does not move the choice on a card. */
export async function pressTimes(press: () => void, times: number) {
  for (let count = 0; count < times; count++) {
    press()
    await Bun.sleep(170)
  }
}
