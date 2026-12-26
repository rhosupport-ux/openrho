import { expect, test } from "bun:test"
import { actionWords } from "../src/routes/session/action-words"
import { stepMark } from "../src/routes/session/step-mark"

const shell = (command: string) => stepMark("shell", { command })

test("every kind of step has its own one-column character, and a command is told by what it is for", () => {
  const marks = [
    stepMark("read", {}),
    stepMark("write", {}),
    stepMark("edit", {}),
    stepMark("glob", {}),
    stepMark("grep", {}),
    stepMark("websearch", {}),
    stepMark("openrho.session.start", {}),
    shell("ls -la"),
    shell("ssh web uptime"),
    shell("bun test"),
    shell("git push"),
    shell("npm i zod"),
    shell("bun run build"),
    stepMark("subagent", {}),
    stepMark("vault_search", {}),
    stepMark("generate_image", {}),
    stepMark("rhobear.shaperho_make", {}),
    stepMark("generate_video", {}),
    stepMark("rhobear.voices_sample", {}),
    stepMark("notion.create_page", {}),
    stepMark("skill", {}),
    stepMark("todowrite", {}),
    stepMark("question", {}),
    stepMark("request_secret", {}),
    stepMark("for_you", {}),
  ]

  expect(new Set(marks).size).toBe(marks.length)
  expect(marks.filter((mark) => [...mark].length !== 1 || Bun.stringWidth(mark) !== 1)).toEqual([])
  expect(stepMark("apply_patch", {})).toBe(stepMark("edit", {}))
  expect(stepMark("webfetch", {})).toBe(stepMark("read", {}))
  expect(stepMark("rhobear-search.web_search", {})).toBe(stepMark("websearch", {}))
})

test("a command on another computer says which, and one of our tools says whose it is", () => {
  const words = (name: string, input: Record<string, unknown>) =>
    actionWords({ name, input, metadata: {}, state: "done" })

  expect(words("shell", { command: "ssh rhobear-vps systemctl status web" }).title).toBe(
    "On rhobear-vps: systemctl status web",
  )
  expect(words("shell", { command: "ssh web 'cd /srv && ./go.sh'", description: "Restart the site" }).title).toBe(
    "On web: Restart the site",
  )
  expect(words("rhobear.sight_describe", { focus: "the door" })).toEqual({
    title: "Used Vision",
    summary: "sight describe the door",
  })
  expect(words("rhobear.web_search", { query: "blue jays" })).toEqual({
    title: "Used Search",
    summary: "web search blue jays",
  })
  expect(words("notion.create_page", { title: "Shop" }).title).toBe("Called notion.create_page")
})
