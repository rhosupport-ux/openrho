import {
  Box3,
  Vector3,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  Group,
  Mesh,
  MeshStandardMaterial,
  SRGBColorSpace,
  RepeatWrapping,
  type Object3D,
} from "three"
import type { ReadModel, ReadThing } from "./reader"
import { sealed } from "./sealed"

/** Millimetres, as printers count; glTF counts in metres. */
const GLTF_MM = 1000

/** A model as it stands: y up, in millimetres, with its own colours and pictures. */
export type Standing = { readonly model: Object3D; readonly parts: number; readonly notes: readonly string[] }

/** Turns what the reader found into one thing to look at. */
export async function standModel(read: ReadModel): Promise<Standing> {
  const model = new Group()
  const things = new Group()

  // Printers count z upward, the screen y.
  things.rotation.x = -Math.PI / 2
  model.add(things)

  const plates = new Map<number, Group>()

  for (const thing of read.things) {
    const plate = plates.get(thing.plate) ?? new Group()

    plates.set(thing.plate, plate)
    plate.add(await drawThing(thing))
  }

  if (plates.size) things.add(...sideBySide([...plates.values()]))

  let parts = read.things.length

  for (const file of read.gltf) {
    const { GLTFLoader } = await import("three/examples/jsm/loaders/GLTFLoader.js")
    const scene = (await new GLTFLoader().parseAsync(sealed(file.bytes).slice().buffer, "")).scene

    scene.scale.setScalar(GLTF_MM)
    scene.traverse((item) => {
      if (item instanceof Mesh) parts++
    })
    model.add(scene)
  }

  const box = new Box3().setFromObject(model, true)
  const length = box.getSize(new Vector3()).length()

  // A shape without any size, or with points that are no numbers, cannot be framed.
  if (box.isEmpty() || !(length > 0) || !Number.isFinite(length)) throw new Error()

  return { model, parts, notes: read.notes }
}

/** Lays the plates of a project in a row, so their parts do not stand in one another. */
export function sideBySide(plates: readonly Group[]) {
  let edge: number | undefined

  plates.forEach((plate) => {
    const box = new Box3().setFromObject(plate)

    // A tenth of a plate between two of them reads as a gap at any size.
    if (edge !== undefined) plate.position.x = edge - box.min.x + (box.max.x - box.min.x) / 10
    edge = box.max.x + plate.position.x
  })

  return plates
}

async function drawThing(thing: ReadThing) {
  const geometry = new BufferGeometry()

  geometry.setAttribute("position", new BufferAttribute(thing.pos, 3))
  geometry.setIndex(new BufferAttribute(thing.idx, 1))

  if (thing.uv) geometry.setAttribute("uv", new BufferAttribute(thing.uv, 2))

  // A colour belongs to a face, so its corners stop being shared.
  const drawn = thing.col ? paintFaces(geometry.toNonIndexed(), thing.col) : geometry

  drawn.computeVertexNormals()

  const map = thing.uv && thing.picture ? await pictureOf(thing.picture) : null

  const mesh = new Mesh(
    drawn,
    new MeshStandardMaterial({
      color: thing.col || map ? "#ffffff" : (thing.hex ?? "#8455c4"),
      map,
      vertexColors: !!thing.col,
      roughness: 0.55,
      metalness: 0,
    }),
  )

  mesh.castShadow = true
  mesh.receiveShadow = true
  mesh.name = thing.name

  return mesh
}

/** One colour for each face, as 0xRRGGBB. */
export function paintFaces(geometry: BufferGeometry, faces: Uint32Array) {
  const colors = new Float32Array(faces.length * 9)
  const color = new Color()

  faces.forEach((face, index) => {
    color.setHex(face)

    for (let corner = 0; corner < 3; corner++) color.toArray(colors, index * 9 + corner * 3)
  })
  geometry.setAttribute("color", new BufferAttribute(colors, 3))

  return geometry
}

async function pictureOf(picture: { type: string; bytes: Uint8Array }) {
  const bitmap = await createImageBitmap(new Blob([picture.bytes.slice()], { type: picture.type }))
  const canvas = document.createElement("canvas")

  canvas.width = bitmap.width
  canvas.height = bitmap.height
  canvas.getContext("2d")?.drawImage(bitmap, 0, 0)
  bitmap.close()

  const texture = new CanvasTexture(canvas)

  texture.colorSpace = SRGBColorSpace
  texture.wrapS = RepeatWrapping
  texture.wrapT = RepeatWrapping

  return texture
}
