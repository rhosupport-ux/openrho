import { spawn } from "node:child_process"
import { access, mkdir, readdir, readFile, writeFile } from "node:fs/promises"
import path from "node:path"
import { inFront } from "./in-front"

/** Where to look: this computer, or a made-up one in a test. */
export interface Computer {
  readonly platform: NodeJS.Platform
  readonly home: string
  readonly env: NodeJS.ProcessEnv
}

/** A printer the person set up in their slicer, with what the slicer itself would choose for it. */
export interface SlicerPrinter {
  /** The slicer's own name for it, such as "Bambu Lab P2S 0.4 nozzle". */
  readonly name: string
  readonly model: string
  readonly nozzle: string
  readonly process: string
  readonly filament: string
  /** The middle of its bed, in millimeters. */
  readonly middle: readonly [number, number]
}

export interface Slicer {
  readonly name: string
  readonly printers: readonly SlicerPrinter[]
  /** The name of the printer that is chosen in it now. */
  readonly chosen?: string
}

interface Known {
  readonly name: string
  /** Under the programs folder; a `*` stands for a version. */
  readonly windows: readonly string[]
  readonly mac: readonly string[]
  /** On the `PATH`, and as a Flatpak. */
  readonly linux: readonly string[]
  readonly image: RegExp
  /** The folder of its settings. Only these slicers take a printer from the file that is opened. */
  readonly settings?: string
}

const known: readonly Known[] = [
  {
    name: "Bambu Studio",
    windows: ["Bambu Studio/bambu-studio.exe", "BambuStudio/bambu-studio.exe"],
    mac: ["BambuStudio.app", "Bambu Studio.app"],
    linux: ["bambu-studio", "BambuStudio", "com.bambulab.BambuStudio"],
    image: /^Bambu_?Studio.*\.AppImage$/i,
    settings: "BambuStudio",
  },
  {
    name: "OrcaSlicer",
    windows: ["OrcaSlicer/orca-slicer.exe"],
    mac: ["OrcaSlicer.app"],
    linux: ["orca-slicer", "OrcaSlicer", "com.orcaslicer.OrcaSlicer", "io.github.softfever.OrcaSlicer"],
    image: /^Orca_?Slicer.*\.AppImage$/i,
    settings: "OrcaSlicer",
  },
  {
    name: "PrusaSlicer",
    windows: ["Prusa3D/PrusaSlicer/prusa-slicer.exe"],
    mac: ["PrusaSlicer.app", "Original Prusa Drivers/PrusaSlicer.app"],
    linux: ["prusa-slicer", "PrusaSlicer", "com.prusa3d.PrusaSlicer"],
    image: /^PrusaSlicer.*\.AppImage$/i,
  },
  {
    name: "Cura",
    windows: ["UltiMaker Cura */UltiMaker-Cura.exe", "Ultimaker Cura */Ultimaker-Cura.exe"],
    mac: ["UltiMaker Cura.app", "Ultimaker Cura.app"],
    linux: ["cura", "UltiMaker-Cura", "com.ultimaker.cura"],
    image: /^Ulti[Mm]aker[-_ ]Cura.*\.AppImage$/,
  },
]

/** The slicers on this computer, each with the printers the person set up in it. */
export async function findSlicers(computer: Computer) {
  const found = await Promise.all(
    known.map(async (slicer): Promise<readonly Slicer[]> => {
      if (!(await programOf(slicer, computer))) return []

      return [{ name: slicer.name, ...(await printersOf(slicer, computer).catch(() => ({ printers: [] }))) }]
    }),
  )

  return found.flat()
}

/**
 * Keeps a copy of the file in the person's own prints folder and opens it in the slicer. The slicer saves its project
 * there too, so a copy that is there already is never written over.
 */
export async function openInSlicer(
  file: { readonly name: string; readonly bytes: Uint8Array },
  slicer: string,
  folder: string,
  computer: Computer,
) {
  const wanted = known.find((item) => item.name === slicer)
  const program = wanted && (await programOf(wanted, computer))

  if (!program) throw new Error(`${slicer} is not on this computer`)
  const copy = await keepCopy(file, folder)

  await inFront(
    () =>
      new Promise<void>((resolve, reject) => {
        const child = spawn(
          computer.platform === "darwin" ? "open" : program,
          computer.platform === "darwin" ? ["-a", program, copy] : [copy],
          { detached: true, stdio: "ignore" },
        )

        child.once("error", reject)
        // The slicer lives on without us; only its start is waited for.
        child.once("spawn", () => {
          child.unref()
          resolve()
        })
      }),
  )
}

export async function keepCopy(file: { readonly name: string; readonly bytes: Uint8Array }, folder: string) {
  const kind = /\.(3mf|stl|obj)$/i.exec(file.name)?.[0]

  if (!kind) throw new Error("Not a file for a slicer")

  const stem =
    path.win32
      .basename(file.name)
      .slice(0, -kind.length)
      // oxlint-disable-next-line no-control-regex -- names from files may hold them, and Windows takes none
      .replace(/[<>:"/\\|?*\u0000-\u001f]/g, " ")
      .replace(/^[. ]+|[. ]+$/g, "")
      .slice(0, 80) || "Model"

  await mkdir(folder, { recursive: true })

  for (let number = 1; ; number++) {
    const copy = path.join(folder, `${stem}${number > 1 ? ` ${number}` : ""}${kind}`)
    const there = await readFile(copy).catch(() => undefined)

    if (there && Buffer.compare(there, file.bytes) === 0) return copy

    if (there) continue

    const written = await writeFile(copy, file.bytes, { flag: "wx" }).then(
      () => true,
      (error: NodeJS.ErrnoException) => {
        if (error.code === "EEXIST") return false
        throw error
      },
    )

    if (written) return copy
  }
}

async function programOf(slicer: Known, { platform, home, env }: Computer) {
  if (platform === "win32") {
    const roots = [
      env.ProgramFiles,
      env["ProgramFiles(x86)"],
      env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, "Programs"),
    ]

    const places = roots.flatMap((root) => (root ? slicer.windows.map((place) => ({ root, place })) : []))

    return first((await Promise.all(places.map(({ root, place }) => versions(root, place)))).flat())
  }

  if (platform === "darwin")
    return first(
      ["/Applications", path.join(home, "Applications")].flatMap((root) =>
        slicer.mac.map((app) => path.join(root, app)),
      ),
    )

  // A Flatpak puts a starter of its own into these two folders.
  const folders = [
    ...(env.PATH ?? "").split(":").filter(Boolean),
    "/var/lib/flatpak/exports/bin",
    path.join(home, ".local/share/flatpak/exports/bin"),
  ]

  const installed = await first(folders.flatMap((folder) => slicer.linux.map((name) => path.join(folder, name))))

  if (installed) return installed

  // An AppImage lies wherever it was downloaded to, and starts only when it may be run.
  const images = await Promise.all(
    ["Applications", "AppImages", ".local/bin", "bin", "Downloads", "Desktop"].map(async (folder) =>
      (await names(path.join(home, folder)))
        .filter((name) => slicer.image.test(name))
        .sort(newestFirst)
        .map((name) => path.join(home, folder, name)),
    ),
  )

  return first(images.flat(), 1)
}

/** A place whose folder carries a version, newest first. */
async function versions(root: string, place: string) {
  if (!place.includes("*")) return [path.join(root, place)]
  const [folder, program] = place.split("/")
  const start = folder!.replace("*", "")

  return (await names(root))
    .filter((name) => name.startsWith(start))
    .sort(newestFirst)
    .map((name) => path.join(root, name, program!))
}

const newestFirst = (a: string, b: string) => b.localeCompare(a, "en", { numeric: true })

async function first(candidates: readonly string[], mode?: number) {
  for (const candidate of candidates) {
    if (
      await access(candidate, mode).then(
        () => true,
        () => false,
      )
    )
      return candidate
  }
}

const names = (folder: string) => readdir(folder).catch((): string[] => [])

interface Profile {
  readonly name?: string
  readonly inherits?: string
  readonly printer_model?: string
  readonly printer_variant?: string
  readonly default_print_profile?: string
  readonly default_filament_profile?: readonly string[]
  readonly printable_area?: readonly string[]
}

interface Settings {
  readonly models?: readonly { readonly vendor: string; readonly model: string; readonly nozzle_diameter: string }[]
  readonly presets?: { readonly machine?: string }
  /** OrcaSlicer: what the person used last on each printer. */
  readonly orca_presets?: readonly {
    readonly machine?: string
    readonly process?: string
    readonly filament?: string
  }[]
}

/** Read from the slicer's own settings, which it keeps the same way on every system. */
async function printersOf(slicer: Known, computer: Computer): Promise<Omit<Slicer, "name">> {
  if (!slicer.settings) return { printers: [] }
  const folder = await settingsFolder(slicer, slicer.settings, computer)
  const settings = folder && (await json<Settings>(path.join(folder, `${slicer.settings}.conf`)))

  if (!folder || !settings) return { printers: [] }
  const system = path.join(folder, "system")
  const vendors = await names(system)

  const all = await Promise.all(
    vendors.map(async (vendor) => {
      const profiles = await profilesIn(path.join(system, vendor, "machine"))
      const wanted = settings.models?.filter((model) => model.vendor === vendor) ?? []

      const own = [...profiles.values()].filter((profile) =>
        wanted.some(
          (model) =>
            model.model === profile.printer_model &&
            Array.from(model.nozzle_diameter.matchAll(/\d+(?:\.\d+)?/g), String).includes(
              profile.printer_variant ?? "",
            ),
        ),
      )

      return { profiles, own }
    }),
  )

  const bases = new Map(all.flatMap(({ profiles }) => [...profiles]))
  const printers = all.flatMap(({ own }) => own.flatMap((profile) => printer(profile, bases) ?? []))

  // A project that names a profile the person saved would open with the slicer's defaults in its place. Those stay
  // for the person to choose in the slicer, which keeps the printer in use there.
  const saved = new Set(
    (await readdir(path.join(folder, "user"), { recursive: true }).catch((): string[] => [])).map((file) =>
      path.basename(file, ".json"),
    ),
  )

  // OrcaSlicer 2.5 packs its profiles into one file of its own kind. What it remembers of each printer still says enough.
  const remembered = (settings.orca_presets ?? []).flatMap(({ machine, process, filament }) => {
    const [, model, nozzle] = /^(.+) (\d+(?:\.\d+)?) nozzle$/.exec(machine ?? "") ?? []

    const middle = middles.get(model ?? "")

    if (!machine || !model || !nozzle || !middle || printers.some((item) => item.name === machine)) return []

    // A name in brackets belongs to one project and means nothing in another.
    if (!process || !filament || process.startsWith("(") || filament.startsWith("(")) return []

    if ([machine, process, filament].some((name) => saved.has(name))) return []

    return [{ name: machine, model, nozzle, process, filament, middle }]
  })

  return { printers: [...printers, ...remembered], chosen: settings.presets?.machine }
}

/**
 * The middle of the bed of each Bambu Lab printer, from Bambu Studio's own profiles, for an OrcaSlicer that packs its
 * profiles away. A printer that is not here is chosen in the slicer: a guess would lay the model over the edge.
 */
const middles = new Map<string, readonly [number, number]>([
  ...["A1", "P1P", "P1S", "P2S", "P3C", "X1", "X1 Carbon", "X1E", "X2D"].map(
    (model) => [`Bambu Lab ${model}`, [128, 128]] as const,
  ),
  ...["A2L", "H2C", "H3C"].map((model) => [`Bambu Lab ${model}`, [165, 160]] as const),
  ...["H2D", "H2D Pro"].map((model) => [`Bambu Lab ${model}`, [175, 160]] as const),
  ["Bambu Lab H2S", [170, 160]],
  ["Bambu Lab A1 mini", [90, 90]],
])

function printer(profile: Profile, profiles: ReadonlyMap<string, Profile>): SlicerPrinter | undefined {
  const value = <K extends keyof Profile>(key: K) => {
    let at: Profile | undefined = profile

    // A profile that stands on itself would never end.
    for (let depth = 0; at && depth < 20; depth++) {
      if (at[key]?.length) return at[key]
      at = profiles.get(at.inherits ?? "")
    }
  }

  const corners = (value("printable_area") ?? []).map((corner) => corner.split("x").map(Number))
  const [x, y] = [0, 1].map((axis) => corners.map((corner) => corner[axis]!))
  const process = value("default_print_profile")
  const filament = value("default_filament_profile")?.[0]
  const model = value("printer_model")
  const nozzle = value("printer_variant")

  if (!profile.name || !process || !filament || !model || !nozzle || !x?.length || !y?.length) return
  const middle = [(Math.min(...x) + Math.max(...x)) / 2, (Math.min(...y) + Math.max(...y)) / 2] as const

  if (!middle.every(Number.isFinite)) return

  return { name: profile.name, model, nozzle, process, filament, middle }
}

async function settingsFolder(slicer: Known, name: string, { platform, home, env }: Computer) {
  if (platform === "win32") return env.APPDATA && path.join(env.APPDATA, name)

  if (platform === "darwin") return path.join(home, "Library/Application Support", name)

  return first([
    path.join(env.XDG_CONFIG_HOME || path.join(home, ".config"), name),
    ...slicer.linux.filter((id) => id.includes(".")).map((id) => path.join(home, ".var/app", id, "config", name)),
  ])
}

async function profilesIn(folder: string) {
  const files = (await names(folder)).filter((name) => name.endsWith(".json"))
  const profiles = await Promise.all(files.map((name) => json<Profile>(path.join(folder, name))))

  return new Map(profiles.flatMap((profile) => (profile?.name ? [[profile.name, profile] as const] : [])))
}

/** A slicer's settings file; it may end in a line with its checksum. A file that cannot be read tells nothing. */
async function json<T>(file: string) {
  try {
    // SAFETY: the slicer wrote it; a field of another kind makes the reading below fail for that slicer's printers only
    return JSON.parse((await readFile(file, "utf8")).replace(/\n# MD5[^\n]*\s*$/, "")) as T
  } catch {
    return undefined
  }
}
