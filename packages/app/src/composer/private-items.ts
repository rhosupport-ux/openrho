import type { PrivateHoldInput } from "@/secrets/private-hold"
import type { ComposerStateValue } from "./state"

/** What the quotes, notes and files beside the box send with the message, for the private card to read and take out. */
export function privateItems(
  context: ComposerStateValue["context"],
  /** A file's comment editor reads the comment store, not the box's copy. */
  store?: {
    update(path: string, commentID: string, comment: string): void
    remove(path: string, commentID: string): void
  },
) {
  const find = (id: string) => context.items().find((item) => item.commentID === id || item.key === id)

  // A comment restored from a sent message has no id of its own; its item's key names it.
  return {
    comments: () =>
      context
        .items()
        .flatMap((item) => (item.comment?.trim() ? [{ id: item.commentID ?? item.key, text: item.comment }] : [])),
    updateComment(id, text) {
      const item = find(id)

      if (!item) return

      if (item.commentID) {
        context.updateComment(item.commentID, { comment: text })

        if (item.type === "file") store?.update(item.path, item.commentID, text)

        return
      }

      context.replace(context.items().map((entry) => (entry.key === item.key ? { ...entry, comment: text } : entry)))
    },
    quotes: () =>
      context.items().flatMap((item) => (item.type === "quote" ? [{ id: item.commentID, text: item.text }] : [])),
    updateQuote: (id, text) => context.updateQuote(id, text),
    files: () =>
      context
        .items()
        .flatMap((item) => (item.type === "file" ? [{ id: item.commentID ?? item.key, path: item.path }] : [])),
    removeFile(id) {
      const item = find(id)

      if (item?.type !== "file") return
      context.remove(item.key)

      if (item.commentID) store?.remove(item.path, item.commentID)
    },
  } satisfies Partial<PrivateHoldInput>
}
