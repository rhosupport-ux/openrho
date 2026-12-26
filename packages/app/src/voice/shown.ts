import { bytesToBase64 } from "@openrho/util/base64"
import { MAX_INLINE_BYTES, pictureMime } from "@/composer/attachments/attachments"

/** The one picture a talk is about: the last the person gave, until another comes or the talk ends. */
export type ShownPicture = {
  /** Base64. It stays in memory: never in the transcript, the log or a trace. */
  readonly data: string
  readonly mime: PictureMime
  /** The name a chat sees when the picture is sent to it. */
  readonly name: string
}

export type PictureMime = "image/png" | "image/jpeg" | "image/gif" | "image/webp"

/**
 * The picture each chat already holds. A chat keeps what it was sent, and every copy would take its room, so a
 * picture is known by its bytes: pasted again, or after a rejoin, it is still the same one.
 */
export function createPictureHolds() {
  const held = new Map<string, string>()

  return {
    /** The picture, when this chat does not hold it yet. */
    fresh: (sessionID: string, picture: ShownPicture | undefined) =>
      picture && held.get(sessionID) !== picture.data ? picture : undefined,
    /** Only once it got there: a send that failed takes the picture with it the next time. */
    sent: (sessionID: string, picture: ShownPicture) => void held.set(sessionID, picture.data),
  }
}

/** Why a file the person gave is not a picture the talk can use. */
export type PictureTrouble = "type" | "broken" | "large"

export type PictureRead =
  | { readonly type: "picture"; readonly picture: ShownPicture }
  | { readonly type: "trouble"; readonly trouble: PictureTrouble }

/**
 * Reads a picture with the composer's own rules: the four kinds it sends inline, its inline size limit, and its
 * bytes kept in memory. A file that only claims to be a picture is refused rather than sent to a model that would
 * fail on it.
 */
export async function readPicture(file: File): Promise<PictureRead> {
  if (!(await pictureMime(file))) return { type: "trouble", trouble: "type" }

  if (file.size > MAX_INLINE_BYTES) return { type: "trouble", trouble: "large" }

  const bytes = new Uint8Array(await file.arrayBuffer())
  const mime = sniffPicture(bytes)

  if (!mime) return { type: "trouble", trouble: "broken" }

  return { type: "picture", picture: { data: bytesToBase64(bytes), mime, name: pictureName(file.name, mime) } }
}

/** The files a paste or a drop carries: clipboard items first, then the plain file list. */
export function filesFrom(data: DataTransfer | null | undefined) {
  if (!data) return []

  const items = Array.from(data.items).flatMap((item) => {
    if (item.kind !== "file") return []
    const file = item.getAsFile()

    return file ? [file] : []
  })

  return items.length ? items : Array.from(data.files)
}

/** The first picture among files; a file that only looks like one is left for the read to refuse. */
export function firstPicture(files: readonly File[]) {
  return files.find((file) => file.type.startsWith("image/") || /\.(png|jpe?g|gif|webp)$/i.test(file.name)) ?? files[0]
}

/** The picture as a data URL, for the small preview and for the chat attachment. */
export function pictureUrl(picture: ShownPicture) {
  return `data:${picture.mime};base64,${picture.data}`
}

/** The file a chat receives with the message, in the form the composer sends one. */
export function pictureFile(picture: ShownPicture) {
  return { uri: pictureUrl(picture), name: picture.name }
}

/** The part of a model the catalog needs to tell whether it reads pictures. */
export type PictureModel = {
  readonly providerID: string
  readonly id: string
  readonly capabilities: { readonly input: readonly string[] }
}

/** Whether a model in the catalog reads pictures; one the catalog does not know is given the benefit of the doubt. */
export function seesPictures(
  models: readonly PictureModel[] | undefined,
  ref: { readonly providerID: string; readonly id: string } | undefined,
) {
  if (!ref) return true
  const found = models?.find((model) => model.providerID === ref.providerID && model.id === ref.id)

  return found ? found.capabilities.input.includes("image") : true
}

/** The English source key for a picture that could not be used. */
export function pictureTroubleKey(trouble: PictureTrouble) {
  return `openrho.talk.picture.${trouble}`
}

/** The four picture kinds the composer sends inline, recognised by their own first bytes. */
function sniffPicture(bytes: Uint8Array): PictureMime | undefined {
  const starts = (signature: readonly number[]) => signature.every((byte, at) => bytes[at] === byte)

  const text = (at: number, word: string) =>
    Array.from(word).every((letter, offset) => bytes[at + offset] === letter.charCodeAt(0))

  if (starts([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png"

  if (starts([0xff, 0xd8, 0xff])) return "image/jpeg"

  if (bytes.length >= 6 && (text(0, "GIF87a") || text(0, "GIF89a"))) return "image/gif"

  if (bytes.length >= 12 && text(0, "RIFF") && text(8, "WEBP")) return "image/webp"
}

/** A name whose suffix matches the kind of picture it really is. */
function pictureName(name: string, mime: PictureMime) {
  const extension = { "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp" }[mime]
  const base = name.replace(/\.[^./\\]*$/, "") || "picture"

  return `${base}.${extension}`
}
