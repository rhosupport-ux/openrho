import { expect, test, type Page } from "@playwright/test"
import { Schema } from "effect"
import { sessionHref } from "../utils/app"
import { MockServiceUnavailable } from "../utils/mock-api"
import { mockWorkspace } from "../utils/workspace"
import { openPlace } from "../utils/openrho-frame"

// A model its provider's list does not have is added by its name: from the list of models, where a person looks for
// it, and from the provider's page.

const chat = { id: "ses_named_model", title: "Plan the release", created: 1700000000000 }

const NAME = "maker/new-model:free"

const HIDDEN = "No allowed providers are available for the selected model."

// The engine's own two refusals, as it words them on the wire.
const ModelNotFound = Schema.TaggedStruct("ModelNotFoundError", {
  providerID: Schema.String,
  modelID: Schema.String,
  message: Schema.String,
})

const ProviderRefused = Schema.TaggedStruct("ProviderRequestError", {
  providerID: Schema.String,
  reason: Schema.String,
  message: Schema.String,
  status: Schema.Number,
})

const model = (id: string) => ({ id, name: id, cost: { input: 1, output: 2 } })

/** The engine as far as a name goes: what is written into the settings is in the next list it gives. */
async function start(page: Page, input: { refuses?: string; late?: number; unknown?: string } = {}) {
  const added: string[] = []
  const patches: unknown[] = []
  const tried: string[] = []
  const asked: string[] = []
  const entries: unknown[] = []

  await mockWorkspace(page, {
    name: "NamedModel",
    sessions: [chat],
    configEntries: entries,
    integrations: () => [
      {
        id: "openrouter",
        name: "OpenRouter",
        methods: [],
        connections: [{ type: "env", name: "OPENROUTER_API_KEY" }],
      },
    ],
    provider: () => ({
      all: [
        {
          id: "openrouter",
          name: "OpenRouter",
          models: Object.fromEntries(["maker/listed", ...added].map((id) => [id, model(id)])),
        },
      ],
      connected: ["openrouter"],
      default: { providerID: "openrouter", modelID: "maker/listed" },
    }),
  })

  // Registered after the mock engine, so these answer first.
  await page.route("**/api/experimental/config*", (route) => {
    if (route.request().method() !== "PATCH") return route.fallback()
    const patch = route.request().postDataJSON()
    patches.push(patch)

    const named = patch.providers?.openrouter

    if (named?.listed) added.push(named.model)

    if (named && !named.listed) added.splice(added.indexOf(named.model), 1)
    entries.splice(0, entries.length, {
      type: "document",
      path: "/me/openrho.jsonc",
      writable: true,
      info: { providers: { openrouter: { models: Object.fromEntries(added.map((id) => [id, {}])) } } },
    })

    return route.fulfill({ status: 204 })
  })
  await page.route("**/api/experimental/generate/text*", (route) => {
    const sent = route.request().postDataJSON().model
    tried.push(sent.id)

    // The trial runs on the engine's own settings folder, which may not have read the name yet.
    if (tried.length <= (input.late ?? 0))
      return route.fulfill({
        status: 404,
        json: ModelNotFound.make({
          providerID: sent.providerID,
          modelID: sent.id,
          message: `Model not found: ${sent.providerID}/${sent.id}`,
        }),
      })

    if (input.unknown)
      return route.fulfill({
        status: 502,
        json: ProviderRefused.make({
          providerID: sent.providerID,
          reason: "invalid_request",
          message: input.unknown,
          status: 400,
        }),
      })

    return input.refuses
      ? route.fulfill({
          status: 503,
          json: new MockServiceUnavailable({ message: input.refuses }),
        })
      : route.fulfill({ json: { data: { text: "OK" } } })
  })
  await page.route("**/api/experimental/provider/models-again/*", (route) => {
    asked.push(new URL(route.request().url()).pathname)

    return route.fulfill({ status: 204 })
  })
  await page.goto(sessionHref(chat.id))

  return { patches, tried, asked }
}

const write = (listed: boolean) => ({ providers: { openrouter: { model: NAME, listed } } })

const search = async (page: Page, words: string) => {
  await page.locator(".or-pill-model").click()
  await page.getByRole("searchbox", { name: "Find a model" }).fill(words)
}

test("a name the search does not find is used anyway, right there", async ({ page }) => {
  const seen = await start(page)
  await search(page, NAME)
  await expect(page.getByText("No model goes by that.", { exact: true })).toBeVisible()
  await page.screenshot({ path: test.info().outputPath("picker-nothing-found.png") })
  await page.getByRole("menuitem", { name: /Use it anyway/ }).click()

  await expect(page.locator(".or-pill-model")).toContainText(NAME)
  expect(seen.patches).toEqual([write(true)])
  expect(seen.tried).toEqual([NAME])
})

test("a name the engine has not read yet is tried again, not refused", async ({ page }) => {
  const seen = await start(page, { late: 2 })
  await search(page, NAME)
  await page.getByRole("menuitem", { name: /Use it anyway/ }).click()

  await expect(page.locator(".or-pill-model")).toContainText(NAME)
  expect(seen.patches).toEqual([write(true)])
  expect(seen.tried).toEqual([NAME, NAME, NAME])
})

test("a name the provider refuses is taken out again, with its words and the setting they name", async ({ page }) => {
  const seen = await start(page, { refuses: HIDDEN })
  await search(page, NAME)
  await page.getByRole("menuitem", { name: /Use it anyway/ }).click()

  await expect(page.getByText(HIDDEN)).toBeVisible()
  await expect(page.getByText("OpenRouter hides this model because of a setting in your account.")).toBeVisible()
  await expect(page.getByRole("button", { name: "Open that setting" })).toBeVisible()
  await page.screenshot({ path: test.info().outputPath("picker-refused.png") })
  expect(seen.patches).toEqual([write(true), write(false)])
})

test("a refusal that names no setting says only what the provider said", async ({ page }) => {
  await start(page, { refuses: "no such model" })
  await search(page, NAME)
  await page.getByRole("menuitem", { name: /Use it anyway/ }).click()

  await expect(page.getByText("no such model")).toBeVisible()
  await expect(page.getByRole("button", { name: "Open that setting" })).toHaveCount(0)
})

test("a name the provider does not know is answered with the provider's own words", async ({ page }) => {
  await start(page, { unknown: `${NAME} is not a valid model ID` })
  await search(page, NAME)
  await page.getByRole("menuitem", { name: /Use it anyway/ }).click()

  await expect(page.getByRole("alert")).toContainText(`${NAME} is not a valid model ID`)
})

test("an endpoint of one's own is added from the list of models too", async ({ page }) => {
  await start(page)
  await page.locator(".or-pill-model").click()
  await page.getByRole("menuitem", { name: "Add your own endpoint" }).click()
  await expect(page.getByRole("heading", { name: "Add your own endpoint" })).toBeVisible()
})

test("a provider's page adds a model by its name, takes it out, and asks for the list again", async ({ page }) => {
  const seen = await start(page)
  await openPlace(page, "API keys")
  const panel = page.locator('[data-component="openrho-panel"]')
  await panel.getByText("OpenRouter", { exact: true }).click()
  await panel.getByRole("textbox", { name: "Add a model by its name" }).fill(NAME)
  await panel.getByRole("button", { name: "Add", exact: true }).click()

  await expect(panel.getByText("Added by its name")).toBeVisible()
  await page.screenshot({ path: test.info().outputPath("provider-added.png") })
  await panel.getByRole("button", { name: "Ask again" }).click()
  await expect(panel.getByText("Asked. The list updates by itself.")).toBeVisible()
  expect(seen.asked).toEqual(["/api/experimental/provider/models-again/openrouter"])

  await panel.getByRole("button", { name: "Take out" }).click()
  await expect(panel.getByText("Added by its name")).toHaveCount(0)
  expect(seen.patches).toEqual([write(true), write(false)])
})
