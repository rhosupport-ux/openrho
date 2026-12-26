// What a system notification says: the words of the chat, or only that something waits. Pure, so the settings
// screen and the notification agree on one answer.

export const NOTICE_SAYS = ["words", "waits"] as const

export type NoticeSay = (typeof NOTICE_SAYS)[number]

export type NoticeKind = "agent" | "permissions" | "questions" | "errors"

type WaitsBodyKey = `openrho.notification.waits.${NoticeKind}`

export type NoticeKey = "openrho.name" | WaitsBodyKey

export type Notice =
  | { say: "words"; title: string; body: string; detail?: string }
  | { say: "waits"; title: "openrho.name"; body: WaitsBodyKey }

export type NoticeText = { title: string; body: string; detail?: string }

/** A notice in the words it shows today, or one that only says something waits and names nothing. */
export function noticeWords(
  input: { kind: NoticeKind; title: string; chat: string; detail?: string },
  say: NoticeSay,
): Notice {
  if (say === "words") return { say, title: input.title, body: input.chat, detail: input.detail }

  return { say, title: "openrho.name", body: `openrho.notification.waits.${input.kind}` }
}

/** Resolves a notice to the title, body and detail handed to `platform.notify`. */
export function noticeText(notice: Notice, translate: (key: NoticeKey) => string): NoticeText {
  if (notice.say === "words") return { title: notice.title, body: notice.body, detail: notice.detail }

  return { title: translate(notice.title), body: translate(notice.body) }
}

/** What a kind says when the stored settings have no choice yet: with the words, as before. */
export function readNoticeSay(
  stored: { readonly [Kind in NoticeKind]?: NoticeSay } | undefined,
  kind: NoticeKind,
): NoticeSay {
  return stored?.[kind] ?? "words"
}
