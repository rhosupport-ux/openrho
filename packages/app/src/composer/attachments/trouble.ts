const OFFICE = /\.(xlsx|xlsm|docx|docm|pptx|pptm)$/i

// Only a small workbook can be an empty one; reading it costs nothing.
const EMPTY_WORKBOOK_BYTES = 64 * 1024

/** What stops an AI from reading this file, seen before it is sent: nothing in it, or a password on it. */
export async function fileTrouble(file: Blob & { readonly name: string }): Promise<"empty" | "locked" | undefined> {
  if (file.size === 0) return "empty"

  if (!OFFICE.test(file.name)) return
  const head = new Uint8Array(await file.slice(0, 4).arrayBuffer())

  // A locked Office file is no ZIP any more but an old container holding a part of this name, in two-byte letters.
  if (head[0] === 0xd0 && head[1] === 0xcf) {
    const text = new TextDecoder("latin1").decode(await file.arrayBuffer())

    return text.includes([..."EncryptedPackage"].join("\0")) ? "locked" : undefined
  }

  if (!/\.xls[xm]$/i.test(file.name) || file.size > EMPTY_WORKBOOK_BYTES) return

  return (await hasCells(new Uint8Array(await file.arrayBuffer()))) === false ? "empty" : undefined
}

/** Whether any sheet of the workbook has a cell; undefined when that can not be told. */
async function hasCells(bytes: Uint8Array<ArrayBuffer>) {
  const view = new DataView(bytes.buffer)
  const letters = new TextDecoder()
  let sheets = 0

  // The list at the end of a ZIP: each part's name, how it is packed and where it stands.
  for (let at = 0; at + 46 <= bytes.length; at++) {
    if (view.getUint32(at, true) !== 0x02014b50) continue
    const nameLength = view.getUint16(at + 28, true)
    const name = letters.decode(bytes.subarray(at + 46, at + 46 + nameLength))

    if (!name.startsWith("xl/worksheets/") || !name.endsWith(".xml")) continue
    sheets++
    const packed = view.getUint16(at + 10, true)
    const start = view.getUint32(at + 42, true)
    const from = start + 30 + view.getUint16(start + 26, true) + view.getUint16(start + 28, true)
    const part = bytes.slice(from, from + view.getUint32(at + 20, true))

    const xml = packed
      ? await new Response(new Blob([part]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).text()
      : letters.decode(part)

    if (/<(?:\w+:)?c[ >/]/.test(xml) || xml.includes("<drawing")) return true
  }

  return sheets > 0 ? false : undefined
}
