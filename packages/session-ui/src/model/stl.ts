import { STLLoader } from "three/examples/jsm/loaders/STLLoader.js"

export function isModelFile(name: string) {
  return /\.stl$/i.test(name)
}

/** An STL file's shape, with its triangle count and its size along x, y and z in the file's millimetres. */
export function readStl(bytes: ArrayBuffer) {
  const geometry = parse(bytes)
  const corners = geometry?.getAttribute("position")

  if (!geometry || !corners || corners.count < 3) return
  geometry.computeBoundingBox()
  const box = geometry.boundingBox!
  const size: [number, number, number] = [box.max.x - box.min.x, box.max.y - box.min.y, box.max.z - box.min.z]

  if (!size.every(Number.isFinite) || Math.max(...size) <= 0) return

  return { geometry, triangles: corners.count / 3, size }
}

function parse(bytes: ArrayBuffer) {
  try {
    return new STLLoader().parse(bytes)
  } catch {
    return
  }
}

/** The size as a person reads it: "30 × 20 × 5 mm". */
export function sizeLabel(size: readonly number[]) {
  return `${size.map((side) => Math.round(side * 10) / 10).join(" × ")} mm`
}
