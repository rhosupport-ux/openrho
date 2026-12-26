import { expect, test } from "@playwright/test"
import {
  assistantMessage,
  partUpdated,
  reasoningPart,
  setupTimeline,
  shell,
  status,
  stepStarted,
  textPart,
  toolPart,
  userMessage,
} from "../utils/timeline"
import { openRunningStep } from "../utils/openrho-frame"

// OpenRho's frame draws a step as one line, folded to "2 steps" once the turn is over. The line is only the summary:
// whatever OpenRho's renderer shows for the step (the whole output, the error, a script's calls, output and changes)
// must stay reachable under it.

const viewport = { width: 1440, height: 900 }

// Longer than any summary would keep; the part that matters is at the end.
const long = Array.from({ length: 40 }, (_, index) => `line ${index} of the build log`).join("\n")

test("a step opens on the step's whole output and its whole error", async ({ page }) => {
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

  await page.getByRole("button", { name: /^2 steps/ }).click()
  const steps = page.locator('[data-component="openrho-tool"]')
  await expect(steps).toHaveCount(2)
  await expect(steps.first().locator("summary")).toContainText("Ran build: bun run build")
  await steps.first().locator("summary").click()
  await expect(steps.first().getByText("the end of the output")).toBeVisible()

  await expect(steps.last().locator("summary")).toContainText("Did not work")
  await steps.last().locator("summary").click()
  await expect(steps.last().getByText("Permission denied at the very end")).toBeVisible()
})

test("a stopped command is calm and says who stopped it, while a real failure stays red", async ({ page }) => {
  await setupTimeline(page, {
    viewport,
    messages: [
      userMessage(),
      assistantMessage(
        [
          textPart("prt_before_stop", "Working on it"),
          shell("call_stopped", "error", "Command cancelled", "sleep 30"),
          shell("call_failed", "error", "Permission denied", "bun run deploy"),
        ],
        { error: { type: "Interrupted", message: "stopped" } },
      ),
    ],
  })

  await page.getByRole("button", { name: /^2 steps/ }).click()
  const stopped = page.locator('[data-component="openrho-tool"][data-timeline-part-id="call_stopped"]')
  const failed = page.locator('[data-component="openrho-tool"][data-timeline-part-id="call_failed"]')
  await expect(stopped).toHaveAttribute("data-outcome", "stopped")
  await expect(failed).toHaveAttribute("data-outcome", "failed")
  await page.setViewportSize({ width: 900, height: 900 })
  await expect(stopped.locator("summary")).toContainText("Stopped")
  await expect(failed.locator("summary")).toContainText("Did not work")
  await expect(page.getByText("Interrupted", { exact: true })).toHaveCount(0)
  await expect(page.locator('[data-slot="session-timeline-notice-label"]')).toHaveText("You stopped it")

  const colors = await page.evaluate(() => {
    const probe = document.createElement("span")
    probe.style.color = "var(--rb-red)"
    document.body.append(probe)
    const red = getComputedStyle(probe).color
    probe.remove()

    // The broken pencil stands beside a real failure's reason, and nowhere else.
    const color = (id: string) => {
      const icon = document.querySelector(`[data-timeline-part-id="${id}"] > summary [data-state="broke-off"]`)

      return icon ? getComputedStyle(icon).color : undefined
    }

    return { red, stopped: color("call_stopped"), failed: color("call_failed") }
  })

  expect(colors.stopped).toBeUndefined()
  expect(colors.failed).toBe(colors.red)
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

  // Each call has its line, the failure after them its own; under a call is the script that made it.
  await page.getByRole("button", { name: /^3 steps/ }).click()
  const steps = page.locator('[data-component="openrho-tool"]')
  await expect(steps.locator("summary")).toContainText(["Read missing.ts", "Wrote before-throw.ts", "Ran a script"])
  await steps.first().locator("summary").click()
  const script = page.locator('[data-component="execute-tool-calls"]')
  await expect(script.locator('[data-slot="execute-tool-call"]')).toHaveCount(2)
  await script.getByRole("button", { name: /read \[path=src\/missing\.ts\]/ }).click()
  await expect(script.getByText("boom after changes")).toBeVisible()
})

test("a shell notice opens the step it reveals", async ({ page }) => {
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

  const card = page.locator('[data-component="openrho-tool"][data-timeline-part-id="prt_served"]')
  await expect(card).not.toHaveAttribute("open")
  await page.getByRole("button", { name: /^Shell finished/ }).click()
  await expect(card).toHaveAttribute("open")
  await expect(card.getByText("listening on 3000")).toBeVisible()
})

test("a step stays open when its row scrolls away and back", async ({ page }) => {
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
  const part = page.locator('[data-component="openrho-tool"][data-timeline-part-id="call_kept"]')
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
  await part.locator("> summary").click()
  await expect(part.getByText("the build passed")).toBeVisible()

  await scrollTo("bottom", 0)
  await scrollTo("top", 1)
  await expect(part).toHaveAttribute("open")
  await expect(part.getByText("the build passed")).toBeVisible()
})

test("the step in progress opens above the message box, in full", async ({ page }) => {
  await setupTimeline(page, {
    viewport,
    sessionMessages: [
      { id: "msg_user", type: "user", text: "Build it.", time: { created: 1 } },
      {
        id: "msg_running",
        type: "assistant",
        agent: "build",
        model: { id: "model", providerID: "provider" },
        content: [
          { type: "text", text: "I build it now.\n\n".repeat(30) },
          {
            type: "tool",
            id: "call_running",
            name: "shell",
            state: { status: "running", input: { command: "bun run build" }, metadata: { shellID: "sh_build" } },
            time: { created: 2 },
          },
        ],
        time: { created: 2 },
      },
    ],
    shellOutput: ({ id }) => (id === "sh_build" ? `${long}\nstill building` : undefined),
  })

  const line = await openRunningStep(page)
  await expect(line.locator('[data-slot="bash-result"]')).toContainText("still building")
  const composer = page.locator('[data-component="composer"]')

  await expect
    .poll(async () => {
      const [work, box] = await Promise.all([line.boundingBox(), composer.boundingBox()])

      return work && box ? box.y - (work.y + work.height) : undefined
    })
    .toBeGreaterThanOrEqual(0)
})

for (const width of [1440, 390])
  test(`the working line stays in view through a thought, a step and a wait, and goes when the work ends, at ${width}px`, async ({
    page,
  }) => {
    const assistant = assistantMessage([], { completed: false })
    const timeline = await setupTimeline(page, { viewport: { width, height: 900 }, messages: [userMessage(), assistant] })
    const line = page.locator('[data-component="openrho-working"]')
    const says = line.getByRole("status")
    await expect(says).toBeInViewport()
    await expect(page.locator('[data-component="session-working"]')).toHaveCount(0)

    await timeline.send(partUpdated(reasoningPart("prt_line_thought", "First I look at the build.")))
    await expect(says).toBeInViewport()
    await timeline.send(partUpdated(toolPart("prt_line_read", "read", "running", { filePath: "README.md" })))
    await expect(says).toContainText("README.md")
    await expect(says).toBeInViewport()

    await timeline.send(status("retry"))
    await expect(page.locator('[data-timeline-row="Retry"]')).toContainText("too many requests")
    await timeline.send(stepStarted(assistant))
    await expect(page.locator('[data-timeline-row="Retry"]')).toHaveCount(0)
    await expect(says).toBeInViewport()

    await timeline.send(status("idle"))
    await expect(line).toHaveCount(0)
  })
