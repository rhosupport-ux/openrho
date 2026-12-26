import { getFilename } from "@openrho/util/path"
import { savesInPlace } from "./beside"
import { loadDoor } from "./plug"
import { sealed } from "./sealed"
import type { Door } from "./door"

export interface ModelBytes {
  readonly name: string
  readonly bytes: Uint8Array
}

/** A model on its way to a slicer. */
export interface Printable {
  readonly name: string
  /** A 3MF of another program, which brings print settings of its own. */
  readonly project: boolean
  /** The file as it is; a glTF, which slicers do not read, as a 3MF. */
  file(): Promise<ModelBytes>
  /** The model as the editor's own 3MF. */
  colored(): Promise<ModelBytes>
}

export async function printable(path: string, bytes: Uint8Array): Promise<Printable> {
  const name = getFilename(path)
  const own = await savesInPlace(path, bytes)

  const colored = async () => ({
    name: name.replace(/\.[^.]+$/, ".3mf"),
    bytes: own ? bytes : await asModel(await loadDoor(), name, bytes),
  })

  return {
    name,
    project: !own && /\.3mf$/i.test(name),
    colored,
    file: async () => (/\.(glb|gltf)$/i.test(name) ? colored() : { name, bytes }),
  }
}

/** The model as a 3MF. The editor reads glTF only on a screen, so there it opens out of sight first. */
export async function asModel(door: Door, name: string, bytes: Uint8Array) {
  if (!/\.(glb|gltf)$/i.test(name)) return door.write(await door.read(bytes, name))

  const element = document.createElement("div")

  element.style.cssText = "position:fixed;left:-2000px;width:640px;height:480px"
  document.body.append(element)

  const editor = door.mount(element, {
    bytes: sealed(bytes),
    name,
    theme: "light",
    background: false,
    download: false,
    printer: false,
    onChange() {},
    onPick() {},
    onError() {},
  })

  try {
    await editor.ready

    return await editor.export()
  } finally {
    editor.dispose()
    element.remove()
  }
}
