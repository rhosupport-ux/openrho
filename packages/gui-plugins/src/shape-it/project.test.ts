import { expect, test } from "bun:test"
import { mark, textsOf } from "./beside"
import { loadDoor } from "./plug"
import { printable } from "./printable"
import { forPrinter, paintCode } from "./project"
import { zipTexts } from "./zip"

const printer = {
  name: "Bambu Lab P2S 0.4 nozzle",
  model: "Bambu Lab P2S",
  nozzle: "0.4",
  process: "0.20mm Standard @BBL P2S",
  filament: "Bambu PLA Basic @BBL P2S",
  middle: [128, 125],
} as const

/** A tetrahedron of 20 mm with its corner at the origin. */
const stl = () => {
  const corners = ["0 0 0", "20 0 0", "0 20 0", "0 0 20"]

  const sides = [
    [0, 2, 1],
    [0, 1, 3],
    [0, 3, 2],
    [1, 2, 3],
  ].map((side) => `facet normal 0 0 0 outer loop ${side.map((n) => `vertex ${corners[n]}`).join(" ")} endloop endfacet`)

  return new TextEncoder().encode(`solid part\n${sides.join("\n")}\nendsolid part\n`)
}

const model = async () => (await (await printable("part.stl", stl())).colored()).bytes

test("the copy names the printer, gives each color a filament, and lies in the middle of the bed", async () => {
  const door = await loadDoor()
  const [part] = await door.read(await model(), "part.3mf")

  const two = await door.write([
    { ...part!, id: "a", name: 'Lid & "top"' },
    { ...part!, id: "b", name: "Foot", color: "#112233" },
  ])

  const files = await textsOf((await forPrinter(two, printer))!)
  const settings = JSON.parse(files.get("Metadata/project_settings.config")!)

  expect(settings.printer_settings_id).toBe("Bambu Lab P2S 0.4 nozzle")
  expect(settings.filament_colour).toHaveLength(2)
  expect(settings.filament_settings_id).toEqual([printer.filament, printer.filament])
  expect(files.get("Metadata/model_settings.config")).toContain('value="Lid &amp; &quot;top&quot;"')
  expect(files.get("Metadata/model_settings.config")!.match(/key="extruder" value="\d"/g)).toHaveLength(2)

  const main = files.get("3D/3dmodel.model")!

  expect(main).not.toContain(mark)
  const again = await door.read((await forPrinter(await model(), printer))!, "part.3mf")

  expect(again).toHaveLength(1)
  const placed = /<item [^>]*transform="([^"]*)"/.exec(main)![1]!
  const xs = Array.from(main.matchAll(/<vertex x="([^"]*)"/g), (found) => Number(found[1]))

  expect(Number(placed.split(" ")[9]) + (Math.min(...xs) + Math.max(...xs)) / 2).toBeCloseTo(128, 2)
})

test("what stands on something else goes over as one object, or the slicer would let it fall", async () => {
  const door = await loadDoor()
  const [part] = await door.read(await model(), "part.3mf")
  const place = part!.place.with(14, part!.place[14]! + 20)
  const both = await door.write([part!, { ...part!, id: "top", name: "Top", color: "#112233", place }])
  const files = await textsOf((await forPrinter(both, printer))!)
  const main = files.get("3D/3dmodel.model")!

  expect(main.match(/<item /g)).toHaveLength(1)

  // Each part keeps its height over the other.
  const heights = Array.from(main.matchAll(/<component objectid="\d+" transform="([^"]*)"/g), (found) =>
    Number(found[1]!.split(" ")[11]),
  )

  expect(heights).toHaveLength(2)
  expect(heights[1]! - heights[0]!).toBeCloseTo(20, 2)
  expect(files.get("Metadata/model_settings.config")!.match(/<part id="\d+"/g)).toHaveLength(2)
})

test("a painted triangle keeps its color, and more colors than a slicer takes are left to the slicer", async () => {
  const files = await textsOf(await model())
  const main = files.get("3D/3dmodel.model")!

  files.set(
    "3D/3dmodel.model",
    main.replace("</m:colorgroup>", '<m:color color="#112233FF"/></m:colorgroup>').replace(' p1="0"', ' p1="1"'),
  )

  const painted = (await textsOf((await forPrinter(await zipTexts(files), printer))!)).get("3D/3dmodel.model")!

  expect(painted.match(/paint_color="8"/g)).toHaveLength(1)

  const door = await loadDoor()
  const [part] = await door.read(await model(), "part.3mf")

  const many = Array.from({ length: 17 }, (_, at) => ({
    ...part!,
    id: `p${at}`,
    color: `#0000${(at * 8).toString(16).padStart(2, "0")}`,
  }))

  expect(await forPrinter(await door.write(many), printer)).toBeUndefined()
})

test("filaments are written as the slicers write them", () => {
  expect([1, 2, 3, 4, 16].map(paintCode)).toEqual(["4", "8", "0C", "1C", "DC"])
})

test("a slicer's own project is left alone, and a plain shape goes as it is", async () => {
  expect((await printable("other.3mf", new TextEncoder().encode("PK"))).project).toBe(true)
  expect((await printable("part.stl", stl())).project).toBe(false)
  expect((await (await printable("part.stl", stl())).file()).name).toBe("part.stl")
})
