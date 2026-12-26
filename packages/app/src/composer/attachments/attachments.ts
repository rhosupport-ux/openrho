import { fileTrouble } from "./trouble"
import { picturesOfWords } from "./clipboard"
import { onCleanup, onMount } from "solid-js"
import { makeEventListener } from "@solid-primitives/event-listener"
import { createBlobReference } from "@/runtime/persistence/drafts"
import { dragOutText, draggingOut } from "@/runtime/platform/drag-out"
import { uuid } from "@openrho/util/uuid"
import type { ComposerPrompt } from "../types"
import type { ImageAttachmentPart, PathAttachmentPart } from "../state"
import { insertAttachmentMention, isAttachment } from "../prompt-parts"
import type { AttachmentDestination } from "./destination"
import { isTextAttachment, rememberFile } from "@/secrets/private"
import { uploads } from "./uploads"

type PromptTarget = {
  /** The draft the prompt belongs to, which owns uploads started for it across composer remounts. */
  scope?: object
  current: () => ComposerPrompt
  cursor: () => number | undefined
  set: (prompt: ComposerPrompt, cursor?: number) => void
}

export type ComposerAttachmentConfig = {
  picker?: (
    options: { defaultPath?: string; multiple?: boolean; accept?: string[] },
    onFile: (file: File) => Promise<boolean>,
  ) => Promise<void>
  directory: () => string
  destination: () => AttachmentDestination
  isDialogActive: () => boolean
  duplicate: () => void
  /** The file goes along, but its reader will find nothing in it, or a password on it. */
  trouble?: (filename: string, trouble: "empty" | "locked") => void
  /** Very long text became a file; `undo` puts it into the message instead. Left out, such text stays text. */
  onLongPaste?: (undo: () => void) => void
  // oxlint-disable-next-line anti-slop/no-unknown-parameters -- a failed attachment is opaque; the host formats it
  onError: (error: unknown) => void
  // oxlint-disable-next-line anti-slop/no-unknown-parameters -- a failed upload is opaque; the host formats it
  onUploadError: (error: unknown) => void
  readClipboardImage?: () => Promise<File | null>
  getPathForFile?: (file: File) => string
  onDragCancel?: (callback: () => void) => () => void
  store?: (file: File) => Promise<{ id: string; url: string }>
}

export function createComposerAttachments(
  input: ComposerAttachmentConfig & {
    capture: () => PromptTarget
    editor: () => HTMLElement | undefined
    focusEditor: () => void
    addPart: (part: ComposerPrompt[number]) => boolean
    setDraggingType: (type: "image" | "@mention" | null) => void
    shouldMentionPaste?: () => boolean
  },
) {
  const clearDrag = () => {
    input.setDraggingType(null)
  }

  const capture = () => {
    const prompt = input.capture()
    const editor = input.editor()

    if (!editor) return

    return { prompt, cursor: prompt.cursor() ?? cursorPosition(editor) }
  }

  // A composer without a draft scope owns its uploads itself.
  const fallbackScope = {}
  const scopeOf = (prompt = input.capture()) => prompt.scope ?? fallbackScope

  type AddOptions = {
    clipboard?: boolean
    paste?: boolean
    snapshot?: { text: string; cursor: number }
  }

  const canMentionPaste = (target: NonNullable<ReturnType<typeof capture>>, mime: string, options?: AddOptions) => {
    if (!options?.paste || !mime.startsWith("image/")) return false

    if (input.shouldMentionPaste && !input.shouldMentionPaste()) return false

    if (!options.snapshot) return true
    const cursor = target.prompt.cursor() ?? target.cursor

    return inlineText(target.prompt.current()) === options.snapshot.text && cursor === options.snapshot.cursor
  }

  // Media the model reads natively travels inline with the prompt, so its bytes live in the draft
  // store. Everything else, including text, reaches the model as a path on the server that its
  // tools open; those bytes never enter the store, and never get base64-encoded into the request.
  const add = async (file: File, target = capture(), options?: AddOptions) => {
    if (!target) return false
    const mime = await attachmentMime(file)
    const destination = input.destination()
    void fileTrouble(file).then(
      (trouble) => trouble && input.trouble?.(file.name, trouble),
      () => undefined,
    )

    if (native(mime, destination.input) && file.size <= MAX_INLINE_BYTES) return addInline(file, mime, target, options)
    const sourcePath = input.getPathForFile?.(file) || undefined

    if (destination.local && sourcePath) {
      if (isTextAttachment(file.name, mime)) void rememberFile(sourcePath, file)

      return addPath(target, { filename: file.name, mime, path: sourcePath }, options)
    }

    const snapshot = options?.paste
      ? { text: inlineText(target.prompt.current()), cursor: target.prompt.cursor() ?? target.cursor }
      : undefined

    void stage(file, mime, target, destination, options ? { ...options, snapshot } : undefined)

    return true
  }

  const commitAttachment = (
    target: NonNullable<ReturnType<typeof capture>>,
    attachment: ImageAttachmentPart | PathAttachmentPart,
    options?: AddOptions,
  ) => {
    const next = [...target.prompt.current(), attachment]
    const cursor = target.prompt.cursor() ?? target.cursor

    if (canMentionPaste(target, attachment.mime, options)) {
      const inserted = insertAttachmentMention(next, cursor, attachment)
      target.prompt.set(inserted.prompt, inserted.cursor)

      return
    }

    target.prompt.set(next, cursor)
  }

  const addInline = async (
    file: File,
    mime: string,
    target: NonNullable<ReturnType<typeof capture>>,
    options?: AddOptions,
  ) => {
    const blob = input.store ? await input.store(file) : await createBlobReference(file)
    const sourcePath = input.getPathForFile?.(file) || undefined

    // Native clipboard images arrive with a fresh timestamped filename on every paste, so identical
    // clipboard content is matched on bytes alone.
    const existing = target.prompt
      .current()
      .find(
        (part): part is ImageAttachmentPart =>
          part.type === "image" &&
          part.blob.id === blob.id &&
          (sourcePath
            ? part.sourcePath === sourcePath
            : !part.sourcePath && (options?.clipboard || part.filename === file.name)),
      )

    if (existing) {
      if (canMentionPaste(target, existing.mime, options)) {
        const cursor = target.prompt.cursor() ?? target.cursor
        const inserted = insertAttachmentMention(target.prompt.current(), cursor, existing)
        target.prompt.set(inserted.prompt, inserted.cursor)

        return true
      }

      input.duplicate()

      return true
    }

    const attachment: ImageAttachmentPart = { type: "image", id: uuid(), filename: file.name, sourcePath, mime, blob }
    commitAttachment(target, attachment, options)

    return true
  }

  const addPath = (
    target: NonNullable<ReturnType<typeof capture>>,
    attachment: Pick<PathAttachmentPart, "filename" | "mime" | "path">,
    options?: AddOptions,
  ) => {
    const existing = target.prompt
      .current()
      .find((part): part is PathAttachmentPart => part.type === "path" && part.path === attachment.path)

    if (existing) {
      if (canMentionPaste(target, existing.mime, options)) {
        const cursor = target.prompt.cursor() ?? target.cursor
        const inserted = insertAttachmentMention(target.prompt.current(), cursor, existing)
        target.prompt.set(inserted.prompt, inserted.cursor)

        return true
      }

      input.duplicate()

      return true
    }

    commitAttachment(target, { type: "path", id: uuid(), ...attachment }, options)

    return true
  }

  const stage = async (
    file: File,
    mime: string,
    target: NonNullable<ReturnType<typeof capture>>,
    destination: AttachmentDestination,
    options?: AddOptions,
  ) => {
    const path = await uploads
      .track(
        { id: uuid(), scope: scopeOf(target.prompt), filename: file.name, mime, size: file.size },
        (report, signal) => destination.upload(file, report, signal),
      )
      .catch((error) => {
        input.onUploadError(error)

        return undefined
      })

    if (path) {
      // The composer keeps the first megabyte it already read, so the private check never reads the disk again.
      if (isTextAttachment(file.name, mime)) void rememberFile(path, file)
      addPath(target, { filename: file.name, mime, path }, options)
    }
  }

  // Callers start this without awaiting it, so a failure (for example a blob write on a full disk)
  // is reported through onError instead of escaping as an unhandled rejection.
  const addAttachments = (files: File[], target = capture(), options?: AddOptions) =>
    files
      .reduce(async (result, file) => {
        const previous = await result

        return (await add(file, target, options)) || previous
      }, Promise.resolve(false))
      .catch((error) => {
        input.onError(error)

        return false
      })

  const handlePaste = async (event: ClipboardEvent) => {
    const clipboardData = event.clipboardData

    if (!clipboardData) return
    const target = capture()

    if (!target) return
    event.preventDefault()
    event.stopPropagation()

    const files = Array.from(clipboardData.items).flatMap((item) => {
      if (item.kind !== "file") return []
      const file = item.getAsFile()

      return file ? [file] : []
    })

    const plainText = clipboardData.getData("text/plain") ?? ""

    if (files.length > 0 && !picturesOfWords(files, plainText)) {
      await addAttachments(files, target, { paste: true })

      return
    }

    if (input.readClipboardImage && !plainText) {
      const file = await input.readClipboardImage()

      if (file && (await addAttachments([file], target, { clipboard: true, paste: true }))) return
    }

    if (!plainText) return
    const text = plainText.includes("\r") ? plainText.replace(/\r\n?/g, "\n") : plainText

    const put = () => {
      if (input.addPart({ type: "text", content: text, start: 0, end: 0 })) return true
      input.focusEditor()

      return input.addPart({ type: "text", content: text, start: 0, end: 0 })
    }

    if (input.onLongPaste && largePaste(text)) {
      const filename = pastedName(target.prompt.current())
      const file = new File([text], filename, { type: "text/plain" })

      input.onLongPaste(() => {
        const parts = target.prompt.current()
        const next = parts.filter((part) => !(isAttachment(part) && part.filename === filename))

        if (next.length === parts.length) return
        // The press left the focus on the notice; the caret belongs behind the text that comes back.
        input.focusEditor()
        target.prompt.set(next, target.prompt.cursor())
        put()
      })
      void stage(file, "text/plain", target, input.destination())

      return
    }

    if (text.includes("\n") || largePaste(text)) {
      put()

      return
    }

    // oxlint-disable-next-line anti-slop/no-runtime-typeof -- probing for a deprecated browser API that some environments lack
    if (typeof document.execCommand === "function" && document.execCommand("insertText", false, text)) return
    put()
  }

  const handleDrop = async (event: DragEvent) => {
    if (input.isDialogActive()) return
    event.preventDefault()
    clearDrag()

    const plainText =
      event.dataTransfer?.getData("text/plain") ||
      dragOutText(Array.from(event.dataTransfer?.files ?? []).map((file) => input.getPathForFile?.(file) ?? ""))

    if (plainText?.startsWith("file:")) {
      const path = plainText.slice("file:".length)
      input.focusEditor()
      input.addPart({ type: "file", path, content: `@${path}`, start: 0, end: 0 })

      return
    }

    const files = Array.from(event.dataTransfer?.files ?? [])
    const target = capture()

    // Read before the first wait: afterwards the drop holds nothing any more.
    const folders = new Set(
      Array.from(event.dataTransfer?.items ?? [])
        .filter((item) => item.kind === "file")
        .flatMap((item, index) => (item.webkitGetAsEntry?.()?.isDirectory ? [files[index]] : [])),
    )

    for (const folder of folders) {
      const path = folder && input.getPathForFile?.(folder)

      if (target && folder && path && input.destination().local)
        addPath(target, { filename: folder.name, mime: "application/x-directory", path })
    }

    const rest = files.filter((file) => !folders.has(file) || !input.destination().local)

    if (rest.length) await addAttachments(rest, target)
  }

  onMount(() => {
    const cancel = input.onDragCancel?.(clearDrag)

    if (cancel) onCleanup(cancel)
    makeEventListener(document, "dragover", (event) => {
      if (input.isDialogActive()) return
      event.preventDefault()
      input.setDraggingType(dragType(event.dataTransfer))
    })
    makeEventListener(document, "dragleave", (event) => {
      if (!input.isDialogActive() && !event.relatedTarget) clearDrag()
    })
    makeEventListener(document, "keydown", (event) => {
      if (event.key === "Escape") clearDrag()
    })
    makeEventListener(document, "drop", handleDrop)
  })

  return {
    addAttachments,
    handlePaste,
    handleDrop,
    /** Uploads still in flight for this composer; sending waits for them. */
    pending: () => uploads.forScope(scopeOf()),
    cancel: (id: string) => uploads.cancel(id),
    pick(fallback: () => void, done: () => void) {
      if (!input.picker) {
        fallback()

        return
      }

      void input
        .picker({ defaultPath: input.directory(), multiple: true }, (file) => add(file))
        .then(done)
        .catch(input.onError)
    },
  }
}

// Files from the system and file rows from the workspace tree (which also carry a file URL) drop as attachments.
// A text selection carries neither, so dragging it shows no dropzone.
function dragType(data: DataTransfer | null) {
  if (draggingOut()) return "@mention"

  if (data?.types.includes("Files")) return "image"

  if (data?.types.includes("text/uri-list")) return "@mention"

  return null
}

const imageMimes = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"])

// The server rejects inline attachments above this size, so larger media takes the path route.
export const MAX_INLINE_BYTES = 20 * 1024 * 1024

// Mirrors the media the server forwards to the model as message content.
function native(mime: string, input: AttachmentDestination["input"]) {
  if (imageMimes.has(mime)) return input.image

  if (mime === "application/pdf") return input.pdf

  return false
}

const imageExtensions = new Map([
  ["gif", "image/gif"],
  ["jpeg", "image/jpeg"],
  ["jpg", "image/jpeg"],
  ["png", "image/png"],
  ["webp", "image/webp"],
])

const textMimes = new Set([
  "application/json",
  "application/ld+json",
  "application/toml",
  "application/x-toml",
  "application/x-yaml",
  "application/xml",
  "application/yaml",
])

// Text-like files normalize to text/plain so the chip labels them as text; every other file keeps
// a binary type. Delivery is decided separately: native media inline, everything else by path.
async function attachmentMime(file: File) {
  const type = file.type.split(";", 1)[0]?.trim().toLowerCase() ?? ""

  if (imageMimes.has(type) || type === "application/pdf") return type
  const index = file.name.lastIndexOf(".")
  const suffix = index === -1 ? "" : file.name.slice(index + 1).toLowerCase()
  const fallback = imageExtensions.get(suffix) ?? (suffix === "pdf" ? "application/pdf" : undefined)

  if ((!type || type === "application/octet-stream") && fallback) return fallback

  if (type.startsWith("text/") || textMimes.has(type) || type.endsWith("+json") || type.endsWith("+xml")) {
    return "text/plain"
  }

  const binary = type || "application/octet-stream"
  const bytes = new Uint8Array(await file.slice(0, 4096).arrayBuffer())

  if (bytes.some((byte) => byte === 0)) return binary
  const control = bytes.filter((byte) => byte < 9 || (byte > 13 && byte < 32)).length

  if (bytes.length > 0 && control / bytes.length > 0.3) return binary

  return "text/plain"
}

/** The type of a picture the composer sends inline, or undefined when the file is not one of its four kinds. */
export async function pictureMime(file: File) {
  const mime = await attachmentMime(file)

  return imageMimes.has(mime) ? mime : undefined
}

function cursorPosition(editor: HTMLElement) {
  const selection = window.getSelection()

  if (!selection || selection.rangeCount === 0) return 0
  const range = selection.getRangeAt(0)

  if (!editor.contains(range.startContainer)) return 0
  const before = range.cloneRange()
  before.selectNodeContents(editor)
  before.setEnd(range.startContainer, range.startOffset)

  return before.toString().replace(/\u200B/g, "").length
}

function inlineText(prompt: ComposerPrompt) {
  return prompt.map((part) => (isAttachment(part) ? "" : part.content)).join("")
}

function pastedName(prompt: ComposerPrompt) {
  const taken = new Set(prompt.flatMap((part) => (isAttachment(part) ? [part.filename] : [])))

  const free = (count: number): string => {
    const name = count === 1 ? "Pasted text.txt" : `Pasted text ${count}.txt`

    return taken.has(name) ? free(count + 1) : name
  }

  return free(1)
}

export function largePaste(text: string) {
  if (text.length >= 8000) return true

  return text.split("\n").length - 1 >= 120
}
