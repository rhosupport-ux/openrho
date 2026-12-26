import { expect, test } from "bun:test"
import { PullRequestNotes } from "@openrho/core/plugin/pull-request-notes"

const url = "https://github.com/sam/shop/pull/31"
const opened = (command: string, output: string) =>
  PullRequestNotes.opened({ command }, { output: { output }, content: [{ type: "text", text: output }] })

test("reads the address that gh prints when a chat opens a pull request", () => {
  expect(
    opened(
      'git push && gh pr create --title "Shop" --body "after https://github.com/sam/shop/pull/7"',
      `Creating\n${url}\n`,
    ),
  ).toBe(url)
  expect(opened("gh.exe  pr create --fill", `Warning: see https://github.com/sam/shop/pull/2\n${url}\n`)).toBe(url)
})

test("takes nothing from a command that only reads, and nothing where none was opened", () => {
  expect(opened("gh pr view 31", url)).toBeUndefined()
  expect(opened("gh pr create --fill", "a pull request already exists")).toBeUndefined()
  expect(PullRequestNotes.opened(undefined, {})).toBeUndefined()
})
