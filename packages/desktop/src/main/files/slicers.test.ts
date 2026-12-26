import { afterEach, beforeEach, expect, test } from "bun:test"
import { chmod, mkdir, mkdtemp, readdir, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { findSlicers, keepCopy, type Computer } from "./slicers"

let root = ""

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), "slicers-"))
})

afterEach(() => rm(root, { recursive: true, force: true }))

const put = (place: string, content = "") => Bun.write(path.join(root, place), content)

const on = (platform: NodeJS.Platform, env: NodeJS.ProcessEnv = {}): Computer => ({ platform, home: root, env })

const windows = () => on("win32", { ProgramFiles: path.join(root, "programs"), APPDATA: path.join(root, "roaming") })

test("each slicer is found where its installer puts it on Windows, of several Curas the newest", async () => {
  expect(await findSlicers(windows())).toEqual([])

  await put("programs/Bambu Studio/bambu-studio.exe")
  await put("programs/OrcaSlicer/orca-slicer.exe")
  await put("programs/Prusa3D/PrusaSlicer/prusa-slicer.exe")
  await put("programs/UltiMaker Cura 5.9.0/UltiMaker-Cura.exe")
  await put("programs/UltiMaker Cura 5.14.1/UltiMaker-Cura.exe")

  expect((await findSlicers(windows())).map((slicer) => slicer.name)).toEqual([
    "Bambu Studio",
    "OrcaSlicer",
    "PrusaSlicer",
    "Cura",
  ])
})

test("a Mac's own Applications folder counts too", async () => {
  await mkdir(path.join(root, "Applications/BambuStudio.app"), { recursive: true })

  expect(await findSlicers(on("darwin"))).toContainEqual({ name: "Bambu Studio", printers: [], chosen: undefined })
})

test.skipIf(process.platform === "win32")(
  "on Linux a Flatpak and an AppImage that may run count, one that may not does not",
  async () => {
    await put(".local/share/flatpak/exports/bin/com.prusa3d.PrusaSlicer")
    await put("Downloads/OrcaSlicer_Linux_AppImage_Ubuntu2404_V2.5.4.AppImage")

    expect((await findSlicers(on("linux"))).map((slicer) => slicer.name)).toEqual(["PrusaSlicer"])
    await chmod(path.join(root, "Downloads/OrcaSlicer_Linux_AppImage_Ubuntu2404_V2.5.4.AppImage"), 0o755)

    expect((await findSlicers(on("linux"))).map((slicer) => slicer.name)).toEqual(["OrcaSlicer", "PrusaSlicer"])
  },
)

test("the printers are the ones the person set up, with what the slicer chooses for each", async () => {
  const machines = "roaming/BambuStudio/system/BBL/machine"

  await put("programs/Bambu Studio/bambu-studio.exe")
  await put(
    "roaming/BambuStudio/BambuStudio.conf",
    `${JSON.stringify({
      models: [{ vendor: "BBL", model: "Bambu Lab P2S", nozzle_diameter: '"0.4"' }],
      presets: { machine: "Mine" },
    })}\n# MD5 checksum 0123456789ABCDEF\n`,
  )
  await put(
    `${machines}/base.json`,
    JSON.stringify({ name: "base", printable_area: ["0x0", "256x0", "256x250", "0x250"] }),
  )

  const p2s = (nozzle: string) => ({
    name: `Bambu Lab P2S ${nozzle} nozzle`,
    inherits: "base",
    printer_model: "Bambu Lab P2S",
    printer_variant: nozzle,
    default_print_profile: "0.20mm Standard @BBL P2S",
    default_filament_profile: ["Bambu PLA Basic @BBL P2S"],
  })

  await put(`${machines}/a.json`, JSON.stringify(p2s("0.4")))
  await put(`${machines}/b.json`, JSON.stringify(p2s("0.6")))
  await put(`${machines}/broken.json`, "{")
  await put(
    "roaming/BambuStudio/user/default/machine/Mine.json",
    JSON.stringify({
      name: "Mine",
      inherits: "Bambu Lab P2S 0.4 nozzle",
    }),
  )

  // A project that names "Mine" would lose what the person saved in it, so it is left to the slicer.
  expect(await findSlicers(windows())).toEqual([
    {
      name: "Bambu Studio",
      printers: [
        {
          name: "Bambu Lab P2S 0.4 nozzle",
          model: "Bambu Lab P2S",
          nozzle: "0.4",
          process: "0.20mm Standard @BBL P2S",
          filament: "Bambu PLA Basic @BBL P2S",
          middle: [128, 125],
        },
      ],
      chosen: "Mine",
    },
  ])
})

test("a profile that makes no sense costs the printers, never the slicer", async () => {
  await put("programs/Bambu Studio/bambu-studio.exe")
  await put("programs/OrcaSlicer/orca-slicer.exe")
  await put(
    "roaming/BambuStudio/BambuStudio.conf",
    JSON.stringify({ models: [{ vendor: "BBL", model: "Bambu Lab P2S", nozzle_diameter: "0.4" }] }),
  )
  await put(
    "roaming/BambuStudio/system/BBL/machine/a.json",
    JSON.stringify({
      name: "Bambu Lab P2S 0.4 nozzle",
      printer_model: "Bambu Lab P2S",
      printer_variant: "0.4",
      printable_area: "0x0,256x256",
    }),
  )

  expect(await findSlicers(windows())).toEqual([
    { name: "Bambu Studio", printers: [] },
    { name: "OrcaSlicer", printers: [] },
  ])
})

test("an OrcaSlicer that packs its profiles away offers the printers it remembers whole", async () => {
  await put("programs/OrcaSlicer/orca-slicer.exe")
  await put("roaming/OrcaSlicer/system/BBL.opc", "ZCRO")
  await put("roaming/OrcaSlicer/user/default/process/Fast.json", JSON.stringify({ name: "Fast" }))
  await put(
    "roaming/OrcaSlicer/OrcaSlicer.conf",
    JSON.stringify({
      models: [{ vendor: "BBL", model: "Bambu Lab P2S", nozzle_diameter: "0.4" }],
      presets: { machine: "Bambu Lab P2S 0.4 nozzle" },
      orca_presets: [
        { machine: "Bambu Lab P2S 0.4 nozzle", process: "0.20mm Standard @BBL P2S", filament: "Generic PLA" },
        { machine: "Voron 2.4 0.6 nozzle", process: "Fast", filament: "Generic PETG" },
        { machine: "Bambu Lab H2D 0.4 nozzle", process: "0.20mm Standard @BBL H2D", filament: "Generic PLA" },
        { machine: "Unheard Of 0.4 nozzle", process: "0.20mm", filament: "Generic PLA" },
        { machine: "Bambu Lab A1 0.4 nozzle", process: "(vase.3mf)", filament: "Generic PLA" },
      ],
    }),
  )

  expect((await findSlicers(windows()))[0]!.printers).toEqual([
    {
      name: "Bambu Lab P2S 0.4 nozzle",
      model: "Bambu Lab P2S",
      nozzle: "0.4",
      process: "0.20mm Standard @BBL P2S",
      filament: "Generic PLA",
      middle: [128, 128],
    },
    {
      name: "Bambu Lab H2D 0.4 nozzle",
      model: "Bambu Lab H2D",
      nozzle: "0.4",
      process: "0.20mm Standard @BBL H2D",
      filament: "Generic PLA",
      middle: [175, 160],
    },
  ])
})

test("a copy is never written over, the same one is taken again, and its name cannot leave the folder", async () => {
  const folder = path.join(root, "prints")
  const file = (name: string, text: string) => ({ name, bytes: new TextEncoder().encode(text) })

  expect(await keepCopy(file("vase.3mf", "one"), folder)).toBe(path.join(folder, "vase.3mf"))
  expect(await keepCopy(file("vase.3mf", "two"), folder)).toBe(path.join(folder, "vase 2.3mf"))
  expect(await keepCopy(file("vase.3mf", "one"), folder)).toBe(path.join(folder, "vase.3mf"))
  expect(await keepCopy(file("../..\\a:b?.STL", "one"), folder)).toBe(path.join(folder, "a b.STL"))
  expect(keepCopy(file("run.exe", "one"), folder)).rejects.toThrow()
  expect((await readdir(folder)).sort()).toEqual(["a b.STL", "vase 2.3mf", "vase.3mf"])
})
