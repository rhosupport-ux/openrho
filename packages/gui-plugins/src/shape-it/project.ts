import { mark, textsOf } from "./beside"
import { zipTexts } from "./zip"

/** What a slicer knows about a printer the person set up in it. */
export interface Printer {
  readonly name: string
  readonly model: string
  readonly nozzle: string
  readonly process: string
  readonly filament: string
  readonly middle: readonly [number, number]
}

const main = "3D/3dmodel.model"

/** More colors than a slicer takes from a file; it then asks the person which ones to join. */
const MOST = 16

/**
 * A copy of the editor's 3MF that opens in Bambu Studio and OrcaSlicer with this printer chosen, every color as a
 * filament of its own, and the model in the middle of the bed. The slicer fills in all the rest from its own profiles.
 * Undefined when it has too many colors for that.
 */
export async function forPrinter(bytes: Uint8Array, printer: Printer) {
  const files = await textsOf(bytes)
  const model = files.get(main)!
  const colors = Array.from(model.matchAll(/<m:color color="(#[0-9A-Fa-f]{6})/g), (found) => found[1]!.toUpperCase())
  // Filaments in the order the parts use them; the color of nothing gets none.
  const filaments: string[] = []

  const filament = (color: number) => {
    const at = filaments.indexOf(colors[color]!)

    return at < 0 ? filaments.push(colors[color]!) : at + 1
  }

  const parts: { readonly id: string; readonly name: string; readonly filament: number }[] = []
  const boxes = boxesOf(model)
  const lowest = (axis: number) => boxes.reduce((least, box) => Math.min(least, box.low[axis]!), Infinity)
  const highest = (axis: number) => boxes.reduce((most, box) => Math.max(most, box.high[axis]!), -Infinity)
  const [x, y] = [0, 1].map((axis) => printer.middle[axis]! - (lowest(axis) + highest(axis)) / 2)
  // A slicer lets every loose object down onto the bed. What stands on something else stays there only as part of one.
  const stacked = boxes.some((box) => box.low[2]! > lowest(2) + 0.05)
  const whole = boxes.length + 1000

  const about = (part: { readonly name: string; readonly filament: number }) =>
    `<metadata key="name" value="${part.name}"/><metadata key="extruder" value="${part.filament}"/>`

  const described = () =>
    stacked
      ? `<object id="${whole}">${about(parts[0]!)}${parts.map((part) => `<part id="${part.id}" subtype="normal_part">${about(part)}</part>`).join("")}</object>`
      : parts.map((part) => `<object id="${part.id}">${about(part)}</object>`).join("")

  const painted = model
    .replace(mark, '<metadata name="Application">BambuStudio-02.04.00.00</metadata>')
    .replace(/<object id="(\d+)" name="([^"]*)"[\s\S]*?<\/object>/g, (object, id: string, name: string) => {
      const counts = new Map<number, number>()

      for (const [, color] of object.matchAll(/ p1="(\d+)"/g))
        counts.set(Number(color), (counts.get(Number(color)) ?? 0) + 1)
      const [most = 0] = [...counts].sort((a, b) => b[1] - a[1])[0] ?? []
      const base = filament(most)
      const paint = new Map([...counts.keys()].map((color) => [color, paintCode(filament(color))]))

      parts.push({ id, name, filament: base })

      if (paint.size < 2) return object

      return object.replace(/ p1="(\d+)"/g, (found, color: string) =>
        filament(Number(color)) === base ? found : `${found} paint_color="${paint.get(Number(color))}"`,
      )
    })
    .replace(/<\/resources>\s*<build>([\s\S]*?)<\/build>/, (_, items: string) =>
      stacked
        ? `<object id="${whole}" type="model"><components>${items.replaceAll("<item ", "<component ")}</components></object></resources><build><item objectid="${whole}" transform="1 0 0 0 1 0 0 0 1 ${x} ${y} 0"/></build>`
        : `</resources><build>${items.replace(/transform="([^"]*)"/g, (_, transform: string) => {
            const numbers = transform.split(" ").map(Number)

            return `transform="${numbers
              .with(9, numbers[9]! + x!)
              .with(10, numbers[10]! + y!)
              .join(" ")}"`
          })}</build>`,
    )

  if (filaments.length > MOST) return
  files.set(main, painted)
  files.set("Metadata/project_settings.config", JSON.stringify(settings(printer, filaments)))
  files.set("Metadata/model_settings.config", `<?xml version="1.0" encoding="UTF-8"?><config>${described()}</config>`)

  return zipTexts(files)
}

const settings = (printer: Printer, colors: readonly string[]) => ({
  from: "project",
  name: "project_settings",
  version: "02.04.00.00",
  printer_settings_id: printer.name,
  printer_model: printer.model,
  printer_variant: printer.nozzle,
  nozzle_diameter: [printer.nozzle],
  print_settings_id: printer.process,
  filament_settings_id: colors.map(() => printer.filament),
  filament_colour: colors,
  // The slicer cuts every list about filaments to the length of this one, and asks for the other two for each.
  filament_diameter: colors.map(() => "1.75"),
  filament_self_index: colors.map((_, at) => String(at + 1)),
  filament_extruder_variant: colors.map(() => "Direct Drive Standard"),
  // Nothing differs from the slicer's own profiles: it takes them whole.
  different_settings_to_system: ["", ...colors.map(() => ""), ""],
  inherits_group: ["", ...colors.map(() => ""), ""],
})

/** Where each thing lies, as the slicer will see it. */
function boxesOf(model: string) {
  const objects = new Map(
    Array.from(model.matchAll(/<object id="(\d+)"[\s\S]*?<\/object>/g), (found) => [found[1], found[0]] as const),
  )

  return Array.from(model.matchAll(/<item objectid="(\d+)" transform="([^"]*)"/g), ([, id, transform]) => {
    const t = transform!.split(" ").map(Number)
    const low = [Infinity, Infinity, Infinity]
    const high = [-Infinity, -Infinity, -Infinity]

    for (const [, x, y, z] of objects.get(id)?.matchAll(/<vertex x="([^"]*)" y="([^"]*)" z="([^"]*)"/g) ?? []) {
      for (const axis of [0, 1, 2]) {
        const at = Number(x) * t[axis]! + Number(y) * t[3 + axis]! + Number(z) * t[6 + axis]! + t[9 + axis]!

        low[axis] = Math.min(low[axis]!, at)
        high[axis] = Math.max(high[axis]!, at)
      }
    }

    return { low, high }
  })
}

/** How Bambu Studio and OrcaSlicer write "this whole triangle is filament n": two bits of kind, then the number. */
export const paintCode = (filament: number) =>
  filament < 3 ? (filament << 2).toString(16).toUpperCase() : `${(filament - 3).toString(16).toUpperCase()}C`
