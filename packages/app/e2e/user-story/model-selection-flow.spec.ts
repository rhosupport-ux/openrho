import { ALL_CHATS } from "../../src/openrho/home-start"
import { expect, test } from "@playwright/test"
import { project, provider, sessionHref } from "../utils/app"
import { mockOpenRhoServer } from "../utils/mock-server"
import { expectAppVisible } from "../utils/waits"
import { openSession } from "../utils/workspace"
import { openChatAt } from "../utils/openrho-frame"

const directory = "C:/OpenRho/NewProject"

test("creates a session in a new project and selects its model", async ({ page }) => {
  // An empty draft must remain usable when the file viewer is unavailable.
  await page.route(/(?:\/_assets\/file-(?!icon-)[^/]+\.js|\/session-ui\/src\/components\/file\.tsx)(?:\?|$)/, (route) =>
    route.abort(),
  )
  const created = project({ id: "proj_model_selection_flow", directory, name: "NewProject" })
  // The server knows no project until the user adds this one.
  const projects: unknown[] = []
  await mockOpenRhoServer(page, {
    directory,
    // The folder picker starts in the project.
    home: "",
    project: created,
    projects: () => projects,
    // The picker answers with the platform's separators; the server resolves them to its own.
    onLocationGet: (requested) => {
      if (requested.replaceAll("\\", "/") === directory && !projects.includes(created)) projects.push(created)
    },
    provider: () => ({
      all: [
        {
          id: "opencode",
          name: "OpenRho",
          models: {
            "free-model": {
              id: "free-model",
              name: "Free Model",
              cost: { input: 0, output: 0 },
              limit: { context: 200_000 },
            },
          },
        },
        {
          id: "opencode-go",
          name: "Upstream Go",
          models: {
            "go-model-1": {
              id: "go-model-1",
              name: "Go Model 1",
              cost: { input: 1, output: 1 },
              limit: { context: 200_000 },
            },
          },
        },
      ],
      connected: ["opencode", "opencode-go"],
      default: { providerID: "opencode", modelID: "free-model" },
    }),
    sessions: [],
    pageMessages: () => ({ items: [] }),
    // Listings are requested by absolute path and returned relative to the stable Location.
    fileList: (path) => (path === "C:/OpenRho" ? [{ path: "./", type: "directory", ignored: false }] : []),
  })
  await page.addInitScript(() => {
    localStorage.setItem(
      "openrho.global.dat:model",
      JSON.stringify({
        user: [
          { providerID: "opencode", modelID: "free-model", visibility: "show" },
          { providerID: "opencode-go", modelID: "go-model-1", visibility: "show" },
        ],
        recent: [{ providerID: "opencode-go", modelID: "go-model-1" }],
        variant: {},
      }),
    )
  })

  await page.goto(ALL_CHATS)
  const addProject = page.locator('[data-action="home-add-project-row"]')
  await expectAppVisible(addProject)
  await addProject.click()
  const picker = page.getByRole("dialog", { name: "Open project", exact: true })
  await expect(picker.getByRole("combobox")).toHaveValue("")

  const listing = page.waitForRequest((request) => {
    const url = new URL(request.url())

    return url.pathname === "/api/fs/list" && url.searchParams.get("path") === "C:/OpenRho"
  })

  await picker
    .getByRole("navigation", { name: "Folder path", exact: true })
    .getByRole("button", { name: "OpenRho", exact: true })
    .click()
  expect(new URL((await listing).url()).searchParams.get("location[directory]")).toBe(directory)
  const directoryItem = picker.getByRole("treeitem", { name: "NewProject", exact: true })
  await expect(directoryItem).toBeVisible()
  await directoryItem.click()
  await expect(directoryItem).toHaveAttribute("aria-selected", "true")
  const selectFolder = picker.getByRole("button", { name: "Select folder", exact: true })
  await expect(selectFolder).toBeEnabled()
  await selectFolder.click()
  await expect(picker).toBeHidden()

  await page.locator('[data-action="home-new-session"]').click()
  await expectAppVisible(page.locator('[data-component="composer"]'))

  const modelControl = page.locator('[data-pop="model"] .or-pill-name')
  await expect(modelControl).toContainText("Go Model 1")
  await modelControl.click()
  await page.getByRole("menuitemradio", { name: /Free Model/ }).click()
  await expect(modelControl).toContainText("Free Model")

  await modelControl.click()
  await page.getByRole("menuitemradio", { name: /Go Model 1/ }).click()

  await expect(modelControl).toContainText("Go Model 1")
})

test("restores each existing session's model and variant when switching tabs", async ({ page }) => {
  const sessions = ["A", "B"].map((name) => ({
    id: `ses_model_${name}`,
    title: `Model ${name}`,
    model: { id: `model-${name}`, providerID: "opencode", variant: "balanced" },
  }))

  await openSession(page, {
    name: "ModelSelection",
    sessions,
    provider: provider(
      ...sessions.map((session) => ({
        id: session.model.id,
        name: session.title,
        variants: { balanced: {}, high: {} },
      })),
    ),
  })

  const hrefA = sessionHref(sessions[0]!.id)
  const hrefB = sessionHref(sessions[1]!.id)
  const composer = page.locator('[data-component="composer"]')
  const modelControl = composer.locator('[data-pop="model"] .or-pill-name')
  const variant = composer.locator('[data-pop="think"]')
  await expect(modelControl).toHaveText("Model A")
  await expect(variant).toHaveText(/^balanced$/i)
  await variant.click()
  await page.getByRole("menuitemradio", { name: "High" }).click()
  await expect(variant).toHaveText("High")

  await openChatAt(page, hrefB)
  await expect(page).toHaveURL(hrefB)
  await expect(modelControl).toHaveText("Model B")
  await expect(variant).toHaveText(/^balanced$/i)
  await variant.click()
  await page.getByRole("menuitemradio", { name: "High" }).click()
  await expect(variant).toHaveText("High")

  // A new draft, from OpenRho's sidebar, starts from the current session's non-default model and chosen variant.
  await page.getByRole("button", { name: "New chat", exact: true }).click()
  await expect(page).toHaveURL(/\/new-session\?draftId=/)
  await expect(modelControl).toHaveText("Model B")
  await expect(variant).toHaveText("High")

  await openChatAt(page, hrefA)
  await expect(page).toHaveURL(hrefA)
  await expect(modelControl).toHaveText("Model A")
  await expect(variant).toHaveText("High")
})

test("keeps a variant picked in another directory's session with that session across a reload", async ({ page }) => {
  // The session view stays mounted while its tabs switch between sessions in different directories.
  const sessions = [
    { name: "Home", directory: "C:/OpenRho/ModelHome" },
    { name: "Away", directory: "C:/OpenRho/ModelAway" },
  ].map((item) => ({
    id: `ses_model_${item.name.toLowerCase()}`,
    title: `${item.name} session`,
    directory: item.directory,
    model: { id: `model-${item.name.toLowerCase()}`, providerID: "opencode", variant: "balanced" },
  }))

  await openSession(page, {
    name: "ModelHome",
    sessions,
    provider: provider(
      ...sessions.map((session) => ({
        id: session.model.id,
        name: session.title,
        variants: { balanced: {}, high: {} },
      })),
    ),
  })

  const [home, away] = sessions.map((session) => sessionHref(session.id))
  const composer = page.locator('[data-component="composer"]')
  const modelControl = composer.locator('[data-pop="model"] .or-pill-name')
  const variant = composer.locator('[data-pop="think"]')
  await expect(modelControl).toHaveText("Home session")
  await openChatAt(page, away)
  await expect(page).toHaveURL(away!)
  await expect(modelControl).toHaveText("Away session")
  await expect(variant).toHaveText(/^balanced$/i)
  await variant.click()
  await page.getByRole("menuitemradio", { name: "High" }).click()
  await expect(variant).toHaveText("High")

  await page.reload()
  await expect(modelControl).toHaveText("Away session")
  await expect(variant).toHaveText("High")

  await openChatAt(page, home)
  await expect(page).toHaveURL(home!)
  await expect(modelControl).toHaveText("Home session")
  await expect(variant).toHaveText(/^balanced$/i)
})
