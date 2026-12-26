/** One press of Write It Down sends once, whatever comes after it. */
export type NotesSend = { readonly type: "ready" } | { readonly type: "sending" } | { readonly type: "sent" }

export function pressSend(send: NotesSend) {
  if (send.type !== "ready") return { send, go: false }

  return { send: { type: "sending" } satisfies NotesSend, go: true }
}
