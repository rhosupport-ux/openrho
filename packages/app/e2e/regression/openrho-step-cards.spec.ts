import { expect, test } from "@playwright/test"
import { assistantMessage, setupTimeline, shell, textPart, toolPart, userMessage } from "../utils/timeline"

// OpenRho's frame draws a step as a card. The card is only the summary: whatever OpenCode's renderer shows for the
// step (the whole output, the error, a script's calls, output and changes) must stay reachable under it.

const viewport = { width: 1440, height: 900 }

// Longer than any summary would keep; the part that matters is at the end.
const long = Array.from({ length: 40 }, (_, index) => `line ${index} of the build log`).join("\n")

test("a step card opens on the step's whole output and its whole error", async ({ page }) => {
  await setupTimeline(page, {
    viewport,
    messages: [
      userMessage(),
      assistantMessage([
        shell("call_long", "completed", `${long}\nthe end of the output`, "bun run build"),
        shell("call_failed", "error", `${long}\nPermission denied at the very end`, "bun run deploy"),
      ]),
    ],
  })

  const done = page.locator('[data-component="openrho-tool"]')
  await expect(done).toHaveCount(1)
  await done.locator("summary").click()
  await expect(done.getByText("the end of the output")).toBeVisible()

  // A failed step is OpenCode's error card, which opens on the whole error.
  const failed = page.getByRole("button").filter({ hasText: "bun run deploy" })
  await failed.click()
  await expect(page.getByText("Permission denied at the very end")).toBeVisible()
})

test("a script shows its calls, its runtime failure and the files it changed", async ({ page }) => {
  const patch = (file: string, line: string) =>
    `Index: ${file}\n===================================================================\n--- ${file}\n+++ ${file}\n@@ -0,0 +1,1 @@\n+${line}\n`

  await setupTimeline(page, {
    viewport,
    // The server reports a script's changes only with full Code Mode on.
    flags: { full_codemode: true },
    messages: [
      userMessage(),
      assistantMessage([
        toolPart(
          "call_script",
          "execute",
          "completed",
          { code: 'await tools.read({ path: "src/missing.ts" })\nthrow new Error("boom after changes")' },
          {
            output: "Error: boom after changes",
            metadata: {
              toolCalls: [
                { tool: "read", status: "error", input: { path: "src/missing.ts" } },
                { tool: "write", status: "completed", input: { path: "src/before-throw.ts" } },
              ],
              error: true,
              files: [
                {
                  file: "src/before-throw.ts",
                  status: "added",
                  additions: 1,
                  deletions: 0,
                  patch: patch("src/before-throw.ts", "export const x = 1"),
                },
              ],
            },
          },
        ),
      ]),
    ],
  })

  // OpenCode's script row: every call, and the runtime failure on the call that raised it.
  const script = page.locator('[data-component="execute-tool-calls"]')
  await expect(script.locator('[data-slot="execute-tool-call"]')).toHaveCount(2)
  await script.getByRole("button", { name: /read \[path=src\/missing\.ts\]/ }).click()
  await expect(script.getByText("boom after changes")).toBeVisible()
  await expect(page.locator("[data-script-changes]").getByText("before-throw.ts")).toBeVisible()
})

test("a shell notice opens the step card it reveals", async ({ page }) => {
  await setupTimeline(page, {
    viewport,
    sessionMessages: [
      userMessage(),
      assistantMessage([
        toolPart(
          "prt_served",
          "shell",
          "completed",
          { command: "bun serve.ts" },
          { output: "listening on 3000", metadata: { shellID: "shell_served", status: "running" } },
        ),
      ]),
      {
        id: "msg_1002_shell_finished",
        type: "synthetic",
        text: '<shell id="shell_served" state="completed" command="bun serve.ts">\nlistening on 3000\n</shell>',
        description: "bun serve.ts",
        metadata: { source: "shell", shellID: "shell_served", state: "completed" },
        time: { created: 1700000003000 },
      },
    ],
  })

  const card = page.locator('[data-timeline-part-id="prt_served"] [data-component="openrho-tool"]')
  await expect(card).not.toHaveAttribute("open")
  await page.getByRole("button", { name: /^Shell finished/ }).click()
  await expect(card).toHaveAttribute("open")
  await expect(card.getByText("listening on 3000")).toBeVisible()
})

test("a step card stays open when its row scrolls away and back", async ({ page }) => {
  // Later turns, long enough that the virtual timeline lets the step's row go once they are in view.
  const later = Array.from({ length: 6 }, (_, turn) =>
    assistantMessage(
      [
        textPart(
          `prt_later_${turn}`,
          Array.from({ length: 30 }, (_, index) => `Turn ${turn + 1}, note ${index + 1}.`).join("\n\n"),
        ),
      ],
      { id: `msg_${2000 + turn}_later`, created: 1700000002000 + turn * 1000 },
    ),
  )

  await setupTimeline(page, {
    viewport,
    messages: [
      userMessage(),
      assistantMessage([shell("call_kept", "completed", "the build passed", "bun run build")]),
      ...later,
    ],
  })

  const scroller = page.locator('[data-slot="session-timeline-scroll"] .scroll-view__viewport')
  const part = page.locator('[data-timeline-part-id="call_kept"]')
  // Scrolled as a reader does, a wheel at a time, until the step's row has mounted or let go.

  const scrollTo = async (end: "top" | "bottom", rows: number) => {
    await scroller.hover()
    await expect
      .poll(async () => {
        await page.mouse.wheel(0, end === "top" ? -3000 : 3000)

        return part.count()
      })
      .toBe(rows)
  }

  await scrollTo("top", 1)
  await part.locator('[data-component="openrho-tool"] > summary').click()
  await expect(part.getByText("the build passed")).toBeVisible()

  await scrollTo("bottom", 0)
  await scrollTo("top", 1)
  await expect(part.locator('[data-component="openrho-tool"]')).toHaveAttribute("open")
  await expect(part.getByText("the build passed")).toBeVisible()
})
