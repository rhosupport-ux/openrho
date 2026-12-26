import { expect, test } from "bun:test"
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { uninstallerHook } from "./uninstaller"

test("the first pack hands the uninstaller out, the second one puts the signed one in", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "openrho-uninstaller-"))
  const made = path.join(dir, "openrho-desktop-win-x64.__uninstaller.exe")
  const file = path.join(dir, "uninstaller.exe")
  const hook = uninstallerHook(file)!

  try {
    await writeFile(made, "unsigned")
    await hook({ path: made })
    expect(await readFile(file, "utf8")).toBe("unsigned")

    await writeFile(file, "signed")
    await hook({ path: made })
    expect(await readFile(made, "utf8")).toBe("signed")

    const installer = path.join(dir, "openrho-desktop-win-x64.exe")
    await writeFile(installer, "installer")
    await hook({ path: installer })
    expect(await readFile(installer, "utf8")).toBe("installer")
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test("without the file named, electron-builder signs nothing itself", () => {
  expect(uninstallerHook("")).toBeUndefined()
})
