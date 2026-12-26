export * as SessionModelRequest from "./model-request.js"

import {
  ai,
  AssistantMessage,
  type ContentPart,
  GenerationOptions,
  type GenerationOptionsFields,
  LanguageModel,
  type LLMRequestInput,
  type LLMRequest,
  Media,
  type MediaPart,
  Message,
  SystemPart,
  ToolMessage,
  type ToolResultPart,
  UserMessage,
  TextPart,
  type StreamOptions,
} from "@openrho/ai/effect"
import type {
  SessionCompaction,
  SessionContext,
  SessionGenerate,
  SessionRequest,
  SessionRequestKind,
  SessionTitle,
} from "@openrho/plugin/effect/session"
import type { Agent } from "@openrho/schema/agent"
import type { Model } from "@openrho/schema/model"
import type { Content } from "@openrho/schema/tool"
import { Cause, Context, Effect, Layer, Option, Result, Stream } from "effect"
import { HttpClientRequest, HttpClientResponse } from "effect/http"
import { makeLocationNode } from "@openrho/util/effect/app-node"
import { App } from "../app.js"
import { Instructions } from "../instructions/index.js"
import { Mime } from "../mime.js"
import { Pdf } from "../pdf.js"
import { Permission } from "../permission.js"
import { PluginHooks } from "../plugin/hooks.js"
import { QuestionTool } from "../tool/plugin/question.js"
import { Tool } from "../tool.js"
import { SessionAffinity } from "./affinity.js"
import { SessionHookMessage } from "./hook-message.js"
import { MediaLimit } from "./media-limit.js"
import { SessionPictureWords } from "./picture-words.js"
import { SessionModelTransport } from "./model-transport.js"
import { SessionRunnerModel } from "./runner/model.js"
import { SessionSchema } from "./schema.js"
import { aboutPerson, profileNode, ProfileReader } from "../rho/profile.js"
import { SessionSystemPrompt } from "./system-prompt.js"
import { PlainModel } from "./runner/plain-model.js"
import { toLLMMessages } from "./runner/to-llm-message.js"
import type { SessionMessage } from "./message.js"

const IMAGE_BYTES_TRIGGER = 25 * 1024 * 1024 // 25 MiB
const IMAGE_BYTES_TARGET = 15 * 1024 * 1024 // 15 MiB
// Audio and video are larger and fewer, so they keep a few of the newest within a budget of their own. Together with the
// image budget a request stays under Gemini's 100 MB inline limit.
const AUDIO_VIDEO_TRIGGER = { bytes: 60 * 1024 * 1024, count: 4 }
const AUDIO_VIDEO_TARGET = { bytes: 30 * 1024 * 1024, count: 2 }
const IMAGE_REMOVED =
  "[This image was removed to reduce the request size and is no longer visible. Do not make claims about its contents from memory. If needed, retrieve it again with an available tool or ask the user to attach it again.]"
// Compaction's summary sizing only: a turn sends no output limit when the catalog has none (primaryOutputLimit).
const OUTPUT_TOKEN_FALLBACK = 32_000
// Compaction's summary sizing only; a turn asks for the model's whole catalog output.
const OUTPUT_TOKEN_MAX = 256_000
// Prompt text is estimated at about 4 characters per token, which can run low on dense text such as code.
const ESTIMATE_ERROR = 0.15
// Share of the window a turn leaves unused when its output limit is fitted to the room left. Providers count a few
// tokens more than we do (chat template, tool schemas), and strict ones reject input plus output past the window.
// Compaction sizes its summary against its own reserve instead.
const WINDOW_HEADROOM = 0.01
// Never ask for less; only reachable with automatic compaction off, since it keeps the window from filling this far.
const OUTPUT_TOKEN_MIN = 1_024

/** Tool errors, plus the user declining a permission or dismissing a question. */
export type ExecuteError = Tool.Error | Permission.DeclinedError | QuestionTool.CancelledError

export interface Prepared<Event = SessionRequest> {
  readonly event: Event
  readonly request: LLMRequest
  readonly options: StreamOptions
  readonly retry: (event: PluginHooks.Domains["session"]["retry"]) => Effect.Effect<void>
  /** Runs a tool call against the tools this request advertised. */
  readonly executeTool: (
    input: Parameters<Tool.Snapshot["execute"]>[0],
  ) => Effect.Effect<Tool.NormalizedResult, ExecuteError>
}

/** One picture this model cannot see, for the words that stand in for it. */
export interface PictureAsk {
  readonly mime: string
  readonly name: string | undefined
  readonly data: string
  readonly focus: string
  /** How many pictures of this request have no words yet, this one included: what the person is asked about. */
  readonly pictures: number
}

export interface Input {
  readonly session: SessionSchema.Info
  readonly agent: Agent.ID
  readonly model: SessionRunnerModel.Resolved
  readonly tools?: Tool.Snapshot
  readonly system: Array<SystemPart>
  readonly messages: Array<SessionHookMessage.RequestMessage>
  readonly toolChoice?: LLMRequestInput["toolChoice"]
  /** Only the durable runner may use a stateful WebSocket. */
  readonly webSocket?: "session"
  /** Prompt size, measured by the provider or estimated. The default output limit leaves room for it. */
  readonly inputTokens?: { readonly measured: number; readonly estimated: number }
  /**
   * Words for a picture this model cannot see. Only a primary step passes this, so compaction and titles use what is
   * already kept and never look at a picture again.
   */
  readonly describePicture?: (picture: PictureAsk) => Effect.Effect<string | undefined>
  /** Where RHOBEAR Vision is, so the way out fits: nobody is told to add what they have, or to turn on what is off. */
  readonly vision?: SessionPictureWords.Here
}

const fitted = (requested: number, limit: Model.Info["limit"], inputTokens?: Input["inputTokens"], headroom = 0) => {
  if (inputTokens === undefined || limit.context <= 0) return requested
  const room =
    Math.floor(limit.context * (1 - headroom)) -
    inputTokens.measured -
    Math.ceil(inputTokens.estimated * (1 + ESTIMATE_ERROR))
  return Math.min(requested, Math.max(OUTPUT_TOKEN_MIN, room))
}

/** The output limit compaction sizes its summary with: the catalog limit, fitted to the room the prompt leaves. */
export const outputLimit = (limit: Model.Info["limit"], inputTokens?: Input["inputTokens"], headroom = 0) =>
  fitted(
    Math.min(limit.output > 0 ? limit.output : OUTPUT_TOKEN_FALLBACK, OUTPUT_TOKEN_MAX),
    limit,
    inputTokens,
    headroom,
  )

/**
 * A turn's default output limit: no cap of ours. The model's whole catalog output, fitted only
 * to the room left in its window. With no catalog limit it is undefined, so the provider's own default applies.
 */
export const primaryOutputLimit = (
  limit: Model.Info["limit"],
  inputTokens?: Input["inputTokens"],
  headroom = WINDOW_HEADROOM,
) => (limit.output > 0 ? fitted(limit.output, limit, inputTokens, headroom) : undefined)

export const baseTranscript = (input: {
  readonly agent: Agent.Info
  readonly model: SessionRunnerModel.Resolved
  readonly tools: Tool.Snapshot
  readonly initial: ReadonlyArray<Instructions.Rendered>
  readonly messages: ReadonlyArray<SessionMessage.Info>
}) => {
  const metadataKey = input.model.model.api.metadataKey ?? input.model.model.provider
  return {
    metadataKey,
    system: [
      SystemPart.make(
        input.agent.system
          ? input.agent.system
          : SessionSystemPrompt.make(
              input.model.capabilities.tools ? input.tools.definitions.map((tool) => tool.name) : [],
            ),
      ),
      {
        ...SystemPart.make(Instructions.join(input.initial)),
        metadata: { experimental: { instructions: input.initial } },
      },
    ].filter((part) => part.text.length > 0),
    // Hooks read each stored message's metadata on the messages built from it; `prepare` strips it before the request.
    messages: input.messages.flatMap((message) =>
      toLLMMessages([message], input.model.ref, metadataKey, input.model.thinks).map(
        (item): SessionHookMessage.RequestMessage =>
          message.metadata === undefined || item.id !== message.id ? item : { ...item, metadata: message.metadata },
      ),
    ),
  }
}

const mimeToModality = (mime: string) => {
  if (mime.startsWith("image/")) return "image"
  if (mime.startsWith("audio/")) return "audio"
  if (mime.startsWith("video/")) return "video"
  if (mime === "application/pdf") return "pdf"
}

// xAI rejects any other image type (e.g. GIF) with invalid_image, and the stored image would fail every later turn.
const XAI_IMAGE_MIMES = new Set(["image/png", "image/jpeg", "image/webp"])

// Only Gemini's protocols carry audio and video; other protocols reject them, even for a model that lists the modality
// (e.g. a Gemini model behind an OpenAI Chat-compatible route).
const AUDIO_VIDEO_APIS = new Set(["generate-content", "interactions"])

/** Why a media part cannot go as it is. `blind` is a picture the model takes no pictures of, which Vision may read. */
type MediaProblem = {
  readonly kind: "blind" | "broken" | "unsupported"
  readonly words: string
}

type MediaUpdate = MediaProblem | { readonly mime: string } | { readonly text: string } | undefined

const unsupportedMedia = (
  media: {
    readonly mime: string
    readonly name: string | undefined
    readonly inline:
      | { readonly kind: "base64"; readonly data: string }
      | { readonly kind: "bytes"; readonly data: Uint8Array }
      | undefined
    readonly data: () => Uint8Array | undefined
  },
  capabilities: Model.Capabilities,
  provider: string | undefined,
  api: string | undefined,
): MediaUpdate => {
  // Stored media can carry any case or parameters (MCP servers report them as-is), so classify the bare type.
  const declared = Mime.essence(media.mime)
  const modality = mimeToModality(declared)
  if (!modality) return
  const label = media.name ? `"${media.name}"` : modality
  let mime = declared
  if (modality === "image" && media.inline !== undefined) {
    const valid =
      media.inline.kind === "base64" ? Mime.isValidBase64(media.inline.data) : media.inline.data.byteLength > 0
    if (!valid)
      return {
        kind: "broken",
        words: `ERROR: Cannot read ${label} (the image data is empty or not valid base64). Inform the user.`,
      }
    const detected =
      media.inline.kind === "base64"
        ? Mime.detectMediaFromBase64(media.inline.data)
        : Mime.detectMedia(media.inline.data.subarray(0, 64))
    if (detected !== undefined && !detected.startsWith("image/"))
      return {
        kind: "broken",
        words: `ERROR: Cannot read ${label} (unsupported image format: ${detected}). Inform the user.`,
      }
    if (detected !== undefined) mime = detected
  }
  const noInput = !capabilities.input.some((item) => item.startsWith(modality))
  const unsupported = noInput
    ? modality
    : (modality === "audio" || modality === "video") && api !== undefined && !AUDIO_VIDEO_APIS.has(api)
      ? modality
      : provider === "xai" && modality === "image" && !XAI_IMAGE_MIMES.has(mime)
        ? mime
        : undefined
  if (unsupported)
    return {
      // A picture this model cannot take at all is the one Vision may read. Every other refusal keeps today's words.
      kind: noInput && modality === "image" ? "blind" : "unsupported",
      words: `ERROR: Cannot read ${label} (this model does not support ${unsupported} input). Inform the user.`,
    }
  // Providers reject a PDF that needs a password, and the stored one would fail every later turn.
  const bytes = modality === "pdf" ? media.data() : undefined
  if (bytes && Pdf.needsPassword(bytes))
    return {
      kind: "broken",
      words: `ERROR: Cannot read ${media.name ? `"${media.name}"` : "pdf"} (the PDF is password protected). Inform the user and ask for a copy without a password.`,
    }
  if (mime !== declared) return { mime }
}

// The inline budget counts base64 characters, which are ASCII, so a string's length is its size without scanning it.
// Remote and provider-referenced media carry no local payload and never count toward the inline budget.
export const mediaBytes = (media: Media.Asset) => {
  if (media.source.type === "base64") return media.source.data.length
  if (media.source.type === "bytes") return Math.ceil(media.source.data.byteLength / 3) * 4
  return 0
}

const mapChanged = <T>(items: ReadonlyArray<T>, map: (item: T) => T): ReadonlyArray<T> => {
  let out: Array<T> | undefined
  for (let i = 0; i < items.length; i++) {
    const item = items[i]!
    const next = map(item)
    if (out) {
      out.push(next)
      continue
    }
    if (next === item) continue
    out = items.slice(0, i)
    out.push(next)
  }
  return out ?? items
}

type MediaSource = {
  readonly mime: string
  readonly name: string | undefined
  readonly bytes: () => number
  readonly inline:
    | { readonly kind: "base64"; readonly data: string }
    | { readonly kind: "bytes"; readonly data: Uint8Array }
    | undefined
  readonly data: () => Uint8Array | undefined
}

const mediaOf = (part: MediaPart): MediaSource => {
  const source = part.media.source
  return {
    mime: part.media.mediaType,
    name: part.filename,
    bytes: () => mediaBytes(part.media),
    inline:
      source.type === "bytes"
        ? { kind: "bytes", data: source.data }
        : source.type === "base64"
          ? { kind: "base64", data: source.data }
          : undefined,
    data: () =>
      source.type === "bytes" ? source.data : source.type === "base64" ? Buffer.from(source.data, "base64") : undefined,
  }
}

const fileOf = (item: { readonly uri: string; readonly mime: string; readonly name?: string }): MediaSource => {
  const base64 = /^data:[^,]*;base64,/i.test(item.uri) ? item.uri.slice(item.uri.indexOf(",") + 1) : undefined
  return {
    mime: item.mime,
    name: item.name,
    bytes: () => item.uri.length,
    inline: base64 === undefined ? undefined : { kind: "base64", data: base64 },
    data: () => (base64 === undefined ? undefined : Buffer.from(base64, "base64")),
  }
}

/** Replaces media with text or a repaired MIME type; messages without changes are returned unchanged. */
const replaceMedia = (
  messages: LLMRequest["messages"],
  replace: (media: MediaSource, source: SessionPictureWords.Source) => MediaUpdate,
) => {
  const media = (part: MediaPart, from: SessionPictureWords.Source) => {
    const update = replace(mediaOf(part), from)
    if (update === undefined) return part
    if ("kind" in update) return TextPart.make(update.words)
    if ("text" in update) return TextPart.make(update.text)
    const source = part.media.source
    if (source.type !== "base64" && source.type !== "bytes") return part
    return { ...part, media: Media.from({ ...source, mediaType: update.mime }, part.media) }
  }
  const toolResult = (part: ToolResultPart) => {
    if (part.result.type !== "content") return part
    const result = part.result
    const value = mapChanged(result.value, (item): Content => {
      if (item.type !== "file") return item
      const update = replace(fileOf(item), "tool")
      if (update === undefined) return item
      if ("kind" in update) return { type: "text", text: update.words }
      if ("text" in update) return { type: "text", text: update.text }
      const base64 = /^data:[^,]*;base64,/i.test(item.uri) ? item.uri.slice(item.uri.indexOf(",") + 1) : undefined
      if (base64 === undefined) return { ...item, mime: update.mime }
      return { ...item, mime: update.mime, uri: `data:${update.mime};base64,${base64}` }
    })
    return value === result.value ? part : { ...part, result: { ...result, value } }
  }
  return mapChanged(messages, (message) => {
    switch (message.role) {
      case "system":
        return message
      case "user": {
        const content = mapChanged(message.content, (part) => (part.type === "media" ? media(part, "person") : part))
        return content === message.content ? message : new UserMessage({ ...message, content })
      }
      case "assistant": {
        const content = mapChanged(message.content, (part) => {
          if (part.type === "media") return media(part, "assistant")
          return part.type === "tool-result" ? toolResult(part) : part
        })
        return content === message.content ? message : new AssistantMessage({ ...message, content })
      }
      case "tool": {
        const content = mapChanged(message.content, toolResult)
        return content === message.content ? message : new ToolMessage({ ...message, content })
      }
    }
  })
}

/**
 * Replaces media the model cannot take with words. A blind picture the chat already had described becomes those
 * words, so compaction and a local model read what Vision said instead of today's error.
 */
export const unsupportedParts = (
  messages: LLMRequest["messages"],
  capabilities: Model.Capabilities,
  provider?: string,
  api?: string,
  known?: ReadonlyMap<string, string>,
) =>
  replaceMedia(messages, (media, source) => {
    const update = unsupportedMedia(media, capabilities, provider, api)
    if (update === undefined || !("kind" in update) || update.kind !== "blind" || known === undefined) return update
    // Nothing kept means nothing to look up: a large picture need not be decoded and hashed for an empty map.
    if (known.size === 0) return update
    const inline = media.inline
    if (inline === undefined) return update
    const data = inline.kind === "base64" ? inline.data : Buffer.from(inline.data).toString("base64")
    const words = known.get(SessionPictureWords.key(data))
    return words === undefined ? update : { text: SessionPictureWords.described(media.name, words, source) }
  })

/** Whether the model answers from this computer itself, such as one in Ollama. */
const runsHere = (model: SessionRunnerModel.Resolved) => {
  const base = model.model.api.baseURL

  return (
    typeof base === "string" &&
    URL.canParse(base) &&
    /^(localhost|127(\.\d+){3}|\[::1\]|0\.0\.0\.0)$/.test(new URL(base).hostname.replace(/\.$/, ""))
  )
}

/** What the request would say about one media part: its problem, or the MIME it repairs it to. */
const mediaUpdate = (part: MediaPart, capabilities: Model.Capabilities, provider?: string, api?: string) =>
  unsupportedMedia(mediaOf(part), capabilities, provider, api)

const messageText = (message: LLMRequest["messages"][number]) =>
  message.content.flatMap((part) => (part.type === "text" ? [part.text] : [])).join(" ")

/** Whether Vision can read this picture: one it cannot take keeps today's words instead of a look. */
const describable = (media: MediaSource) => {
  const inline = media.inline
  if (inline === undefined) return false
  if (inline.kind === "bytes") return SessionPictureWords.takes(inline.data, media.mime)
  return Mime.isValidBase64(inline.data) && SessionPictureWords.takes(Buffer.from(inline.data, "base64"), media.mime)
}

/** Turns pictures Vision cannot read into the words the model would get for them anyway: no look is spent on them. */
const unreadablePictures = (
  messages: LLMRequest["messages"],
  model: SessionRunnerModel.Resolved,
  vision: SessionPictureWords.Here,
) =>
  replaceMedia(messages, (media) => {
    const update = unsupportedMedia(media, model.capabilities, model.model.provider, model.model.api.name)
    if (update === undefined || !("kind" in update) || update.kind !== "blind") return update
    if (describable(media)) return undefined
    return { text: SessionPictureWords.unread(update.words, vision) }
  })

const base64Of = (media: MediaSource) =>
  media.inline === undefined
    ? undefined
    : media.inline.kind === "base64"
      ? media.inline.data
      : Buffer.from(media.inline.data).toString("base64")

/** For a model on this computer, whose pictures are never sent away: what Vision once said, else the way out. */
const pictureWaysOut = (
  messages: LLMRequest["messages"],
  model: SessionRunnerModel.Resolved,
  known: ReadonlyMap<string, string>,
  vision: SessionPictureWords.Here,
) =>
  replaceMedia(messages, (media, source) => {
    const update = unsupportedMedia(media, model.capabilities, model.model.provider, model.model.api.name)
    if (update === undefined || !("kind" in update) || update.kind !== "blind") return update
    const data = known.size === 0 ? undefined : base64Of(media)
    const words = data === undefined ? undefined : known.get(SessionPictureWords.key(data))

    return {
      text:
        words === undefined
          ? SessionPictureWords.unread(update.words, vision)
          : SessionPictureWords.described(media.name, words, source),
    }
  })

/** How many pictures of a request a blind model has no words for. The same picture twice is one look. */
const unknownPictures = (
  messages: LLMRequest["messages"],
  model: SessionRunnerModel.Resolved,
  known: ReadonlyMap<string, string>,
) => {
  const found = new Set<string>()

  replaceMedia(messages, (media) => {
    const update = unsupportedMedia(media, model.capabilities, model.model.provider, model.model.api.name)
    const data = update !== undefined && "kind" in update && update.kind === "blind" ? base64Of(media) : undefined
    const hash = data === undefined ? undefined : SessionPictureWords.key(data)

    if (hash !== undefined && !known.has(hash)) found.add(hash)

    return undefined
  })

  return found.size
}

/**
 * The focus each message brings, read from the person's own words before media became errors or notes: another
 * attachment's error text and filename are not the person's question. A message with no words keeps the one before it,
 * as a picture sent alone usually answers the question just asked.
 */
const pictureFocuses = (messages: LLMRequest["messages"]) =>
  messages.map((message) => {
    if (message.role !== "user") return undefined
    const text = messageText(message)
    // A notice or a checkpoint stands where a user's words do, but it is not the person asking.
    if (text === SessionPictureWords.TOLD || text.startsWith("<conversation-checkpoint>")) return undefined
    const focus = SessionPictureWords.focusOf(text)
    return focus === "" ? undefined : focus
  })

/**
 * Replaces every picture this model cannot see with words from Vision. A picture Vision cannot read now keeps today's
 * words plus the way out, so the chat goes on. No picture is left to send, so the provider's image budget has nothing
 * to bound and never drops one before Vision sees it.
 */
const describePictures = Effect.fnUntraced(function* (
  messages: LLMRequest["messages"],
  model: SessionRunnerModel.Resolved,
  describe: NonNullable<Input["describePicture"]>,
  known: ReadonlyMap<string, string>,
  vision: SessionPictureWords.Here,
  focuses: ReadonlyArray<string | undefined>,
) {
  const pictures = unknownPictures(messages, model, known)

  const picture = (part: MediaPart, focus: string, source: SessionPictureWords.Source): Effect.Effect<ContentPart> =>
    Effect.gen(function* () {
      const update = mediaUpdate(part, model.capabilities, model.model.provider, model.model.api.name)
      if (update === undefined || !("kind" in update) || update.kind !== "blind") return part
      const inline = part.media.inline()
      // A picture that stays on a server has no bytes here; Vision cannot read it, so the model gets the way out.
      if (inline === undefined) return TextPart.make(SessionPictureWords.unread(update.words, vision))
      const description = yield* describe({
        mime: inline.mime,
        name: part.filename,
        data: inline.base64,
        focus,
        pictures,
      })
      if (description === undefined) return TextPart.make(SessionPictureWords.unread(update.words, vision))
      return TextPart.make(SessionPictureWords.described(part.filename, description, source))
    })

  const file = (
    item: { readonly type: "file"; readonly uri: string; readonly mime: string; readonly name?: string },
    focus: string,
  ) =>
    Effect.gen(function* () {
      const base64 = /^data:[^,]*;base64,/i.test(item.uri) ? item.uri.slice(item.uri.indexOf(",") + 1) : undefined
      if (base64 === undefined) return item
      const next = yield* picture(
        { type: "media", media: Media.base64(base64, item.mime), filename: item.name },
        focus,
        "tool",
      )
      return next.type === "text" ? { type: "text" as const, text: next.text } : item
    })

  const one = (message: LLMRequest["messages"][number], focus: string): Effect.Effect<LLMRequest["messages"][number]> =>
    Effect.gen(function* () {
      const content = yield* Effect.forEach(
        message.content,
        (part): Effect.Effect<ContentPart> => {
          if (part.type === "media")
            return picture(
              part,
              focus,
              message.role === "user" ? "person" : message.role === "tool" ? "tool" : "assistant",
            )
          if (part.type !== "tool-result" || part.result.type !== "content") return Effect.succeed(part)
          const result = part.result
          return Effect.forEach(
            result.value,
            (item): Effect.Effect<Content> => (item.type === "file" ? file(item, focus) : Effect.succeed(item)),
            { concurrency: 4 },
          ).pipe(
            Effect.map((value) => {
              const changed = value.some((item, index) => item !== result.value[index])
              return changed ? { ...part, result: { ...result, value } } : part
            }),
          )
        },
        { concurrency: 4 },
      )
      const changed = content.some((part, index) => part !== message.content[index])
      return changed ? Message.make({ ...message, content }) : message
    })

  const out: Array<LLMRequest["messages"][number]> = []
  let focus = ""
  for (const [index, message] of messages.entries()) {
    focus = focuses[index] ?? focus
    out.push(yield* one(message, focus))
  }
  return out
})

const mediaKind = (mime: string): MediaLimit.MediaKind | undefined => mimeToModality(Mime.essence(mime))

const removedNote = (media: { mime: string; name: string | undefined }) => {
  const kind = mediaKind(media.mime)
  if (kind === "image") return IMAGE_REMOVED
  const label = kind === "pdf" ? "PDF" : (kind ?? "attachment")
  return `[This ${label} was removed to reduce the request size and is no longer available. Do not make claims about its contents from memory. If needed, read ${media.name ?? "the file"} again or ask the user to attach it again.]`
}

const forEachMedia = (messages: LLMRequest["messages"], visit: (mime: string, size: number) => void) => {
  for (const message of messages) {
    for (const part of message.content) {
      if (part.type === "media") {
        visit(part.media.mediaType, mediaBytes(part.media))
        continue
      }
      if (part.type !== "tool-result" || part.result.type !== "content") continue
      for (const item of part.result.value) {
        if (item.type === "file") visit(item.mime, item.uri.startsWith("data:") ? item.uri.length : 0)
      }
    }
  }
}

/** Counts sendable media parts per kind and sums their inline byte size in `boundMedia` units. */
export const measureMedia = (messages: LLMRequest["messages"]) => {
  const counts = { image: 0, pdf: 0, video: 0, audio: 0 }
  let bytes = 0
  forEachMedia(messages, (mime, size) => {
    const kind = mediaKind(mime)
    if (kind === undefined) return
    counts[kind]++
    bytes += size
  })
  return { counts, bytes }
}

/** The image budget alone, as `boundMedia` applies it before audio and video. */
const boundPictures = (messages: LLMRequest["messages"], overrides?: MediaLimit.Bounds) => {
  const base = bound(
    messages,
    (mime) => mediaKind(mime) === "image",
    { bytes: IMAGE_BYTES_TRIGGER },
    { bytes: IMAGE_BYTES_TARGET },
  )
  const cap = overrides?.counts?.image
  if (cap === undefined) return base
  return bound(
    base,
    (mime) => mediaKind(mime) === "image",
    { bytes: Infinity, count: cap.trigger },
    { bytes: Infinity, count: cap.target },
  )
}

/** Keeps the newest media within default and learned budgets, replacing older items with a note to read them again. */
export const boundMedia = (messages: LLMRequest["messages"], overrides?: MediaLimit.Bounds) => {
  const base = boundPictures(
    bound(
      messages,
      (mime) => {
        const kind = mediaKind(mime)
        return kind === "audio" || kind === "video"
      },
      AUDIO_VIDEO_TRIGGER,
      AUDIO_VIDEO_TARGET,
    ),
    overrides,
  )
  if (overrides === undefined) return base
  const counted = MediaLimit.KINDS.reduce((current, kind) => {
    const cap = overrides.counts?.[kind]
    // The image cap was already applied by boundPictures.
    if (cap === undefined || kind === "image") return current
    return bound(
      current,
      (mime) => mediaKind(mime) === kind,
      { bytes: Infinity, count: cap.trigger },
      { bytes: Infinity, count: cap.target },
    )
  }, base)
  if (overrides.totalBytes === undefined) return counted
  return bound(
    counted,
    (mime) => mediaKind(mime) !== undefined,
    { bytes: overrides.totalBytes.trigger },
    { bytes: overrides.totalBytes.target },
  )
}

type Budget = { readonly bytes: number; readonly count?: number }

const bound = (
  messages: LLMRequest["messages"],
  matches: (mime: string) => boolean,
  trigger: Budget,
  target: Budget,
) => {
  const sizes: Array<number> = []
  forEachMedia(messages, (mime, size) => {
    if (matches(mime)) sizes.push(size)
  })
  if (sizes.length === 0) return messages
  // Replay the media in order, dropping the oldest down to the target whenever the kept payload passes the trigger.
  // A new item then moves the cut only every (trigger - target) instead of on every request, so the replaced prefix,
  // and with it the provider's prompt cache, stays the same between cuts.
  let cut = 0
  let kept = 0
  for (let index = 0; index < sizes.length; index++) {
    kept += sizes[index]!
    if (kept <= trigger.bytes && index + 1 - cut <= (trigger.count ?? Infinity)) continue
    while (kept > target.bytes || index + 1 - cut > (target.count ?? Infinity)) kept -= sizes[cut++]!
  }
  if (cut === 0) return messages

  let index = 0
  return replaceMedia(messages, (media) => {
    if (!matches(media.mime)) return
    return index++ < cut ? { text: removedNote(media) } : undefined
  })
}

type Definitions = PluginHooks.Domains["session"]["context"]["tools"]

/** Builds the model request for each session flow. Each entry runs its own plugin hook. */
export interface Interface {
  readonly primary: (input: Input) => Effect.Effect<Prepared<SessionContext>>
  readonly compaction: (input: Input) => Effect.Effect<Prepared<SessionCompaction>>
  readonly generate: (input: Input) => Effect.Effect<Prepared<SessionGenerate>>
  readonly title: (input: Input) => Effect.Effect<Prepared<SessionTitle>>
}

export class Service extends Context.Service<Service, Interface>()("@openrho/SessionModelRequest") {}

export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const hooks = yield* PluginHooks.Service
    const transport = yield* SessionModelTransport.Service
    const app = yield* App.Service
    const readProfile = yield* ProfileReader
    const mediaLimits = Option.getOrUndefined(yield* Effect.serviceOption(MediaLimit.Service))
    const prepare = Effect.fn("SessionModelRequest.prepare")(function* <
      S extends SessionRequest & { tools?: Definitions },
    >(kind: SessionRequestKind, input: Input, shape: (draft: SessionRequest, tools: Definitions) => Effect.Effect<S>) {
      const session = input.session
      const profile = kind === "primary" ? yield* Effect.promise(() => readProfile().catch(() => null)) : null
      const about = aboutPerson(profile)
      const model = input.model
      const scope = { sessionID: session.id, agent: input.agent, model: model.ref, kind }
      const tools = input.tools ?? {
        definitions: [],
        execute: () => new Tool.Error({ message: "Tools are not available for this request" }),
      }
      // Remember which tool each definition object came from. Hooks rename a tool by moving
      // its definition to a new key, so after the hook we find the tool by object identity.
      // Definitions are shared across steps and sessions, and hooks may edit schemas in place,
      // so each hook gets a deep copy.
      const given = new Map(
        tools.definitions.map(
          (t) => [{ description: t.description, input: JSON.parse(JSON.stringify(t.inputSchema)) }, t] as const,
        ),
      )
      // Hooks see messages in hook shape; with none to run, the history isn't converted at all.
      const converted = yield* hooks.has("session", kind === "primary" ? "context" : kind, model.ref.providerID)
      // Hooks see the default output limit and may change or remove it. Titles and generate keep the provider default,
      // because their reasoning is hard to budget.
      const shaped = yield* shape(
        {
          sessionID: session.id,
          model: model.ref,
          system: about ? [SystemPart.make(about), ...input.system] : input.system,
          messages: converted ? input.messages.map(SessionHookMessage.toHook) : input.messages,
          options:
            kind === "primary"
              ? (() => {
                  const maxTokens = primaryOutputLimit(model.limit, input.inputTokens)
                  return maxTokens === undefined ? {} : { maxTokens }
                })()
              : kind === "compaction"
                ? { maxTokens: outputLimit(model.limit, input.inputTokens) }
                : {},
        },
        Object.fromEntries(Array.from(given, ([d, t]) => [t.name, d])),
      )
      // Match by identity first, then by key. Entries matching neither were invented by a
      // hook and are dropped. `t.name` stays the real name so execution can map renames back.
      const byName = new Map(tools.definitions.map((t) => [t.name, t]))
      const hooked = new Map(
        Object.entries(shaped.tools ?? {}).flatMap(([name, d]) => {
          const t = given.get(d) ?? byName.get(name)
          return t ? [[name, { ...t, description: d.description, inputSchema: d.input }] as const] : []
        }),
      )
      const entries = Object.entries(shaped.options)
      const generation = Object.fromEntries(
        entries.filter(([k]) => Object.hasOwn(GenerationOptions.fields, k)),
      ) as GenerationOptionsFields
      const native = Object.fromEntries(entries.filter(([k]) => !Object.hasOwn(GenerationOptions.fields, k)))
      const affinity = SessionAffinity.get(session)
      // A step that asks for one tool by force (a title, a summary) says itself what it needs.
      const plain = !model.capabilities.tools && input.toolChoice === undefined
      const fit = (messages: LLMRequest["messages"]) => (plain ? PlainModel.withoutTools(messages) : messages)
      // What Vision already said about this chat's pictures, read before the metadata is stripped for the provider.
      const known = SessionPictureWords.recall(input.messages)
      // Strip the stored metadata hooks could read, so it never reaches the provider.
      const stored = (converted ? shaped.messages.map(SessionHookMessage.fromHook) : input.messages).map((message) => {
        const { metadata, ...rest } = message
        return metadata === undefined ? message : Message.make(rest)
      })
      const bounds = mediaLimits?.bounds(session.id, model)
      // A person who runs the model here did not ask for a picture to leave the computer; the model can still ask to.
      const here = runsHere(model)
      const describe = kind === "primary" && !here ? input.describePicture : undefined
      const sees = model.capabilities.input.some((item) => item.startsWith("image"))
      // A blind model's pictures become words before the request is built. Pictures Vision cannot read become words
      // first, so no look is spent on them. The provider's image budget never runs here: no picture is left to send.
      const vision = input.vision ?? "absent"
      const messages =
        kind !== "primary" || sees
          ? stored
          : here
            ? pictureWaysOut(stored, model, known, vision)
            : describe === undefined
              ? stored
              : yield* describePictures(
                  unreadablePictures(fit(stored), model, vision),
                  model,
                  describe,
                  known,
                  vision,
                  pictureFocuses(stored),
                )
      const base = ai.request({
        model: model.model,
        http: {
          headers: {
            "x-openrho-session-id": session.id,
            ...(session.parentID ? { "x-openrho-parent-session-id": session.parentID } : {}),
            "x-session-affinity": affinity,
            "X-Session-Id": affinity,
            ...(session.parentID ? { "x-parent-session-id": session.parentID } : {}),
            "User-Agent": App.useragent(app),
            "x-openrho-project": session.projectID,
            "x-openrho-session": affinity,
            "x-openrho-client": app.name,
          },
        },
        // TODO: Persist cache lineage so nested forks reuse the root session's cache key.
        affinity: /^ses_[0-9a-f]{64}$/.test(affinity) ? affinity.slice(4) : affinity,
        cache: model.cache?.ttl === undefined ? undefined : { ttl: model.cache.ttl },
        system: shaped.system,
        messages: boundMedia(
          unsupportedParts(fit(messages), model.capabilities, model.model.provider, model.model.api.name, known),
          bounds,
        ),
        tools: plain ? [] : Array.from(hooked, ([name, t]) => ({ ...t, name })),
        toolChoice: input.toolChoice,
        ...generation,
        native: Object.keys(native).length === 0 ? undefined : native,
      })

      const baseURL = base.model.api.baseURL
      const modelHook = yield* hooks.trigger("session", "model.request", {
        ...scope,
        baseURL,
        headers: { ...base.http?.headers },
      })
      const request = {
        ...base,
        model:
          modelHook.baseURL !== undefined && modelHook.baseURL !== baseURL
            ? LanguageModel.update(base.model, { api: base.model.api.with({ baseURL: modelHook.baseURL }) })
            : base.model,
        http: { ...base.http, headers: Object.keys(modelHook.headers).length === 0 ? undefined : modelHook.headers },
      }
      const hasHttpHooks =
        (yield* hooks.has("session", "http.request", model.ref.providerID)) ||
        (yield* hooks.has("session", "http.response", model.ref.providerID))
      const http: StreamOptions["http"] = hasHttpHooks
        ? (req, handler) =>
            Effect.gen(function* () {
              const request = yield* HttpClientRequest.toWeb(req)
              const before = yield* hooks.trigger("session", "http.request", { ...scope, request, response: undefined })
              const reply = (sent: HttpClientRequest.HttpClientRequest, response: Response) =>
                hooks
                  .trigger("session", "http.response", { ...scope, request: before.request, response })
                  .pipe(Effect.map((after) => HttpClientResponse.fromWeb(sent, after.response)))
              if (before.response) return yield* reply(HttpClientRequest.fromWeb(before.request), before.response)
              // A hook that kept the request object cannot have replaced its body, so the original body is sent as is.
              // Reading it back would hold a second full copy of the request, screenshots included, for the whole call.
              const sent =
                before.request === request
                  ? HttpClientRequest.setBody(HttpClientRequest.fromWeb(request), req.body)
                  : before.request.body
                    ? HttpClientRequest.bodyUint8Array(
                        HttpClientRequest.fromWeb(before.request),
                        new Uint8Array(yield* Effect.promise(() => before.request.clone().arrayBuffer())),
                        before.request.headers.get("content-type") ?? undefined,
                      )
                    : HttpClientRequest.fromWeb(before.request)
              const res = yield* handler(sent)
              const response = new Response(
                [204, 205, 304].includes(res.status) ? null : yield* Stream.toReadableStreamEffect(res.stream),
                { status: res.status, headers: res.headers },
              )
              return yield* reply(sent, response)
            })
        : undefined
      // HTTP hooks wrap every HTTP request, including the WebSocket fallback path. The route decides
      // which transport actually carries the request, so both hook families are always offered.
      const webSocket =
        input.webSocket === "session" && model.transport === "websocket"
          ? transport.bind(
              session.id,
              {
                handshake: (connect) =>
                  hooks
                    .trigger("session", "experimental.ws.handshake", {
                      ...scope,
                      url: connect.url,
                      headers: connect.headers,
                    })
                    .pipe(Effect.map((event) => ({ url: event.url, headers: event.headers }))),
                send: (frame) =>
                  hooks
                    .trigger("session", "experimental.ws.send", { ...scope, frame })
                    .pipe(Effect.map((event) => event.frame)),
                receive: (frame) =>
                  hooks
                    .trigger("session", "experimental.ws.receive", { ...scope, frame })
                    .pipe(Effect.map((event) => event.frame)),
              },
              model.chunkTimeout,
            )
          : undefined

      return {
        event: shaped,
        request,
        options: { ...(http ? { http } : {}), ...(webSocket ? { webSocket } : {}) },
        retry: (event: Parameters<Prepared["retry"]>[0]) =>
          hooks.trigger("session", "retry", event).pipe(Effect.asVoid),
        // Permission.assert and the question tool throw declines as defects so tools cannot
        // catch them and turn a "no" into model-visible output. Recover them here as failures,
        // including declines a tool rethrew and its wrapper attached to a Tool.Error, as Promise
        // plugin tools do.
        executeTool: (call: Parameters<Prepared["executeTool"]>[0]) =>
          tools.execute({ ...call, definitions: hooked }).pipe(
            Effect.catchCauseFilter(
              (cause) => {
                const decline = cause.reasons
                  .map((r) => (Cause.isDieReason(r) ? r.defect : Cause.isFailReason(r) ? r.error.error : undefined))
                  .find(
                    (value): value is Permission.DeclinedError | QuestionTool.CancelledError =>
                      value instanceof Permission.DeclinedError || value instanceof QuestionTool.CancelledError,
                  )
                return decline ? Result.succeed(decline) : Result.fail(cause)
              },
              (decline) => Effect.fail(decline),
            ),
          ),
      }
    })

    const agentHook =
      (name: "context" | "compaction" | "generate", agent: Agent.ID) => (draft: SessionRequest, tools: Definitions) =>
        hooks.trigger("session", name, { ...draft, agent, tools })

    return Service.of({
      primary: (input) => prepare("primary", input, agentHook("context", input.agent)),
      compaction: (input) => prepare("compaction", input, agentHook("compaction", input.agent)),
      generate: (input) => prepare("generate", input, agentHook("generate", input.agent)),
      title: (input) => prepare("title", input, (draft) => hooks.trigger("session", "title", draft)),
    })
  }),
)

export const node = makeLocationNode({
  service: Service,
  layer,
  deps: [PluginHooks.node, SessionModelTransport.node, App.node, MediaLimit.node, profileNode],
})
