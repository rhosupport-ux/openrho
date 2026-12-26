import { expect, test, type Page } from "@playwright/test"
import { sessionHref } from "../utils/app"
import { mockWorkspace } from "../utils/workspace"
import { openPlace } from "../utils/openrho-frame"

// A tap on an agent's picture replaces it with a photo of the person's own, fitted into the round.
test("an agent's picture can be replaced with a photo, which stays after a reload", async ({ page }, info) => {
  const workspace = await mockWorkspace(page, { name: "Faces" })
  await page.goto(sessionHref(workspace.sessions[0]!.id))
  await openAgents(page)

  await page.getByRole("button", { name: "Change picture" }).click()
  await page.getByLabel("Use your own photo").setInputFiles({
    name: "me.png",
    mimeType: "image/png",
    buffer: Buffer.from(await wide(page), "base64"),
  })

  const face = page.locator(".or-hero img.or-face")
  await expect(face).toHaveAttribute("src", /^data:image\/webp/)
  await expect
    .poll(() => face.evaluate((img: HTMLImageElement) => [img.naturalWidth, img.naturalHeight]))
    .toEqual([128, 128])

  await page.screenshot({ path: info.outputPath("photo.png"), animations: "disabled" })
  await page.reload()
  await openAgents(page)
  await expect(face).toHaveAttribute("src", /^data:image\/webp/)
  await page.getByRole("button", { name: "Change picture" }).click()
  await page.getByRole("button", { name: "Remove photo" }).click()
  await expect(face).toHaveCount(0)
})

// The picture lives in the agent's own file, so another window or a restart finds it there: the Agents page, a room and
// the choice of whom to chat with all read the same list.
test("the picture of an agent of one's own is kept with the agent and shows wherever the agent does", async ({
  page,
}, info) => {
  const agent: Record<string, unknown> = {
    id: "shop-helper",
    name: "Shop Helper",
    description: "Answers customers",
    mode: "primary",
    hidden: false,
    permissions: [],
    request: { settings: {}, headers: {}, body: {} },
  }

  const kept: string[] = []
  const workspace = await mockWorkspace(page, { name: "Faces", ownAgents: [agent] })
  await page.route("**/api/experimental/agent/shop-helper", (route) =>
    route.fulfill({
      json: {
        id: "shop-helper",
        name: "Shop Helper",
        description: "Answers customers",
        instructions: "Be kind.",
        folders: [],
        may: { change: false, run: false, web: false },
        skills: [],
      },
    }),
  )
  await page.route("**/api/experimental/agent/shop-helper/picture", (route) => {
    agent.picture = route.request().postDataJSON().picture
    kept.push(String(agent.picture))

    return route.fulfill({ status: 204 })
  })
  await page.route(/\/api\/room(\?|$)/, (route) =>
    route.fulfill({
      json: {
        data: [
          {
            id: "room_shop",
            name: "Shop",
            directory: workspace.directory,
            members: [
              {
                id: "mbr_one",
                name: "Shop Helper",
                agent: "shop-helper",
                sessionID: "ses_member",
                state: "quiet",
                used: { tokens: 0 },
              },
            ],
            state: "quiet",
            turns: 0,
            used: { tokens: 0 },
            time: { created: 1, updated: 1 },
          },
        ],
      },
    }),
  )
  await page.goto(sessionHref(workspace.sessions[0]!.id))
  await expect(page.getByText("Rho is ready.")).toBeVisible({ timeout: 200_000 })
  await openPlace(page, "Agents")
  await page.getByText("Shop Helper", { exact: true }).click()
  await page.getByRole("button", { name: "Change picture" }).click()
  await page.getByLabel("Use your own photo").setInputFiles({
    name: "me.png",
    mimeType: "image/png",
    buffer: Buffer.from(await wide(page), "base64"),
  })
  await expect(page.locator(".or-head img.or-face")).toHaveAttribute("src", /^data:image\/webp/)
  expect(kept).toHaveLength(1)
  expect(kept[0]!.length).toBeLessThan(200_000)

  // A new window knows only what the agent's file says.
  await page.reload()
  await expect(page.getByText("Rho is ready.")).toBeVisible({ timeout: 200_000 })
  await openPlace(page, "Agents")
  await expect(page.locator(`img.or-face[src="${kept[0]}"]`).first()).toBeVisible()
  await page.screenshot({ path: info.outputPath("agents.png"), animations: "disabled" })
  await openPlace(page, "Rooms")
  await expect(page.locator(`.or-room-faces img[src="${kept[0]}"]`)).toBeVisible()
  await page.screenshot({ path: info.outputPath("room.png"), animations: "disabled" })
  await page.getByRole("button", { name: "Chat", exact: true }).click()
  await expect(page.locator(`.or-chat-with img[src="${kept[0]}"]`)).toBeVisible()
  await page.screenshot({ path: info.outputPath("chat-with.png"), animations: "disabled" })
})

const PIXEL = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="

// Drawing spends credit: the price stands beside the press, one press is one order, and a lost answer is not paid twice.
test("an agent's picture can be drawn with Imagine, at a price shown first", async ({ page }, info) => {
  const orders: { prompt: string; operation: string }[] = []
  await mockWorkspace(page, { name: "Faces" })
  await page.route("https://api.rhobear.ai/v1/models/prices*", (route) =>
    route.fulfill({
      json: {
        models: [
          {
            id: "image-default",
            name: "Imagine",
            maker: "RHOBEAR",
            inputPerM: null,
            outputPerM: null,
            unitPrice: 0.026,
            unit: "request",
          },
        ],
      },
    }),
  )
  await page.route("**/api/experimental/rhobear/picture", (route) => {
    orders.push(route.request().postDataJSON())

    if (orders.length === 1) return route.fulfill({ status: 503, json: { message: "timed out", service: "rhobear" } })

    return route.fulfill({ json: { pictures: Array(3).fill(`data:image/png;base64,${PIXEL}`) } })
  })
  await page.goto("/")
  await openAgents(page)
  await page.getByRole("button", { name: "Change picture" }).click()
  await page.getByLabel("What should the picture show?").fill("a bear in a shop apron")
  await expect(page.getByText("$0.026 for 3 pictures")).toBeVisible()
  expect(orders).toHaveLength(0)

  const draw = page.getByRole("button", { name: "Draw with credit" })
  await draw.click()
  await expect(page.getByRole("alert")).toContainText("That did not work")
  await draw.click()
  await expect(page.getByRole("button", { name: /^Use picture/ })).toHaveCount(3)
  expect(orders[1]).toEqual(orders[0])
  await page.screenshot({ path: info.outputPath("drawn.png"), animations: "disabled" })

  await page.getByRole("button", { name: "Use picture 2" }).click()
  await expect(page.locator(".or-hero img.or-face")).toHaveAttribute("src", /^data:image\/webp/)
})

// Drawing takes minutes and people close the sheet: the order and what it drew stay with the agent, not the sheet.
test("closing the sheet loses neither the order being drawn, nor one whose answer got lost", async ({ page }) => {
  const orders: { prompt: string; operation: string }[] = []
  const gate = Promise.withResolvers<void>()
  await priced(page)
  await page.route("**/api/experimental/rhobear/picture", async (route) => {
    orders.push(route.request().postDataJSON())

    if (orders.length === 1) return route.fulfill({ status: 503, json: { message: "timed out", service: "rhobear" } })

    await gate.promise

    return route.fulfill({ json: { pictures: Array(3).fill(`data:image/png;base64,${PIXEL}`) } })
  })
  await page.goto("/")
  await openAgents(page)
  const open = page.getByRole("button", { name: "Change picture" })
  const words = page.getByLabel("What should the picture show?")
  const draw = page.getByRole("button", { name: "Draw with credit" })
  const close = async () => {
    // A tap beside the sheet.
    await page.locator(".or-over").click({ position: { x: 4, y: 4 } })
    await expect(words).toHaveCount(0)
  }

  await open.click()
  await words.fill("a bear in a shop apron")
  await draw.click()
  await expect(page.getByRole("alert")).toContainText("That did not work")
  await close()
  await open.click()
  await expect(words).toHaveValue("a bear in a shop apron")
  await draw.click()
  await expect.poll(() => orders.length).toBe(2)
  expect(orders[1]).toEqual(orders[0])

  // Closed while it draws: opened again it is still drawing, and another press orders nothing.
  await close()
  await open.click()
  await words.press("Enter")
  await expect(page.getByText("Drawing")).toBeVisible()
  expect(orders).toHaveLength(2)

  // Finished while closed: the pictures are there.
  await close()
  gate.resolve()
  await open.click()
  await expect(page.getByRole("button", { name: /^Use picture/ })).toHaveCount(3)
  expect(orders).toHaveLength(2)
})

// An order that failed at the card is never drawn again, and nothing was charged: the same press orders anew.
test("a press after a failed picture draws, with no empty press between", async ({ page }) => {
  const orders: { prompt: string; operation: string }[] = []
  await priced(page)
  await page.route("**/api/experimental/rhobear/picture", (route) => {
    const order = route.request().postDataJSON()
    orders.push(order)

    if (order.operation === orders[0]!.operation)
      return route.fulfill({
        status: 503,
        json: { message: orders.length === 1 ? "image_worker_unreachable" : "operation_failed", service: "rhobear" },
      })

    return route.fulfill({ json: { pictures: Array(3).fill(`data:image/png;base64,${PIXEL}`) } })
  })
  await page.goto("/")
  await openAgents(page)
  await page.getByRole("button", { name: "Change picture" }).click()
  await page.getByLabel("What should the picture show?").fill("a bear in a shop apron")
  const draw = page.getByRole("button", { name: "Draw with credit" })
  await draw.click()
  await expect(page.getByRole("alert")).toContainText("That did not work")
  await draw.click()
  await expect(page.getByRole("button", { name: /^Use picture/ })).toHaveCount(3)
  expect(orders).toHaveLength(3)
  expect(orders[2]!.operation).not.toBe(orders[0]!.operation)
})

test("a picture the cloud is still drawing is waited for, not called failed", async ({ page }) => {
  const orders: { prompt: string; operation: string }[] = []
  await priced(page)
  await page.route("**/api/experimental/rhobear/picture", (route) => {
    orders.push(route.request().postDataJSON())

    if (orders.length === 1)
      return route.fulfill({ status: 503, json: { message: "operation_in_progress", service: "rhobear" } })

    return route.fulfill({ json: { pictures: Array(3).fill(`data:image/png;base64,${PIXEL}`) } })
  })
  await page.goto("/")
  await openAgents(page)
  await page.getByRole("button", { name: "Change picture" }).click()
  await page.getByLabel("What should the picture show?").fill("a bear in a shop apron")
  await page.getByRole("button", { name: "Draw with credit" }).click()
  await expect(page.getByRole("button", { name: /^Use picture/ })).toHaveCount(3, { timeout: 20_000 })
  await expect(page.getByRole("alert")).toHaveCount(0)
  expect(orders).toHaveLength(2)
  expect(orders[1]).toEqual(orders[0])
})

// Two people, one computer: the second sees nothing of what the first one ordered, and the first finds it again.
test("another account sees neither the words, the pictures nor the lost order of the one before", async ({ page }) => {
  const orders: { prompt: string; operation: string }[] = []
  const login = { id: "cred_first" }
  const workspace = await priced(page, login)
  await page.route("**/api/experimental/rhobear/picture", (route) => {
    orders.push(route.request().postDataJSON())

    if (orders.length === 2) return route.fulfill({ status: 503, json: { message: "timed out", service: "rhobear" } })

    return route.fulfill({ json: { pictures: Array(3).fill(`data:image/png;base64,${PIXEL}`) } })
  })
  await page.goto("/")
  await openAgents(page)
  const open = page.getByRole("button", { name: "Change picture" })
  const words = page.getByLabel("What should the picture show?")
  const draw = page.getByRole("button", { name: "Draw with credit" })
  const drawn = page.getByRole("button", { name: /^Use picture/ })
  const signIn = async (id: string) => {
    // A tap beside the sheet.
    await page.locator(".or-over").click({ position: { x: 4, y: 4 } })
    await expect(words).toHaveCount(0)
    login.id = id
    const read = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/integration")
    await workspace.push([
      {
        id: `evt_${id}_${Date.now()}`,
        created: Date.now(),
        type: "integration.updated",
        location: { directory: workspace.directory },
        data: {},
      },
    ])
    await read
    await page.waitForTimeout(500)
    await open.click()
  }

  await open.click()
  await words.fill("a bear in a shop apron")
  await draw.click()
  await expect(drawn).toHaveCount(3)
  await words.fill("a fox with a lamp")
  await draw.click()
  await expect(page.getByRole("alert")).toContainText("That did not work")

  await signIn("cred_second")
  await expect(words).toHaveValue("")
  await expect(drawn).toHaveCount(0)
  await expect(page.getByRole("alert")).toHaveCount(0)
  // The same words by chance: an order of their own, not the first one's.
  await words.fill("a fox with a lamp")
  await draw.click()
  await expect(drawn).toHaveCount(3)
  expect(orders).toHaveLength(3)
  expect(orders[2]!.operation).not.toBe(orders[1]!.operation)

  await signIn("cred_first")
  await expect(words).toHaveValue("a fox with a lamp")
  await draw.click()
  await expect.poll(() => orders.length).toBe(4)
  expect(orders[3]).toEqual(orders[1])
})

const priced = async (page: Page, login = { id: "cred_e2e_rhobear" }) => {
  const workspace = await mockWorkspace(page, {
    name: "Faces",
    integrations: () => [
      {
        id: "rhobear",
        name: "RHOBEAR",
        methods: [{ type: "oauth", id: "email", label: "Email me a sign-in link" }],
        connections: [{ type: "credential", id: login.id, method: "oauth", label: "E2E" }],
      },
    ],
  })
  await page.route("https://api.rhobear.ai/v1/models/prices*", (route) =>
    route.fulfill({
      json: {
        models: [
          {
            id: "image-default",
            name: "Imagine",
            maker: "RHOBEAR",
            inputPerM: null,
            outputPerM: null,
            unitPrice: 0.026,
            unit: "request",
          },
        ],
      },
    }),
  )

  return workspace
}

// The place opens over a chat that has finished loading; a click before that is undone by the load.
async function openAgents(page: Page) {
  await expect(page.getByText("Rho is ready.")).toBeVisible({ timeout: 200_000 })
  await openPlace(page, "Agents")
  await expect(page.getByRole("heading", { name: "Make an agent of your own" })).toBeVisible({ timeout: 90_000 })
}

/** A wide picture, so the circle has to cut it square. */
const wide = (page: Page) =>
  page.evaluate(() => {
    const canvas = document.createElement("canvas")
    canvas.width = 600
    canvas.height = 300
    const context = canvas.getContext("2d")!
    context.fillStyle = "#2a7"
    context.fillRect(0, 0, 600, 300)
    context.fillStyle = "#fd3"
    context.arc(300, 150, 120, 0, Math.PI * 2)
    context.fill()

    return canvas.toDataURL("image/png").split(",")[1]!
  })
