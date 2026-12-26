import { ModelProblem } from "./reader"

/** One white point, in place of a picture that lies elsewhere. */
const white =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGP4DwABAQEAsTj2FAAAAABJRU5ErkJggg=="

const JSON_CHUNK = 0x4e4f534a

/**
 * A glTF that calls nobody when it is opened. Its buffers and pictures may name any address, and a loader fetches them,
 * so whoever sent the file would hear when and where it is opened. Only what the file brings itself is kept: a picture
 * from elsewhere turns white, a shape from elsewhere is no model.
 */
export function sealed(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)

  if (new TextDecoder("latin1").decode(bytes.subarray(0, 4)) !== "glTF") return closed(bytes) ?? bytes

  const parts: Uint8Array<ArrayBuffer>[] = [bytes.slice(0, 12)]
  let changed = false

  // Every piece of JSON, not only the first: the loader takes the last one.
  for (let at = 12; at + 8 <= bytes.length; ) {
    const length = view.getUint32(at, true)
    const chunk = bytes.slice(at, at + 8 + length)
    const json = view.getUint32(at + 4, true) === JSON_CHUNK ? closed(chunk.subarray(8)) : undefined

    at += 8 + length

    if (!json) {
      parts.push(chunk)
      continue
    }

    // Pieces end on a multiple of four, filled with blanks.
    const body = new Uint8Array(Math.ceil(json.length / 4) * 4).fill(32)
    const head = chunk.slice(0, 8)

    body.set(json)
    new DataView(head.buffer).setUint32(0, body.length, true)
    parts.push(head, body)
    changed = true
  }

  if (!changed) return bytes

  const whole = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0))

  parts.reduce((at, part) => {
    whole.set(part, at)

    return at + part.length
  }, 0)
  new DataView(whole.buffer).setUint32(8, whole.length, true)

  return whole
}

type Named = { uri?: string }

/** The JSON without addresses, or undefined when it has none. */
function closed(json: Uint8Array) {
  // SAFETY: only these two lists are read, and a file without them, or with something else there, is no glTF and throws
  const file = JSON.parse(new TextDecoder().decode(json)) as { buffers?: Named[]; images?: Named[] }
  const elsewhere = (item: Named) => item.uri !== undefined && !/^data:/i.test(item.uri)

  if (file.buffers?.some(elsewhere)) throw new ModelProblem()

  if (!file.images?.some(elsewhere)) return
  const images = file.images.map((image) => (elsewhere(image) ? { ...image, uri: white } : image))

  return new TextEncoder().encode(JSON.stringify({ ...file, images }))
}
