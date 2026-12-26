export * as SessionPictureCleanup from "./picture-cleanup.js"

import { Media, MediaPart, Message, TextPart } from "@openrho/ai/effect"
import { Schema } from "effect"
import { optional } from "@openrho/schema/schema"
import type { SessionMessage } from "./message.js"

/**
 * Clean up a thread at 20 pictures. Model makers commonly stop answering somewhere between 20 and 30 pictures in
 * one thread; cleaning at 20 leaves room for the two pictures that stay, the summary, and the next few turns.
 */
export const CLEAN_AT = 20

/** After a clean-up that failed, this many more pictures come in before the chat is read for a summary again. */
export const RETRY_AFTER = 10

/** The type of the error of a clean-up that failed: the chat goes on with all its pictures. */
export const FAILED = "compaction.pictures"

/** The owner's decision: the newest two pictures stay pictures; every older one becomes one line of words. */
export const KEEP_PICTURES = 2

/** A picture kept beside the summary, small enough to travel in the compaction's metadata. */
export const Picture = Schema.Struct({
  mime: Schema.String,
  name: optional(Schema.String),
  data: Schema.String,
})
export type Picture = Schema.Schema.Type<typeof Picture>

const Pictures = Schema.Array(Picture)

/** Metadata key on a compaction message: the newest pictures kept as pictures, and the mark of a picture clean-up. */
export const PICTURES = "pictures"
export const PICTURE_WORDS = "pictureWords"
export const CLEANUP = "pictureCleanup"

export const pictures = (metadata: Record<string, unknown> | undefined): readonly Picture[] => {
  const value = metadata?.[PICTURES]
  return Schema.is(Pictures)(value) ? value : []
}

/** The one-line records of the pictures a clean-up replaced, in the order they were said. */
export const words = (metadata: Record<string, unknown> | undefined): readonly string[] => {
  const value = metadata?.[PICTURE_WORDS]
  return Schema.is(Schema.Array(Schema.String))(value) ? value : []
}

/**
 * The count at which to clean, lowered by a limit a maker taught us. A maker that takes only a few pictures would have
 * the chat summed up every few messages: there the request is trimmed to its newest pictures instead (`media-limit`).
 */
const FEWEST = 8
export const threshold = (learned?: number) =>
  learned !== undefined && learned >= FEWEST ? Math.min(CLEAN_AT, learned) : CLEAN_AT

/** How many pictures the next request would carry: the person's attachments and pictures a tool brought. */
export const count = (messages: ReadonlyArray<SessionMessage.Info>) => {
  let total = 0
  for (const message of messages) {
    if (message.type === "user") {
      total += message.files?.filter((file) => isPicture(file.mime)).length ?? 0
      continue
    }
    if (message.type === "assistant") {
      for (const part of message.content) {
        if (part.type !== "tool" || (part.state.status !== "completed" && part.state.status !== "error")) continue
        total += part.state.content?.filter((item) => item.type === "file" && isPicture(item.mime)).length ?? 0
      }
      continue
    }
    if (message.type === "compaction") total += pictures(message.metadata).length
  }
  return total
}

/** A clean-up must be able to reduce the count: keeping the newest pictures is pointless below that number. */
export const due = (count: number, at: number) => count > KEEP_PICTURES && count >= at

/**
 * Replaces every picture older than the newest `KEEP_PICTURES` with one line naming it and saying what was said
 * about it, and returns the newest pictures as bytes for the compaction's metadata. Works on the request the summary
 * is written from, so the summary reads words instead of a wall of pictures.
 */
export const clean = (
  messages: ReadonlyArray<Message>,
): { readonly messages: Message[]; readonly pictures: Picture[]; readonly words: string[] } => {
  const found: Spot[] = []
  for (const message of messages) collect(message, found)
  const firstKept = Math.max(0, found.length - KEEP_PICTURES)
  const kept = found.slice(firstKept).flatMap((spot) => (spot.picture ? [spot.picture] : []))
  const said = found.slice(0, firstKept).map((spot) => spot.line)

  let index = 0
  const cleaned = messages.map((message) => {
    if (message.role !== "user" && message.role !== "assistant" && message.role !== "tool") return message
    let changed = false
    const content = message.content.map((part) => {
      if (part.type === "media" && isPicture(part.media.mediaType)) {
        const spot = found[index++]
        if (!spot || spot.position >= firstKept) return part
        changed = true
        return TextPart.make(spot.line)
      }
      if (part.type !== "tool-result" || part.result.type !== "content") return part
      let itemChanged = false
      const value = part.result.value.map((item) => {
        if (item.type !== "file" || !isPicture(item.mime)) return item
        const spot = found[index++]
        if (!spot || spot.position >= firstKept) return item
        itemChanged = true
        return { type: "text" as const, text: spot.line }
      })
      if (!itemChanged) return part
      changed = true
      return { ...part, result: { ...part.result, value } }
    })
    return changed ? Message.make({ ...message, content }) : message
  })

  return { messages: cleaned, pictures: kept, words: said }
}

type Spot = {
  readonly position: number
  readonly line: string
  readonly picture: Picture | undefined
}

const LINE = 160

const isPicture = (mime: string) => mime.toLowerCase().startsWith("image/")

const oneLine = (text: string) => {
  const line = text.replace(/\s+/g, " ").trim()
  if (line.length <= LINE) return line
  return `${Array.from(line).slice(0, LINE).join("")}…`
}

const line = (name: string | undefined, origin: string | undefined, said: string) =>
  `[Picture: ${name ?? (origin ? "picture" : "pasted picture")}${origin ? ` (${origin})` : ""} — ${said || "no words with it"}]`

const collect = (message: Message, found: Spot[]) => {
  if (message.role === "user") {
    const text = Message.text(message)
    const checkpoint = text.includes("<conversation-checkpoint>")
    for (const part of message.content) {
      if (part.type !== "media" || !isPicture(part.media.mediaType)) continue
      found.push({
        position: found.length,
        line: line(
          part.filename,
          checkpoint ? "from an earlier clean-up" : undefined,
          checkpoint ? "kept from an earlier clean-up" : oneLine(text),
        ),
        picture: pictureOfMedia(part),
      })
    }
    return
  }
  if (message.role === "assistant") {
    const text = Message.text(message)
    for (const part of message.content) {
      if (part.type !== "media" || !isPicture(part.media.mediaType)) continue
      found.push({
        position: found.length,
        line: line(part.filename, undefined, oneLine(text)),
        picture: pictureOfMedia(part),
      })
    }
    return
  }
  if (message.role !== "tool") return
  for (const part of message.content) {
    if (part.type !== "tool-result" || part.result.type !== "content") continue
    const text = part.result.value.flatMap((item) => (item.type === "text" ? [item.text] : [])).join(" ")
    for (const item of part.result.value) {
      if (item.type !== "file" || !isPicture(item.mime)) continue
      found.push({
        position: found.length,
        line: line(item.name, `from ${part.name}`, oneLine(text)),
        picture: pictureOfFile(item),
      })
    }
  }
}

const pictureOfMedia = (part: MediaPart): Picture | undefined => {
  const inline = part.media.inline()
  if (!inline) return undefined
  return { mime: inline.mime, name: part.filename, data: inline.base64 }
}

const pictureOfFile = (item: {
  readonly uri: string
  readonly mime: string
  readonly name?: string
}): Picture | undefined => {
  const match = /^data:([^;,]+);base64,(.*)$/s.exec(item.uri)
  if (!match) return undefined
  return { mime: item.mime, name: item.name, data: match[2]! }
}

/** A picture from metadata as a request part, so the newest two stay pictures after a clean-up. */
export const part = (picture: Picture): MediaPart =>
  MediaPart.make(Media.base64(picture.data, picture.mime), { filename: picture.name })
