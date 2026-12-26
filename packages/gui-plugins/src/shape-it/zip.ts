/** A zip of these texts, packed by the browser. */
export async function zipTexts(files: ReadonlyMap<string, string>) {
  const text = new TextEncoder()
  const body: Uint8Array[] = []
  const list: Uint8Array[] = []
  let at = 0

  for (const [name, content] of files) {
    const raw = text.encode(content)
    const packed = await deflate(raw)
    const title = text.encode(name)
    // Version, flags (names are UTF-8), deflate, no time, 1 January 1980, checksum, sizes, length of the name.
    const facts = new DataView(new ArrayBuffer(26))

    facts.setUint16(0, 20, true)
    facts.setUint16(2, 0x800, true)
    facts.setUint16(4, 8, true)
    facts.setUint16(8, 0x21, true)
    facts.setUint32(10, crc32(raw), true)
    facts.setUint32(14, packed.length, true)
    facts.setUint32(18, raw.length, true)
    facts.setUint16(22, title.length, true)

    const shared = new Uint8Array(facts.buffer)
    const place = new DataView(new ArrayBuffer(14))

    place.setUint32(10, at, true)
    body.push(new Uint8Array([0x50, 0x4b, 3, 4]), shared, title, packed)
    list.push(new Uint8Array([0x50, 0x4b, 1, 2, 20, 0]), shared, new Uint8Array(place.buffer), title)
    at += 30 + title.length + packed.length
  }

  const end = new DataView(new ArrayBuffer(22))

  end.setUint32(0, 0x06054b50, true)
  end.setUint16(8, files.size, true)
  end.setUint16(10, files.size, true)
  end.setUint32(12, sum(list), true)
  end.setUint32(16, at, true)

  return joined([...body, ...list, new Uint8Array(end.buffer)])
}

const sum = (pieces: readonly Uint8Array[]) => pieces.reduce((all, piece) => all + piece.length, 0)

function joined(pieces: readonly Uint8Array[]) {
  const whole = new Uint8Array(sum(pieces))

  pieces.reduce((at, piece) => {
    whole.set(piece, at)

    return at + piece.length
  }, 0)

  return whole
}

const deflate = async (bytes: Uint8Array<ArrayBuffer>) =>
  new Uint8Array(
    await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate-raw"))).arrayBuffer(),
  )

const table = Uint32Array.from({ length: 256 }, (_, start) =>
  Array.from({ length: 8 }).reduce<number>((value) => (value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1), start),
)

const crc32 = (bytes: Uint8Array) =>
  (bytes.reduce((value, byte) => table[(value ^ byte) & 255]! ^ (value >>> 8), 0xffffffff) ^ 0xffffffff) >>> 0
