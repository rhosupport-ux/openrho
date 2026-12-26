/** One part of a file: points in millimetres with z up, triangles, and its colours. */
export type ReadThing = {
  readonly name: string
  /** Which plate of a slicer project it lies on, from 0. The reader puts every plate at the same spot. */
  readonly plate: number
  readonly pos: Float32Array
  readonly idx: Uint32Array
  /** One colour for each face, as 0xRRGGBB. */
  readonly col?: Uint32Array | null
  /** The colour of the whole part, when its faces have none. */
  readonly hex?: string
  readonly uv?: Float32Array | null
  readonly picture?: { readonly type: string; readonly bytes: Uint8Array } | null
}

/** What ShapeRho's reader finds in a file. A glTF file is left whole for three.js. */
export type ReadModel = {
  readonly things: readonly ReadThing[]
  readonly gltf: readonly { readonly name: string; readonly bytes: Uint8Array }[]
  readonly notes: readonly string[]
}

/** `plain` says that the error is written for a person. */
type Answer = { step?: string; done?: ReadModel; error?: string; plain?: boolean }

/** A file without a model in it; its message, if any, is for a person. */
export class ModelProblem extends Error {}

const readerWorker = () =>
  new Worker(new URL("../../vendor/shaperho-editor/a/reader.js", import.meta.url), { type: "module" })

/**
 * Reads STL, 3MF, OBJ and glTF bytes with ShapeRho's own reader, away from the window's thread. Rejects with words a
 * person can read when there is no shape in them.
 */
export function readModel(name: string, bytes: Uint8Array, signal: AbortSignal) {
  return new Promise<ReadModel>((resolve, reject) => {
    const worker = readerWorker()

    const end = () => {
      worker.terminate()
      signal.removeEventListener("abort", stop)
    }

    const stop = () => {
      end()
      reject(new DOMException("The view closed", "AbortError"))
    }

    signal.addEventListener("abort", stop)
    worker.onmessage = (event: MessageEvent<Answer>) => {
      if (event.data.step) return
      end()

      if (event.data.done) return resolve(event.data.done)

      reject(new ModelProblem(event.data.plain ? event.data.error : undefined))
    }

    worker.onerror = () => {
      end()
      reject(new ModelProblem())
    }

    worker.postMessage({ files: [{ name, bytes }] })
  })
}
