import { describe, expect, test } from "bun:test"
import en from "@/runtime/i18n/en"
import { noticeText, noticeWords, readNoticeSay, type Notice, type NoticeKind } from "./words"

const kinds: NoticeKind[] = ["agent", "permissions", "questions", "errors"]

// What each kind shows today: the title from the notification words, the chat's name, and a request's detail.
const today: Record<NoticeKind, { title: string; body: string; detail?: string }> = {
  agent: { title: en["notification.session.responseReady.title"], body: "Fix the billing bug" },
  permissions: {
    title: en["notification.permission.title"],
    body: "Fix the billing bug",
    detail: "shell: rm -rf /home/ada/project/build",
  },
  questions: { title: en["notification.question.title"], body: "Fix the billing bug", detail: "Continue?" },
  errors: { title: en["notification.session.error.title"], body: "Fix the billing bug" },
}

const waits: Record<NoticeKind, string> = {
  agent: "A chat is ready",
  permissions: "Something needs your OK",
  questions: "A question waits for you",
  errors: "A chat stopped with an error",
}

const resolve = (notice: Notice) => noticeText(notice, (key) => en[key])

describe("notice words", () => {
  test.each(kinds)("with the words, %s is exactly what is shown today", (kind) => {
    const notice = noticeWords(
      { kind, title: today[kind].title, chat: today[kind].body, detail: today[kind].detail },
      "words",
    )

    expect(notice).toEqual({
      say: "words",
      title: today[kind].title,
      body: today[kind].body,
      detail: today[kind].detail,
    })
    expect(resolve(notice)).toEqual({
      title: today[kind].title,
      body: today[kind].body,
      detail: today[kind].detail,
    })
  })

  test.each(kinds)("only that something waits, %s names nothing", (kind) => {
    const notice = noticeWords(
      { kind, title: today[kind].title, chat: today[kind].body, detail: today[kind].detail },
      "waits",
    )

    expect(notice).toEqual({ say: "waits", title: "openrho.name", body: `openrho.notification.waits.${kind}` })
    expect(resolve(notice)).toEqual({ title: "OpenRho", body: waits[kind] })
  })

  test("waits hands platform.notify no chat name, command or project", () => {
    const chat = "Fix the billing bug in /home/ada/project"
    const detail = "shell: rm -rf /home/ada/project/build"

    kinds.forEach((kind) => {
      const notice = resolve(noticeWords({ kind, title: today[kind].title, chat, detail }, "waits"))
      const handed = JSON.stringify(notice)

      expect(handed).not.toContain(chat)
      expect(handed).not.toContain("billing")
      expect(handed).not.toContain("rm -rf")
      expect(handed).not.toContain("/home/ada")
      expect(handed).not.toContain(today[kind].title)
      expect(notice).not.toHaveProperty("detail")
    })
  })

  test("with the words hands platform.notify the chat name and the detail", () => {
    const chat = "Fix the billing bug in /home/ada/project"
    const detail = "shell: rm -rf /home/ada/project/build"
    const notice = resolve(noticeWords({ kind: "permissions", title: today.permissions.title, chat, detail }, "words"))

    expect(notice).toEqual({ title: today.permissions.title, body: chat, detail })
  })
})

describe("stored notice say", () => {
  test("missing means with the words", () => {
    expect(readNoticeSay(undefined, "agent")).toBe("words")
    expect(readNoticeSay({}, "permissions")).toBe("words")
  })

  test("one kind changed leaves the others", () => {
    const stored = { agent: "waits" } as const

    expect(kinds.map((kind) => readNoticeSay(stored, kind))).toEqual(["waits", "words", "words", "words"])
  })
})
