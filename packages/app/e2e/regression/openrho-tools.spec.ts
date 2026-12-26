import { readFileSync } from "node:fs"
import { expect, test, type Page, type Route } from "@playwright/test"
import type { Addon } from "../../src/marketplace/addons-model"
import type { Answer, Press, Purse, ToolStates } from "../../src/openrho/tools/model"
import { openPlace } from "../utils/openrho-frame"
import { mockWorkspace } from "../utils/workspace"

// Our own tools have one place: big tiles, each of which opens a page of its own, does one thing for one press, and
// says before the press what it costs and who pays.

const file = (name: string) => readFileSync(new URL(`../../src/openrho/tools/pictures/${name}`, import.meta.url))

const DOT = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
)

const PRICES = {
  "image.generate": 0.026,
  "image.edit": 0.026,
  "web.search": 0.001,
  "sight.describe": 0.001,
  "sight.read": 0.001,
  "speech.transcribe": 0.009,
  "voices.list": 0,
  "voices.sample": 0.002,
  "shaperho.make": 0.59,
} satisfies Record<Press["tool"], number>

const TOOLS: Press["tool"][] = [
  "image.generate",
  "image.edit",
  "web.search",
  "sight.describe",
  "sight.read",
  "speech.transcribe",
  "voices.list",
  "voices.sample",
  "shaperho.make",
]

const states = (off: Press["tool"][] = []): ToolStates =>
  TOOLS.map((tool) => ({ tool, price: PRICES[tool], ready: !off.includes(tool) }))

const VOICES = ["alba", "cal", "fantine", "june", "michael", "otis"].map((id) => ({
  id,
  name: id[0]!.toUpperCase() + id.slice(1),
  speakable: true,
}))

type World = {
  signedOut?: boolean
  email?: string
  /** The saved sign-in is still here, but the cloud takes it no longer. */
  ended?: boolean
  left?: number
  /** Plan credits left; as the engine does, the plan pays only what it covers whole. */
  plan?: number
  off?: Press["tool"][]
  answer?: (sent: Press, turn: number) => Answer | undefined
  width?: number
}

async function open(page: Page, input: World = {}) {
  const sent: Press[] = []
  await page.setViewportSize({ width: input.width ?? 1440, height: 900 })
  await mockWorkspace(page, { name: "Tools", sessions: [] })

  const json = (route: Route, body: Answer | Purse | ToolStates | { email: string }) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) })

  await page.route("**/api/experimental/rhobear/account*", (route) =>
    json(route, input.signedOut ? null : { email: input.email ?? "someone@example.com" }),
  )
  await page.route(/\/api\/experimental\/rhobear\/tools(\?|$)/, (route) =>
    json(route, input.signedOut || input.ended ? null : states(input.off)),
  )
  await page.route("**/api/experimental/rhobear/tools/purse*", (route) =>
    json(
      route,
      input.plan !== undefined && Number(new URL(route.request().url()).searchParams.get("price")) * 1000 <= input.plan
        ? { kind: "plan", unit: "credits", left: input.plan }
        : { kind: "credit", unit: "dollars", left: input.left ?? 4.2 },
    ),
  )
  await page.route(/\/api\/experimental\/rhobear\/tools\/[a-z]+\.[a-z]+/, (route) => {
    const tool = TOOLS.find((name) => new URL(route.request().url()).pathname.endsWith(name))!

    if (tool === "voices.list")
      return json(route, { ok: true, result: { voices: VOICES.slice(0, input.email ? 2 : undefined) } })
    const body: Press = { tool, ...route.request().postDataJSON() }
    sent.push(body)
    const answer = input.answer?.(body, sent.length)

    return answer === undefined ? route.abort() : json(route, answer)
  })
  await page.route("https://files.example/**", (route) => {
    const name = new URL(route.request().url()).pathname.slice(1)

    return route.fulfill({
      contentType: name.endsWith(".stl") ? "model/stl" : "image/webp",
      headers: { "access-control-allow-origin": "*" },
      body: file(name),
    })
  })
  await page.goto("/")
  await expect(page.getByRole("heading", { name: "What can I do for you?" })).toBeVisible()
  await openPlace(page, "Tools")
  await expect(page.locator("[data-tool]")).toHaveCount(6)

  return sent
}

const tile = (page: Page, id: string) => page.locator(`[data-tool="${id}"]`)

const room = (page: Page, name: string) => page.getByRole("region", { name, exact: true })

const say = (page: Page) => page.locator(".or-room-say")

const picture = (page: Page, name: string) => page.screenshot({ path: `e2e/test-results/tools-${name}.png` })

const IMAGES = [1, 2, 3].map((count) => ({
  id: `img_${count}`,
  url: `https://files.example/imagine-owl-${count}.webp`,
  width: 480,
  height: 480,
}))

test("the side bar's Tools row wears the house toolbox sign", async ({ page }) => {
  await open(page)
  await page.getByRole("button", { name: /^Places/ }).click()
  const sign = page.getByRole("option", { name: "Tools" }).locator("img")
  await expect(sign).toHaveAttribute("src", /rb-sign-tools\b.*\.svg$/)
  await expect.poll(() => sign.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0)
  await picture(page, "side-bar")
})

test("every tile opens its own page and the way back leads to all tools", async ({ page }) => {
  await open(page)
  await expect(tile(page, "make3d")).toContainText("Up to $0.59")
  await expect(tile(page, "search")).toContainText("Up to $0.001")
  // The vase turns once the 3D part has loaded.
  await expect(tile(page, "make3d").locator("canvas")).toBeVisible()
  await page.waitForTimeout(1500)
  await picture(page, "page")
  await page.locator('[data-action="openrho-mode"]').click()
  await picture(page, "page-night")
  await page.locator('[data-action="openrho-mode"]').click()

  for (const { id, name } of [
    { id: "imagine", name: "Imagine" },
    { id: "make3d", name: "3D models" },
    { id: "voice", name: "Voice" },
    { id: "search", name: "Search" },
    { id: "vision", name: "Vision" },
  ]) {
    await tile(page, id).click()
    await expect(room(page, name)).toBeVisible()
    await expect(page.getByText("Your RHOBEAR credit · $4.20 left")).toBeVisible()
    await picture(page, id)
    await room(page, name).getByRole("button", { name: "Tools", exact: true }).click()
  }
})

test("signed out, every tile still opens and asks for the sign-in", async ({ page }) => {
  const sent = await open(page, { signedOut: true })
  await expect(tile(page, "imagine")).toContainText("Sign in to use")
  await tile(page, "imagine").click()
  await expect(page.getByRole("heading", { name: "Sign in to use Imagine" })).toBeVisible()
  await picture(page, "signed-out")
  expect(sent).toEqual([])
})

test("one press makes the pictures, and the chosen one is changed by the next", async ({ page }) => {
  const sent = await open(page, { answer: () => ({ ok: true, result: { images: IMAGES } }) })
  await tile(page, "imagine").click()
  await page.getByRole("button", { name: "A clay owl on a white table, studio light" }).click()
  await page.getByRole("button", { name: "Create", exact: true }).click()
  await expect(page.locator(".or-room-others img")).toHaveCount(3)
  await page.locator(".or-room-others button").nth(1).click()
  await expect(page.locator(".or-room-picture")).toHaveAttribute("src", IMAGES[1]!.url)
  await say(page).fill("Make it night")
  await picture(page, "imagine-made")
  await page.keyboard.press("Enter")
  await expect.poll(() => sent.length).toBe(2)
  expect(sent[0]).toMatchObject({ tool: "image.generate", input: { size: "square" } })
  expect(sent[1]).toMatchObject({ tool: "image.edit", input: { prompt: "Make it night", reference_image_id: "img_2" } })
  expect(sent[1]!.operation).not.toBe(sent[0]!.operation)
})

test("a long make is asked about with the same press and is still there after leaving the page", async ({ page }) => {
  const sent = await open(page, {
    answer: (_, turn) =>
      turn < 2
        ? { ok: true, result: { status: "working", step: "shape" } }
        : { ok: true, result: { status: "done", charged_usd: 0.59, model: { stl: "https://files.example/vase.stl" } } },
  })

  await tile(page, "make3d").click()
  await say(page).fill("A twisted vase")
  await page.keyboard.press("Enter")
  await expect(page.getByText("Working on it…")).toBeVisible()
  await picture(page, "make3d-working")
  await page.getByRole("button", { name: "New chat" }).first().click()
  await expect(page.locator(".or-room")).toHaveCount(0)
  await expect.poll(() => sent.length).toBe(2)
  await openPlace(page, "Tools")
  await tile(page, "make3d").click()
  await expect(page.getByText("This cost $0.59.")).toBeVisible()
  await expect(room(page, "3D models").locator("canvas")).toBeVisible()
  await page.waitForTimeout(1500)
  await picture(page, "make3d-made")
  const kept = page.waitForEvent("download")
  await page.getByRole("button", { name: "Save STL" }).click()
  expect((await kept).suggestedFilename()).toBe("model.stl")
  expect(new Set(sent.map((item) => item.operation)).size).toBe(1)
})

test("the chosen voice reads the words", async ({ page }) => {
  const sent = await open(page, {
    answer: () => ({ ok: true, result: { url: "https://files.example/imagine-owl-1.webp", charged_usd: 0.001 } }),
  })

  await tile(page, "voice").click()
  await page.getByRole("button", { name: "Cal", exact: true }).click()
  await say(page).fill("Good evening")
  await page.getByRole("button", { name: "Speak", exact: true }).click()
  await expect(page.locator(".or-room audio")).toBeVisible()
  await picture(page, "voice-spoken")
  expect(sent[0]).toMatchObject({ tool: "voices.sample", input: { voice: "cal", text: "Good evening" } })
})

test("a lost answer is asked for again only by hand, with the same press", async ({ page }) => {
  const results = [
    { title: "Bears of the north", url: "https://bears.example/a", description: "All about bears, by people." },
    { title: "Bears, drawn", url: "https://draw.example/b", description: "How to draw one." },
  ]

  const sent = await open(page, { answer: (_, turn) => (turn === 1 ? undefined : { ok: true, result: { results } }) })
  await tile(page, "search").click()
  await say(page).fill("bears")
  await page.keyboard.press("Enter")
  await expect(page.getByText("No answer came back")).toBeVisible()
  // The press that pays is away until the person says what they want, and Enter does not send either.
  await expect(page.getByRole("button", { name: "Search", exact: true })).toHaveCount(0)
  await say(page).press("Enter")
  expect(sent).toHaveLength(1)
  await page.getByRole("button", { name: "Ask again" }).click()
  await expect(page.getByText("bears.example")).toBeVisible()
  await picture(page, "search-found")
  expect(sent[1]).toEqual(sent[0])
})

test("a new one after a lost answer is a choice of its own", async ({ page }) => {
  const sent = await open(page, { answer: () => undefined })
  await tile(page, "search").click()
  await say(page).fill("bears")
  await page.keyboard.press("Enter")
  await page.getByRole("button", { name: "Start a new one" }).click()
  await expect(page.getByText("No answer came back")).toHaveCount(0)
  await expect(say(page)).toHaveValue("bears")
  expect(sent).toHaveLength(1)
  await page.getByRole("button", { name: "Search", exact: true }).click()
  await expect.poll(() => sent.length).toBe(2)
  expect(sent[1]!.operation).not.toBe(sent[0]!.operation)
})

test("no other picture can be chosen while nobody knows whether the last look was done", async ({ page }) => {
  const sent = await open(page, { answer: () => undefined })
  await tile(page, "vision").click()
  const choose = page.getByLabel("Choose a picture")
  await choose.setInputFiles({ name: "dot.png", mimeType: "image/png", buffer: DOT })
  await page.getByRole("button", { name: "Describe", exact: true }).last().click()
  await expect(page.getByText("No answer came back")).toBeVisible()
  await expect(choose).toBeDisabled()
  await page.getByRole("button", { name: "Ask again" }).click()
  await expect.poll(() => sent.length).toBe(2)
  expect(sent[1]!.operation).toBe(sent[0]!.operation)
  await page.getByRole("button", { name: "Start a new one" }).click()
  await expect(choose).toBeEnabled()
})

test("a sign-in that has ended asks for a new one, and the press waits with its id", async ({ page }) => {
  const world = {
    ended: false,
    answer: () => (world.ended ? undefined : ({ ok: true, result: { results: [] } } as const)),
  }

  const sent = await open(page, world)
  await tile(page, "search").click()
  await say(page).fill("bears")
  world.ended = true
  await page.keyboard.press("Enter")
  await expect(page.locator(".or-tool-page").getByRole("button", { name: /Sign in/ })).toBeVisible()
  await expect(page.getByText("No answer came back")).toHaveCount(0)
  // Signed in again as the same person.
  world.ended = false
  await page.getByRole("button", { name: "New chat" }).first().click()
  await openPlace(page, "Tools")
  await tile(page, "search").click()
  await page.getByRole("button", { name: "Ask again" }).click()
  await expect.poll(() => sent.length).toBe(2)
  expect(sent[1]).toEqual(sent[0])
})

test("another account starts with a fresh page: nothing is sent, and voices and words are its own", async ({
  page,
}) => {
  const world: World = {}

  const sent = await open(page, world)
  await tile(page, "voice").click()
  await expect(page.locator(".or-room-faces button")).toHaveCount(6)
  await say(page).fill("Hello")
  world.email = "another@example.com"
  await page.getByRole("button", { name: "Speak", exact: true }).last().click()
  await expect(page.locator(".or-room-faces button")).toHaveCount(2)
  await expect(say(page)).toHaveValue("")
  expect(sent).toEqual([])
})

test("a refused or lost change keeps the pictures, the words, and what is being changed", async ({ page }) => {
  const sent = await open(page, {
    answer: (_, turn) => {
      if (turn === 2) return { ok: false, code: "image_refused", message: "This change is not allowed." }

      return turn === 3 ? undefined : { ok: true, result: { images: IMAGES } }
    },
  })

  await tile(page, "imagine").click()
  await say(page).fill("An owl")
  await page.keyboard.press("Enter")
  await expect(page.locator(".or-room-others img")).toHaveCount(3)
  await expect(say(page)).toHaveValue("")
  await page.locator(".or-room-others button").nth(1).click()
  await say(page).fill("Make it night")
  await page.keyboard.press("Enter")
  await expect(page.getByText("This change is not allowed.")).toBeVisible()
  await expect(page.locator(".or-room-picture")).toHaveAttribute("src", IMAGES[1]!.url)
  await expect(page.getByRole("button", { name: "Save", exact: true })).toBeVisible()
  await expect(say(page)).toHaveValue("Make it night")
  await picture(page, "imagine-refused")
  await page.keyboard.press("Enter")
  await expect(page.getByText("No answer came back")).toBeVisible()
  await expect(page.locator(".or-room-others img")).toHaveCount(3)
  await picture(page, "imagine-unsure")
  await page.getByRole("button", { name: "Start a new one" }).click()
  await expect(page.locator(".or-room-picture")).toHaveAttribute("src", IMAGES[1]!.url)
  await page.getByRole("button", { name: "Create", exact: true }).click()
  await expect.poll(() => sent.length).toBe(4)
  expect(sent[3]).toMatchObject({ tool: "image.edit", input: { reference_image_id: "img_2" } })
  await expect(say(page)).toHaveValue("")
})

test("too little credit takes no press away, as a plan may pay; the cloud's refusal offers credit", async ({
  page,
}) => {
  const sent = await open(page, {
    left: 0,
    answer: () => ({ ok: false, code: "allowance_exhausted", message: "Your credit cannot pay for this result." }),
  })

  await tile(page, "make3d").click()
  await say(page).fill("A bear")
  await expect(page.locator(".or-room-go").getByRole("button", { name: "Add credit" })).toBeVisible()
  await expect(page.getByRole("button", { name: "Create", exact: true })).toBeEnabled()
  await picture(page, "make3d-short")
  await page.keyboard.press("Enter")
  await expect(page.locator(".or-room-said").getByRole("button", { name: "Add credit" })).toBeVisible()
  expect(sent).toHaveLength(1)
  expect(sent[0]).toMatchObject({ tool: "shaperho.make", email: "someone@example.com" })
})

test("a plan that covers the price pays, however little credit there is", async ({ page }) => {
  const sent = await open(page, {
    left: 0.1,
    plan: 600,
    answer: () => ({ ok: true, result: { status: "working" } }),
  })

  await tile(page, "make3d").click()
  await expect(page.getByText("Your plan · 600 plan credits left")).toBeVisible()
  await say(page).fill("A bear")
  await page.getByRole("button", { name: "Create", exact: true }).click()
  await expect.poll(() => sent.length).toBe(1)
})

test("a picture is chosen, shown and sent only on the press", async ({ page }) => {
  const sent = await open(page, {
    answer: () => ({ ok: true, result: { description: "A small clay owl on a white table.", charged_usd: 0.0008 } }),
  })

  await tile(page, "vision").click()
  const buffer = file("imagine-owl-1.webp")
  await page.getByLabel("Choose a picture").setInputFiles({ name: "owl.webp", mimeType: "image/webp", buffer })
  await expect(page.getByText("owl.webp")).toBeVisible()
  expect(sent).toEqual([])
  await page.getByRole("button", { name: "Describe", exact: true }).last().click()
  await expect(page.getByText("A small clay owl")).toBeVisible()
  await expect(page.getByText("This cost $0.0008.")).toBeVisible()
  await picture(page, "vision-seen")
  expect(sent[0]!.input.image_base64).toBe(buffer.toString("base64"))
  // Another picture takes the words about the last one away.
  await page.getByLabel("Choose a picture").setInputFiles({ name: "dot.png", mimeType: "image/png", buffer: DOT })
  await expect(page.getByText("A small clay owl")).toHaveCount(0)
})

test("a tool that is off says so on its tile and on its page", async ({ page }) => {
  await open(page, { off: ["shaperho.make"] })
  await expect(tile(page, "make3d")).toContainText("Not available now")
  await tile(page, "make3d").click()
  await expect(page.getByText("3D models is not available right now.")).toBeVisible()
})

test("computer use gets DriveRho with one press, then starts a chat with it, signed in or not", async ({ page }) => {
  const item: Addon = {
    name: "driverho",
    title: "DriveRho",
    line: "Clicks and types in your apps.",
    price: "Free",
    version: "0.1.4",
    size: 9_000_000,
    on: false,
    update: false,
  }

  const answers = { unreachable: false, items: [item] }
  await open(page, { signedOut: true })
  await page.route("**/api/experimental/addon**", (route) => {
    if (route.request().method() !== "GET") answers.items = [{ ...item, on: true, installed: "0.1.4" }]

    return route.fulfill({ contentType: "application/json", body: JSON.stringify(answers) })
  })
  await tile(page, "computer").click()
  await expect(page.getByRole("button", { name: "Get DriveRho" })).toBeVisible()
  await picture(page, "computer")
  await page.getByRole("button", { name: "Get DriveRho" }).click()
  await page.getByRole("button", { name: "Start a chat with it" }).click()
  await expect(page.locator('[data-component="composer-editor"]')).toContainText("Use my computer to")
})

test("in a narrow window nothing runs off the side", async ({ page }) => {
  await open(page, { width: 800 })
  await picture(page, "narrow")
  const body = page.locator('[data-component="openrho-panel"] .or-body')
  expect(await body.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(0)
  await tile(page, "imagine").click()
  await picture(page, "narrow-imagine")
  expect(await body.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(0)
})
