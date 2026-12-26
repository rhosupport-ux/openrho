import { expect, test } from "bun:test"
import { shareProblemKey, type ShareProblem } from "./share-words"

const reasons: ShareProblem[] = [
  "413",
  "409",
  "422",
  "pictures",
  "takenDown",
  "blocked",
  "room",
  "slow",
  "503",
  "offline",
  "failed",
  "unread",
  "notHtml",
  "imports",
  "takeBackFailed",
]

test("each answer has its own sentence key", () => {
  const keys = reasons.map(shareProblemKey)
  expect(new Set(keys).size).toBe(reasons.length)
  expect(keys.every((key) => key.startsWith("openrho.made.share."))).toBe(true)
  expect(shareProblemKey("413")).toBe("openrho.made.share.tooBig")
  expect(shareProblemKey("409")).toBe("openrho.made.share.full")
  expect(shareProblemKey("422")).toBe("openrho.made.share.refused")
  expect(shareProblemKey("503")).toBe("openrho.made.share.off")
  expect(shareProblemKey("offline")).toBe("openrho.made.share.offline")
  expect(shareProblemKey("unread")).toBe("openrho.made.share.unread")
  expect(shareProblemKey("notHtml")).toBe("openrho.made.share.notHtml")
  expect(shareProblemKey("imports")).toBe("openrho.made.share.imports")
  expect(shareProblemKey("takeBackFailed")).toBe("openrho.made.share.notTaken")
  expect(shareProblemKey("failed")).toBe("openrho.made.share.failed")
})

test("the words are in English, plain, and never the words the brief rules out", async () => {
  const english = await Bun.file(new URL("../runtime/i18n/en.ts", import.meta.url)).text()
  const keys = new Set(reasons.map(shareProblemKey))
  for (const key of ["openrho.made.share", "openrho.made.share.shared", "openrho.made.share.title", ...keys])
    expect(english).toContain(`"${key}":`)

  for (const sentence of [
    "Anybody with the link can open this page. You can take it back any time.",
    "Make the link",
    "Sign in with RHOBEAR to share a page",
    "Share the new version",
    "Taken back. The link opens nothing now.",
    "Could not take it back. The link may still work. Try again.",
  ])
    expect(english).toContain(sentence)

  const block = english
    .split("\n")
    .filter((line) => line.includes('"openrho.made.share'))
    .join("\n")
    .toLowerCase()
  for (const word of ["artifact", "publish", "deploy", "visibility"]) expect(block).not.toContain(word)
})
