const main = "3D/3dmodel.model"

/** All the files the editor writes into a 3MF. */
const written = ["[Content_Types].xml", "_rels/.rels", main]

export const mark = '<metadata name="Application">ShapeRho</metadata>'

/** Any tag, or any word in one, that the editor does not write and so would lose: a title, a texture, a support. */
const foreign = new RegExp(
  `<(?!/|(?:${[
    "\\?xml [^>]*\\?",
    "model [^>]*",
    'metadata name="Application"',
    "(?:resources|mesh|vertices|triangles|build) ?/?",
    'object(?: (?:(?:id|name|partnumber|pid|pindex)="[^"]*"|type="model"))*',
    'vertex(?: [xyz]="[^"]*")* ?/',
    'triangle(?: (?:v[123]|pid|p1)="[^"]*")* ?/',
    'item(?: (?:objectid|transform)="[^"]*")* ?/',
    'm:colorgroup id="[^"]*" ?/?',
    'm:color color="#[0-9A-Fa-f]{6}(?:[Ff]{2})?" ?/',
  ].join("|")})>)`,
)

/**
 * Whether shaping may save into the file itself: only a 3MF from the editor, or one made for it, that holds nothing the
 * editor would lose. Whatever else somebody brought stays as it is, and a copy is shaped.
 */
export async function savesInPlace(path: string, bytes: Uint8Array) {
  if (!path.toLowerCase().endsWith(".3mf")) return false
  const { unzip } = await import("../../vendor/shaperho-editor/a/reader.js")

  try {
    const files = unzip(bytes)

    if ([...files.keys()].some((name) => !written.includes(name))) return false
    const model = new TextDecoder().decode(await files.get(main)?.bytes())

    return model.includes(mark) && !foreign.test(model)
  } catch {
    // No zip, or too large to look through.
    return false
  }
}

/** The texts in a 3MF by their names. */
export async function textsOf(bytes: Uint8Array) {
  const { unzip } = await import("../../vendor/shaperho-editor/a/reader.js")

  return new Map(
    await Promise.all(
      Array.from(unzip(bytes), async ([name, file]) => [name, new TextDecoder().decode(await file.bytes())] as const),
    ),
  )
}

/**
 * A free path beside the original for the file that is shaped, so the one somebody brought stays as it is:
 * `owl.stl` gives `owl shaped.3mf`, then `owl shaped 2.3mf`.
 */
export async function besidePath(path: string, exists: (path: string) => Promise<boolean>) {
  const stem = path.replace(/\.[^./\\]+$/, "")
  let candidate = `${stem} shaped.3mf`

  for (let number = 2; await exists(candidate); number++) candidate = `${stem} shaped ${number}.3mf`

  return candidate
}
