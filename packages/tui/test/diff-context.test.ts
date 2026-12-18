import { expect, test } from "bun:test"
import { trimDiffContext } from "../src/routes/session/diff-context"

const patch = [
  "--- a/src/net/retry.ts",
  "+++ b/src/net/retry.ts",
  "@@ -10,5 +10,5 @@",
  " //",
  " // Keep these in milliseconds.",
  " export const retryLimit = 5;",
  "-export const retryDelayMs = 250;",
  "+export const retryDelayMs = 2000;",
  " export const backoff = 2;",
].join("\n")

test("keeps one line of context around each change, as the app's diff does", () => {
  expect(trimDiffContext(patch, 1)).toBe(
    [
      "--- a/src/net/retry.ts",
      "+++ b/src/net/retry.ts",
      "@@ -12,3 +12,3 @@",
      " export const retryLimit = 5;",
      "-export const retryDelayMs = 250;",
      "+export const retryDelayMs = 2000;",
      " export const backoff = 2;",
    ].join("\n"),
  )
})

test("splits a hunk whose changes are far apart", () => {
  const far = ["@@ -1,7 +1,7 @@", "-a", "+A", " b", " c", " d", " e", "-f", "+F"].join("\n")
  expect(trimDiffContext(far, 1)).toBe(
    ["@@ -1,2 +1,2 @@", "-a", "+A", " b", "@@ -5,2 +5,2 @@", " e", "-f", "+F"].join("\n"),
  )
})

test("leaves a patch it cannot read as it is", () => {
  expect(trimDiffContext("not a diff", 1)).toBe("not a diff")
})
