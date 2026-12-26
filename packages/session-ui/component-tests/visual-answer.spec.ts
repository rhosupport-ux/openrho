import { expect, sourceURL, test } from "../../lab/playwright/test"

const fixture = sourceURL(new URL("./visual-answer.fixture.tsx", import.meta.url))

const before = "It fits on the disk.\n\n"

const panel = '```widget\n{"type":"card","title":"Storage","body":"Keep the index there."}\n```'

test("while an answer comes, its panel and the words after it are there, and the panel is not drawn anew", async ({
  mount,
  page,
}) => {
  await mount("ui-text-shimmer--inactive")

  const answer = await page.evaluateHandle(
    async ([fixture, start]) => (await import(fixture)).mountVisualAnswer(start),
    [fixture, before + panel.slice(0, 30)] as const,
  )

  const root = page.getByTestId("visual-answer-fixture")
  await expect(root).toHaveText("It fits on the disk.")

  await answer.evaluate((it, text) => it.setText(text), `${before}${panel}\n\nIt is small`)
  await expect(root).toContainText("It is small")
  await expect(root.locator("iframe").contentFrame().getByText("Keep the index there.")).toBeVisible()
  await root.locator("iframe").evaluate((frame) => frame.setAttribute("data-first", ""))

  await answer.evaluate((it, text) => {
    it.setText(text)
    it.setStreaming(false)
  }, `${before}${panel}\n\nIt is small enough.`)
  await expect(root).toContainText("It is small enough.")
  await expect(root.locator("iframe")).toHaveCount(1)
  await expect(root.locator("iframe[data-first]")).toHaveCount(1)
})

for (const way of ["late", "never"]) {
  test(`the words of an answer are there when the drawing code comes ${way}`, async ({ mount, page }) => {
    const gate = Promise.withResolvers<void>()
    await page.route("**/visual-widgets/embed.mjs", async (route) => {
      if (way === "never") return route.abort()
      await gate.promise

      return route.continue()
    })
    await mount("ui-text-shimmer--inactive")

    const answer = await page.evaluateHandle(
      async ([fixture, start]) => (await import(fixture)).mountVisualAnswer(start),
      [fixture, before] as const,
    )

    const root = page.getByTestId("visual-answer-fixture")
    await expect(root).toContainText("It fits on the disk.")

    await answer.evaluate((it, text) => {
      it.setText(text)
      it.setStreaming(false)
    }, `${before}${panel}\n\nIt is small.`)
    await expect(root).toContainText("It fits on the disk.")

    if (way === "late") {
      gate.resolve()
      await expect(root.locator("iframe")).toHaveCount(1)
    }

    await expect(root).toContainText("It is small.")
  })
}

test("drawing code that failed once is asked for again by the next answer", async ({ mount, page }) => {
  let asked = 0
  await page.route("**/visual-widgets/embed.mjs*", (route) => {
    asked += 1

    return asked === 1 ? route.abort() : route.continue()
  })
  await mount("ui-text-shimmer--inactive")

  const text = `${before}${panel}`
  const root = page.getByTestId("visual-answer-fixture")
  await page.evaluate(
    async ([fixture, text]) => {
      ;(await import(fixture)).mountVisualAnswer(text)
    },
    [fixture, text] as const,
  )
  await expect(root.first()).toContainText("It fits on the disk.")
  await expect.poll(() => asked).toBe(1)

  await page.evaluate(
    async ([fixture, text]) => {
      ;(await import(fixture)).mountVisualAnswer(text)
    },
    [fixture, text] as const,
  )
  await expect(root.last().locator("iframe")).toHaveCount(1)
  expect(asked).toBe(2)
})
