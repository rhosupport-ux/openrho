import type { Page } from "@playwright/test"
import { expect, test } from "../../lab/playwright/test"
import type { QuestionsLab } from "../src/openrho/questions/questions.lab"

type Row = QuestionsLab["rows"][number]
type Lab = Window & { openrhoQuestions: QuestionsLab }

const asked = (id: string, words: string, minutes: number, more: Partial<Row> = {}): Row => ({
  id,
  revision: 1,
  state: "open",
  by: "chat",
  sessionID: "ses_lab",
  title: "The garden wall",
  words,
  multiple: false,
  ownWords: true,
  here: true,
  time: { asked: Date.now() - minutes * 60_000, changed: Date.now() - minutes * 60_000 },
  ...more,
})

const DOOR = asked("que_door", "Which door goes into the wall?", 1, {
  why: "The paint is ordered today.",
  advice: "The red one",
  choices: [{ label: "The red one", detail: "It is in the plans." }, { label: "The blue one" }],
})

const PLANTS = asked("que_plants", "Which plants do you want?", 5, {
  multiple: true,
  choices: [{ label: "Roses" }, { label: "Ivy" }, { label: "Ferns" }],
})

const start = async (
  page: Page,
  mount: (id: string, options?: { globals: { theme: string } }) => Promise<unknown>,
  rows: Row[],
  theme = "light",
) => {
  await page.addInitScript((initial) => {
    Object.assign(window, { openrhoQuestions: { rows: initial, sent: [] } })
  }, rows)
  await mount("app-openrho-panels--questions", { globals: { theme } })
}

// SAFETY (all four): `start` puts the fixture on window before the page loads.
const sent = (page: Page) => page.evaluate(() => (window as unknown as Lab).openrhoQuestions.sent)
const next = (page: Page, trouble: "changedOnce" | "lostOnce") =>
  page.evaluate((name) => void ((window as unknown as Lab).openrhoQuestions[name] = true), trouble)
/** One more question, and the word the engine sends about it. */
const comesIn = (page: Page, row: Row) =>
  page.evaluate((added) => {
    ;(window as unknown as Lab).openrhoQuestions.rows.push(added)
    window.dispatchEvent(new Event("lab:questions"))
  }, row)

/** Another device took it off the list. */
const goesAway = (page: Page, id: string) =>
  page.evaluate((gone) => {
    const lab = (window as unknown as Lab).openrhoQuestions
    lab.rows.splice(
      lab.rows.findIndex((row) => row.id === gone),
      1,
    )
    window.dispatchEvent(new Event("lab:questions"))
  }, id)

const panel = (page: Page) => page.locator('[data-component="openrho-panel"]')
const card = (page: Page, words: string) => panel(page).getByRole("article", { name: words })
const line = (page: Page, words: string) => panel(page).locator(".rb-li").filter({ hasText: words })
// Questions stands in the side bar's list of places: the button that opens the list shows what waits.
const place = (page: Page) =>
  page.locator('[data-component="openrho-sidebar"]').getByRole("button", { name: /^Places/ })

test("a press answers, the next one opens by itself, and the number in the bar goes down", async ({ mount, page }) => {
  await start(page, mount, [PLANTS, DOOR])
  await expect(place(page)).toContainText("2")
  const door = card(page, DOOR.words)
  await expect(door.getByText("The paint is ordered today.")).toBeVisible()
  await expect(door.getByRole("button", { name: /The red one/ })).toContainText("Recommended")
  await expect(card(page, PLANTS.words)).toHaveCount(0)

  await door.getByRole("button", { name: /The blue one/ }).click()
  await expect(card(page, PLANTS.words)).toBeFocused()
  await expect(place(page)).toContainText("1")
  expect(await sent(page)).toEqual([{ id: DOOR.id, answer: ["The blue one"] }])
  await expect(line(page, DOOR.words)).toContainText("The blue one")
})

test("several can be chosen, with own words beside them, and nothing goes before Save", async ({ mount, page }) => {
  await start(page, mount, [PLANTS])
  const plants = card(page, PLANTS.words)
  await expect(plants.getByRole("button", { name: "Save", exact: true })).toBeDisabled()
  await plants.getByRole("button", { name: "Ferns" }).click()
  await plants.getByRole("button", { name: "Roses" }).click()
  await expect(plants.getByRole("button", { name: "Roses" })).toHaveAttribute("aria-pressed", "true")
  expect(await sent(page)).toEqual([])
  await plants.getByRole("button", { name: "Save", exact: true }).click()
  await expect.poll(() => sent(page)).toEqual([{ id: PLANTS.id, answer: ["Roses", "Ferns"] }])
})

test("Save takes the words beside the choices along, and is there for words alone", async ({ mount, page }) => {
  await start(page, mount, [PLANTS])
  const plants = card(page, PLANTS.words)
  const save = plants.getByRole("button", { name: "Save", exact: true })
  await plants.getByRole("textbox").click()
  await page.keyboard.type("Only what the bees like")
  await expect(save).toBeEnabled()
  await plants.getByRole("button", { name: "Ferns" }).click()
  await save.click()
  await expect.poll(() => sent(page)).toEqual([{ id: PLANTS.id, answer: ["Ferns", "Only what the bees like"] }])
  await expect(panel(page).getByText(/Your words were not sent/)).toHaveCount(0)
})

test("a pressed answer takes the words beside it along", async ({ mount, page }) => {
  await start(page, mount, [DOOR])
  const door = card(page, DOOR.words)
  await door.getByRole("textbox").click()
  await page.keyboard.type("with a white frame")
  await door.getByRole("button", { name: /The blue one/ }).click()
  await expect.poll(() => sent(page)).toEqual([{ id: DOOR.id, answer: ["The blue one\nwith a white frame"] }])
})

test("an answer that was sent does not go along with the next one", async ({ mount, page }) => {
  await start(page, mount, [
    { ...DOOR, group: "frm_1" },
    { ...PLANTS, group: "frm_1" },
  ])
  const door = card(page, DOOR.words)
  await door.getByRole("textbox").click()
  await page.keyboard.type("Green, like the fence")
  await page.keyboard.press("Enter")
  await expect(line(page, DOOR.words)).toContainText("Saved: Green, like the fence")
  await line(page, DOOR.words).getByRole("button").first().click()
  await expect(door.getByRole("textbox")).not.toContainText("Green")
  await door.getByRole("button", { name: /The blue one/ }).click()
  await expect(line(page, DOOR.words)).toContainText("Saved: The blue one")
  expect((await sent(page)).at(-1)).toEqual({ id: DOOR.id, answer: ["The blue one"] })
})

test("the own part of an answer with several stands in the box again, and can be taken out", async ({
  mount,
  page,
}) => {
  await start(page, mount, [
    { ...PLANTS, group: "frm_1", state: "saved", answer: ["Ferns", "Only at the back"] },
    { ...DOOR, group: "frm_1" },
  ])
  await line(page, PLANTS.words).getByRole("button").first().click()
  const plants = card(page, PLANTS.words)
  await expect(plants.getByRole("button", { name: "Ferns" })).toHaveAttribute("aria-pressed", "true")
  await expect(plants.getByRole("textbox")).toContainText("Only at the back")
  await plants.getByRole("button", { name: "Roses" }).click()
  await plants.getByRole("button", { name: "Save", exact: true }).click()
  await expect.poll(() => sent(page)).toEqual([{ id: PLANTS.id, answer: ["Roses", "Ferns", "Only at the back"] }])

  // Nothing was written that did not go, so nothing is said to be left behind.
  await expect(line(page, PLANTS.words)).toContainText("Only at the back")
  await card(page, DOOR.words)
    .getByRole("button", { name: /The red one/ })
    .click()
  await expect(panel(page).getByText("No chat waits for an answer.")).toBeVisible()
  await expect(panel(page).getByText(/Your words were not sent/)).toHaveCount(0)
})

test("words stay on the page when their question is answered on another device", async ({ mount, page }) => {
  await start(page, mount, [DOOR, PLANTS])
  const door = card(page, DOOR.words)
  await door.getByRole("textbox").click()
  await page.keyboard.type("Green, like the fence")
  await goesAway(page, DOOR.id)
  await expect(door).toHaveCount(0)
  const kept = panel(page).getByRole("status").filter({ hasText: DOOR.words })
  await expect(kept).toContainText("Your words were not sent")
  await expect(kept).toContainText("Green, like the fence")
  await kept.getByRole("button", { name: "Close" }).click()
  await expect(kept).toHaveCount(0)
  expect(await sent(page)).toEqual([])
})

test("own words are an answer too, and stay when another question is looked at", async ({ mount, page }) => {
  await start(page, mount, [DOOR, asked("que_wall", "Which wall?", 3)])
  const door = card(page, DOOR.words)
  await door.getByRole("textbox").click()
  await page.keyboard.type("Green, like the fence")
  await line(page, "Which wall?").getByRole("button").first().click()
  await expect(card(page, "Which wall?")).toBeVisible()
  await line(page, DOOR.words).getByRole("button").first().click()
  await expect(door.getByRole("textbox")).toContainText("Green, like the fence")
  await door.getByRole("textbox").click()
  await page.keyboard.press("Enter")
  await expect.poll(() => sent(page)).toEqual([{ id: DOOR.id, answer: ["Green, like the fence"] }])
})

test("a card with two questions says the chat waits for both, and a saved answer can be changed", async ({
  mount,
  page,
}) => {
  await start(page, mount, [
    { ...DOOR, group: "frm_1" },
    { ...DOOR, id: "que_wall", words: "Which wall?", group: "frm_1" },
  ])
  const door = card(page, DOOR.words)
  await expect(door.getByText("Its chat goes on when 1 more question is answered.")).toBeVisible()
  await door.getByRole("button", { name: /The red one/ }).click()
  await expect(card(page, "Which wall?")).toBeVisible()
  await expect(line(page, DOOR.words)).toContainText("Saved: The red one")

  await line(page, DOOR.words).getByRole("button").first().click()
  await door.getByRole("button", { name: /The blue one/ }).click()
  await expect(line(page, DOOR.words)).toContainText("Saved: The blue one")
  await card(page, "Which wall?")
    .getByRole("button", { name: /The red one/ })
    .click()
  await expect(panel(page).getByText("No chat waits for an answer.")).toBeVisible()
})

test("what only its chat may take has no answer here, just the way to the chat", async ({ mount, page }) => {
  await start(page, mount, [asked("que_pay", "Pay $10?", 1, { here: false, ownWords: false }), DOOR])
  const pay = line(page, "Pay $10?")
  await expect(pay).toContainText("This one is answered in its chat.")
  await expect(pay.getByRole("button")).toHaveText(["Open the chat"])
  await expect(card(page, "Pay $10?")).toHaveCount(0)
  await expect(place(page)).toContainText("2")
  await pay.getByRole("button", { name: "Open the chat" }).click()
  await expect(panel(page)).toHaveCount(0)
})

test("an answer another device was faster with is not sent, and one that got lost can be sent again", async ({
  mount,
  page,
}) => {
  await start(page, mount, [DOOR])
  const door = card(page, DOOR.words)
  await next(page, "changedOnce")
  await door.getByRole("button", { name: /The red one/ }).click()
  await expect(door.getByRole("alert")).toHaveText(/changed while you looked at it/)
  expect(await sent(page)).toEqual([])

  await next(page, "lostOnce")
  await door.getByRole("button", { name: /The red one/ }).click()
  await expect(door.getByRole("alert")).toHaveText(/was not saved/)
  await door.getByRole("button", { name: /The red one/ }).click()
  await expect.poll(() => sent(page)).toEqual([{ id: DOOR.id, answer: ["The red one"] }])
})

test("a question that comes in while words are written leaves the box where it is", async ({ mount, page }) => {
  await start(page, mount, [PLANTS])
  const plants = card(page, PLANTS.words)
  await plants.getByRole("textbox").click()
  await page.keyboard.type("Only what the b")
  await comesIn(page, DOOR)
  await expect(line(page, DOOR.words)).toBeVisible()
  await page.keyboard.type("ees like")
  await expect(plants.getByRole("textbox")).toContainText("Only what the bees like")
})

test("many own questions are saved at once, and stand with their answers when an agent gave them", async ({
  mount,
  page,
}) => {
  await start(page, mount, [
    asked("que_cost", "What does the wall cost?", 60, {
      by: "person",
      state: "done",
      sessionID: undefined,
      answer: ["About $400, with the door."],
      answeredBy: { sessionID: "ses_lab", title: "The garden wall" },
    }),
  ])
  const box = panel(page).locator(".openrho-question-write").getByRole("textbox")
  await box.click()
  await page.keyboard.type("1. When is it done?")
  await page.keyboard.press("Shift+Enter")
  await page.keyboard.type("2. Who paints it?")
  await page.keyboard.press("Enter")
  await expect(line(page, "When is it done?")).toContainText("No answer yet")
  await expect(line(page, "Who paints it?")).toBeVisible()
  await expect(box).not.toContainText("Who paints it?")
  // The person's own questions do not wait for the person.
  await expect(place(page)).toHaveText("Places")

  const cost = line(page, "What does the wall cost?")
  await expect(cost).toContainText("About $400, with the door.")
  await cost.getByRole("button", { name: /More for/ }).click()
  await page.getByRole("menuitem", { name: "Ask again" }).click()
  await expect(cost).toContainText("No answer yet")
  await cost.getByRole("button", { name: /More for/ }).click()
  await page.getByRole("menuitem", { name: "Take it off the list" }).click()
  await expect(cost).toHaveCount(0)
})

test("a done answer can be changed, and the page says that the chat has the first one", async ({ mount, page }) => {
  await start(page, mount, [{ ...DOOR, state: "done", answer: ["The red one"] }])
  await line(page, DOOR.words)
    .getByRole("button", { name: /More for/ })
    .click()
  await page.getByRole("menuitem", { name: "Change the answer" }).click()
  const door = card(page, DOOR.words)
  await expect(door.getByText("A new one goes there as a message.")).toBeVisible()
  await door.getByRole("button", { name: "Leave it as it is" }).click()
  await expect(line(page, DOOR.words)).toContainText("The red one")
  expect(await sent(page)).toEqual([])

  await line(page, DOOR.words)
    .getByRole("button", { name: /More for/ })
    .click()
  await page.getByRole("menuitem", { name: "Change the answer" }).click()
  await door.getByRole("button", { name: /The blue one/ }).click()
  await expect(line(page, DOOR.words)).toContainText("The blue one")
})

test.describe("pictures", () => {
  test.skip(!process.env.QUESTIONS_PICTURES, "only for the pull request")

  for (const [name, width, height, theme] of [
    ["wide", 1280, 1100, "light"],
    ["narrow", 700, 1000, "light"],
    ["night", 1280, 1100, "dark"],
  ] as const)
    test(name, async ({ mount, page }) => {
      await page.setViewportSize({ width, height })
      const rows = [
        DOOR,
        PLANTS,
        asked("que_pay", "Pay $10 for the paint?", 8, { here: false, ownWords: false }),
        asked("que_own", "Who paints the back of the wall?", 30, { by: "person", sessionID: undefined }),
        asked("que_cost", "What does the wall cost?", 60, {
          by: "person",
          state: "done",
          sessionID: undefined,
          answer: ["About $400, with the door."],
          answeredBy: { sessionID: "ses_lab", title: "The garden wall" },
        }),
      ]
      await start(page, mount, rows, theme)
      await expect(card(page, DOOR.words)).toBeVisible()
      // Not in the middle of its own fade.
      await page.screenshot({ path: `${process.env.QUESTIONS_PICTURES}/${name}.png`, animations: "disabled" })
    })
})
