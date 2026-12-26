import { expect, test } from "bun:test"
import { resolveTemplate } from "@openrho/ui/context/i18n"
import dict from "@/runtime/i18n/en"
import type { T } from "../use-t"
import { aheadLines, checkTone, checkWords, fillFix, fixWords, inOrder, notPushed } from "./model"

const english: Record<string, string> = Object.fromEntries(Object.entries(dict))

// The English the app shows, with the same one/other choice useT().count makes.
const t: T = Object.assign(
  (key: string, params?: Record<string, string | number>) => resolveTemplate(english[key] ?? key, params),
  {
    count: (key: string, value: number, params?: Record<string, string | number>) =>
      resolveTemplate(english[`${key}.${value === 1 ? "one" : "other"}`] ?? key, {
        ...params,
        count: value,
      }),
  },
)

test("a check is red, amber or green, and says which in words", () => {
  expect(checkTone("failed")).toBe("red")
  expect(checkTone("running")).toBe("amber")
  expect(checkTone("passed")).toBe("green")
  expect(checkTone("skipped")).toBeUndefined()
  expect(checkWords(t, "failed")).toBe("Failed")
  expect(checkWords(t, "running")).toBe("Running")
  expect(checkWords(t, "passed")).toBe("Passed")
  expect(checkWords(t, "skipped")).toBe("Skipped")
})

test("Fix It puts the check's name and link in the message box, and sends nothing", () => {
  const check = { name: "build", link: "https://github.com/acme/shop/actions/runs/123/job/456" }
  const words = fixWords(t, check)

  expect(words).toBe(
    "The check build failed. Look at why and fix it.\nhttps://github.com/acme/shop/actions/runs/123/job/456",
  )

  const inserted: string[] = []
  let sent = 0

  const composer = {
    insert(text: string) {
      inserted.push(text)
    },
    send() {
      sent += 1
    },
  }

  fillFix(composer, words)

  expect(inserted).toEqual([words])
  expect(sent).toBe(0)
})

test("a check with no link puts its words alone in the box", () => {
  expect(fixWords(t, { name: "lint" })).toBe("The check lint failed. Look at why and fix it.\n")
})

test("ahead and behind are counted from the base, in the person's words", () => {
  expect(aheadLines(t, { ahead: 0, behind: 0 }, "main")).toEqual(["Up to date with main"])
  expect(aheadLines(t, { ahead: 1, behind: 0 }, "main")).toEqual(["1 commit ahead of main"])
  expect(aheadLines(t, { ahead: 3, behind: 0 }, "main")).toEqual(["3 commits ahead of main"])
  expect(aheadLines(t, { ahead: 0, behind: 2 }, "main")).toEqual(["2 commits behind main"])
  expect(aheadLines(t, { ahead: 2, behind: 1 }, "main")).toEqual(["2 commits ahead of main", "1 commit behind main"])
  expect(aheadLines(t, { ahead: 2, behind: 0 }, undefined)).toEqual([])
  expect(aheadLines(t, undefined, "main")).toEqual([])
})

test("one line says when something is not pushed yet", () => {
  const at = { ahead: 0, behind: 0 }
  expect(notPushed(t, { ...at, unpushed: 2, upstream: "origin/fix" })).toBe("2 commits are not pushed yet")
  expect(notPushed(t, { ...at, unpushed: 1, upstream: "origin/fix" })).toBe("1 commit is not pushed yet")
  expect(notPushed(t, { ...at, unpushed: 0, upstream: "origin/fix" })).toBeUndefined()
  expect(notPushed(t, at)).toBe("This branch is not pushed yet")
  // Mercurial counts nothing: no line, rather than a wrong one.
  expect(notPushed(t, { current: "default" })).toBeUndefined()
  expect(notPushed(t, undefined)).toBeUndefined()
})

test("a failed check stands first and a skipped one last, each group as GitHub gave it", () => {
  const checks = (["skipped", "passed", "failed", "running", "passed"] as const).map((state, at) => ({ state, at }))

  expect(inOrder(checks).map((check) => check.at)).toEqual([2, 3, 1, 4, 0])
})
