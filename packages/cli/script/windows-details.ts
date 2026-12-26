import { mkdir } from "fs/promises"
import os from "os"
import path from "path"
import { Data, NtExecutable, NtExecutableResource, Resource } from "resedit"

const LANGUAGE = 1033

/**
 * What Windows shows about the program: its name, its maker and its picture. Bun's own options for this do nothing on
 * Linux, where we build, so its program is named before the code goes in. After that its details can't be changed.
 */
export async function named(input: { runtime: string; version: string; program: string; icon: string; out: string }) {
  const exe = NtExecutable.from(await Bun.file(input.runtime).arrayBuffer(), { ignoreCert: true })
  const resources = NtExecutableResource.from(exe)
  const [info] = Resource.VersionInfo.fromEntries(resources.entries)
  const [language] = info?.getAllLanguagesForStringValues() ?? []
  if (!info || !language) throw new Error(`${input.runtime} has no version details`)

  const [major = 0, minor = 0, patch = 0] = (/^\d+\.\d+\.\d+/.exec(input.version)?.[0] ?? "").split(".").map(Number)
  info.setFileVersion(major, minor, patch, 0, LANGUAGE)
  info.setProductVersion(major, minor, patch, 0, LANGUAGE)
  info.setStringValues(language, {
    ProductName: "OpenRho",
    CompanyName: "Sun Sponge, LLC",
    FileDescription: "OpenRho",
    InternalName: input.program.replace(/\.exe$/, ""),
    OriginalFilename: input.program,
    LegalCopyright: "Copyright Sun Sponge, LLC",
    FileVersion: input.version,
    ProductVersion: input.version,
  })
  info.outputToResourceEntries(resources.entries)

  const icon = Data.IconFile.from(await Bun.file(input.icon).arrayBuffer())
  for (const group of Resource.IconGroupEntry.fromEntries(resources.entries))
    Resource.IconGroupEntry.replaceIconsForResource(
      resources.entries,
      group.id,
      group.lang,
      icon.icons.map((item) => item.data),
    )

  // Shrunk with its content: Bun counts what the old, larger pictures leave on the disk and then puts its own part a page too
  // far on, and Windows does not start a program with a hole in it.
  resources.outputResource(exe, false, true)
  await mkdir(path.dirname(input.out), { recursive: true })
  await Bun.write(input.out, exe.generate())
  return input.out
}

/** Bun's program for another system, which Bun itself fetches when something is compiled for it. */
export async function runtimeFor(target: string, scratch: string) {
  const cache =
    process.env.BUN_INSTALL_CACHE_DIR ??
    path.join(process.env.BUN_INSTALL ?? path.join(os.homedir(), ".bun"), "install", "cache")
  // Bun keeps its ARM programs under "aarch64", whatever the target is called.
  const file = path.join(cache, `${target.replace("arm64", "aarch64")}-v${Bun.version}`)
  if (await Bun.file(file).exists()) return file
  const entry = path.join(scratch, "empty.ts")
  await Bun.write(entry, "export {}\n")
  await Bun.build({
    entrypoints: [entry],
    compile: { target: target as Bun.Build.CompileTarget, outfile: path.join(scratch, "empty.exe") },
  })
  if (!(await Bun.file(file).exists())) throw new Error(`Bun's program for ${target} is not at ${file}`)
  return file
}

/** The details a finished program carries, for the check after a build. Its resources may no longer be parsed. */
export async function details(file: string) {
  const bytes = Buffer.from(await Bun.file(file).arrayBuffer())
  return Object.fromEntries(
    ["CompanyName", "ProductName", "FileDescription", "OriginalFilename"].map((name) => {
      const key = Buffer.from(`${name}\0`, "utf16le")
      // The last one is the program's own; the runtime names the words in its code before.
      const at = bytes.lastIndexOf(key)
      const text = at === -1 ? "" : bytes.subarray(at + key.length, at + key.length + 200).toString("utf16le")
      return [name, text.replace(/^\0/, "").split("\0")[0]]
    }),
  )
}

/**
 * Where a finished program has a hole between two of its parts. Windows refuses such a program ("This app can't run on
 * your PC"), although every other check, its signature too, finds it good.
 */
export async function holes(file: string) {
  const head = Buffer.from(await Bun.file(file).slice(0, 8192).arrayBuffer())
  const pe = head.readUInt32LE(0x3c)
  const page = head.readUInt32LE(pe + 24 + 32)
  const table = pe + 24 + head.readUInt16LE(pe + 20)
  const parts = Array.from({ length: head.readUInt16LE(pe + 6) }, (_, index) => {
    const at = table + index * 40
    return {
      name: head.subarray(at, at + 8).toString("latin1").replace(/\0+$/, ""),
      start: head.readUInt32LE(at + 12),
      end: head.readUInt32LE(at + 12) + Math.ceil(head.readUInt32LE(at + 8) / page) * page,
    }
  })
  return parts.flatMap((part, index) => {
    const before = parts[index - 1]
    return before && part.start !== before.end ? [`${part.name} starts at ${part.start}, not at ${before.end}`] : []
  })
}
