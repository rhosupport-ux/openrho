import { expect, test, type Locator, type Page } from "@playwright/test"
import { NO_PROVIDER, SERVER, T0, expectPath, holdRoute, pageMessagesFrom, provider, sessionHref } from "../utils/app"
import { mockWorkspace, openDraft, openSession } from "../utils/workspace"
import { mockPluginsActivating, type MockServerConfig } from "../utils/mock-server"
import { openChatAt, skipWhatTheFrameReplaces } from "../utils/openrho-frame"

skipWhatTheFrameReplaces()

test.use({ permissions: ["clipboard-read", "clipboard-write"] })

test("the composer shows its caret, never a focus ring, however focus arrives", async ({ page }) => {
  const view = await openSession(page, { name: "ComposerKeyboardFocus" })

  const frame = page.locator('[data-component="composer"]').filter({ has: view.editor })

  await expect(view.editor).toBeFocused()
  await expect(frame).toHaveCSS("outline-style", "none")

  await page.keyboard.press("Shift+Tab")
  await expect(view.editor).not.toBeFocused()
  await page.keyboard.press("Tab")
  await expect(view.editor).toBeFocused()
  await expect(frame).toHaveCSS("outline-style", "none")
  await expect(view.editor).toHaveCSS("outline-style", "none")

  const modifier = await page.evaluate(() => (/Mac/i.test(navigator.platform) ? "Meta" : "Control"))

  const dialog = page.getByRole("dialog")

  await page.keyboard.press(`${modifier}+Shift+p`)
  await expect(dialog.getByRole("combobox")).toBeFocused()
  await page.keyboard.press("Escape")
  await expect(view.editor).toBeFocused()
  await expect(frame).toHaveCSS("outline-style", "none")

  await view.editor.click()
  await expect(view.editor).toBeFocused()
  await expect(frame).toHaveCSS("outline-style", "none")
  await page.keyboard.type("Still quiet")
  await expect(frame).toHaveCSS("outline-style", "none")
  await page.keyboard.press(`${modifier}+Shift+p`)
  await expect(dialog.getByRole("combobox")).toBeFocused()
  await page.mouse.click(20, 200)
  await expect(dialog).toBeHidden()
  await expect(view.editor).toBeFocused()
  await expect(frame).toHaveCSS("outline-style", "none")
})

test("mention a session by title, send its stable token, and open its own tab", async ({ page }) => {
  const target = "ses_0123456789abcdefghijklmnop"
  const prompts: Parameters<NonNullable<MockServerConfig["onPrompt"]>>[0]["body"][] = []

  const view = await openSession(page, {
    name: "SessionMentions",
    findFiles: () => [],
    sessions: [
      { id: "ses_mentions_source", title: "Review the plan" },
      { id: target, title: "Auth middleware" },
      { id: "ses_0123456789authtokensabcdef", title: "Auth tokens" },
      { id: "ses_0123456789authreviewabcdef", title: "Auth review" },
      { id: "ses_0123456789authloggingabcde", title: "Auth logging" },
      { id: "ses_0123456789authsessionsabcd", title: "Auth sessions" },
      { id: "ses_0123456789authscopesabcdef", title: "Auth scopes" },
    ],
    seed: { tabs: ["ses_mentions_source"] },
    onPrompt: (input) => void prompts.push(input.body),
  })

  const suggestions = page.locator('[data-component="composer-suggestions"]')

  await view.editor.fill("Compare with @Auth")
  await expect(suggestions.locator('[data-suggestion-id^="session:"]')).toHaveCount(5)
  await view.editor.pressSequentially(" mid")
  await suggestions.getByRole("option", { name: /Auth middleware/ }).click()
  await expect(view.editor.locator('[data-mention="session"]')).toHaveText("@Auth middleware")
  // The mention's context menu copies the ID it stands for; the rest of the editor keeps the native menu.
  await view.editor.locator('[data-mention="session"]').click({ button: "right" })
  await page.getByRole("menuitem", { name: "Copy Chat ID", exact: true }).click()
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(target)
  await expect(page.getByRole("menu")).toHaveCount(0)
  await view.editor.press("End")
  await view.editor.press("Enter")
  await expect.poll(() => prompts.length).toBe(1)
  expect(prompts[0]?.text).toBe(`Compare with @session:${target} `)
  const message = page.locator('[data-timeline-row="UserMessage"]')
  const chip = message.getByRole("button", { name: "@Auth middleware", exact: true })
  await expect(chip).toBeVisible()
  await chip.click()
  await expect(page).toHaveURL(new RegExp(`${target}$`))
  await expect(page.locator("[data-titlebar-tab-link]").filter({ hasText: "Review the plan" })).toHaveCount(1)
  await expect(page.locator('[data-titlebar-tab-slot][data-active="true"]')).toContainText("Auth middleware")
})

test("a bare @ lists sessions, and a multi-word title matches while file search is slow", async ({ page }) => {
  const target = "ses_0123456789orchardsconsolex"
  const prompts: Parameters<NonNullable<MockServerConfig["onPrompt"]>>[0]["body"][] = []

  const view = await openSession(page, {
    name: "SessionMentionSearch",
    findFiles: () => [],
    sessions: [
      { id: "ses_mention_search_source", title: "Review the plan" },
      { id: "ses_0123456789homesessionabcde", title: "HOME" },
      { id: target, title: "OPENRHO CONSOLE" },
      { id: "ses_0123456789backhomeabcdefgh", title: "Back home", created: T0 + 2 },
      {
        id: "ses_0123456789otherprojecthome",
        title: "HOME elsewhere",
        projectID: "proj_other",
        directory: "C:/OpenRho/Other",
        created: T0 + 3,
      },
    ],
    seed: { tabs: ["ses_mention_search_source"] },
    onPrompt: (input) => void prompts.push(input.body),
  })

  const suggestions = page.locator('[data-component="composer-suggestions"]')
  const files = await holdRoute(page, (url) => url.pathname === "/api/fs/find")

  // A bare @ offers only this project's sessions.
  await view.editor.pressSequentially("Compare with @")
  await expect(suggestions.getByRole("option", { name: /HOME/ })).toBeVisible()
  await expect(suggestions.getByRole("option", { name: /OPENRHO CONSOLE/ })).toBeVisible()
  await expect(suggestions.getByRole("option", { name: /HOME elsewhere/ })).toHaveCount(0)

  // Typed matches rank this project first, then the exact title, a title start and a later word, ahead of recency.
  await view.editor.pressSequentially("home")
  await expect(suggestions.locator('[data-suggestion-id^="session:"]')).toContainText([
    /HOME(?! elsewhere)/,
    "Back home",
    "HOME elsewhere",
  ])
  await view.editor.press("Backspace")
  await view.editor.press("Backspace")
  await view.editor.press("Backspace")
  await view.editor.press("Backspace")

  await view.editor.pressSequentially("open")
  await files.arrived
  await view.editor.pressSequentially(" con")
  await expect(suggestions.getByRole("option", { name: /HOME/ })).toHaveCount(0)
  await expect(suggestions.locator("[data-suggestion-id][data-active]")).toContainText("OPENRHO CONSOLE")
  await view.editor.press("Enter")
  await expect(view.editor.locator('[data-mention="session"]')).toHaveText("@OPENRHO CONSOLE")
  files.release()

  // Prose after a completed mention neither reopens the popover nor lets it take Enter.
  await view.editor.pressSequentially("on code")
  await expect(suggestions).toBeHidden()
  await view.editor.press("Enter")
  await expect.poll(() => prompts.length).toBe(1)
  expect(prompts[0]?.text).toBe(`Compare with @session:${target} on code`)

  // A space after a full title ends a typed mention, so the rest stays prose.
  await view.editor.pressSequentially("@home")
  await expect(suggestions.getByRole("option", { name: /^HOME SessionMentionSearch$/ })).toBeVisible()
  await view.editor.pressSequentially(" now")
  await expect(suggestions).toBeHidden()
  await view.editor.press("Enter")
  await expect.poll(() => prompts.length).toBe(2)
  expect(prompts[1]?.text).toBe("@home now")
})

test("closing the @ menu aborts its session search", async ({ page }) => {
  const view = await openSession(page, {
    name: "SessionMentionAbort",
    findFiles: () => [],
    sessions: [{ id: "ses_mention_abort_source", title: "Review the plan" }],
    seed: { tabs: ["ses_mention_abort_source"] },
  })

  const suggestions = page.locator('[data-component="composer-suggestions"]')
  const search = await holdRoute(page, /\/api\/session\?.*search=auth(&|$)/)

  try {
    await view.editor.pressSequentially("@auth")
    const request = await search.arrived

    const failed = page.waitForEvent("requestfailed", {
      predicate: (candidate) => candidate === request,
      timeout: 10_000,
    })

    await view.editor.press("Escape")
    await expect(suggestions).toBeHidden()
    expect((await failed).failure()?.errorText).toBe("net::ERR_ABORTED")
  } finally {
    search.release()
  }
})

test("ChatGPT's usage limit opens the ChatGPT usage dialog", async ({ page }) => {
  await page.clock.setFixedTime(T0)
  const sessionID = "ses_chatgpt_limit"
  const model = { id: "gpt-5.5", providerID: "openai" }

  const view = await openSession(page, {
    name: "ChatGPTLimit",
    sessions: [{ id: sessionID, agent: "build", model }],
    onFileWrite: () => undefined,
    pageMessages: () => ({
      items: [
        { id: "msg_chatgpt_user", type: "user", text: "Refactor the parser", time: { created: T0 } },
        {
          id: "msg_chatgpt_assistant",
          type: "assistant",
          agent: "build",
          model,
          content: [],
          time: { created: T0 + 1 },
        },
      ],
    }),
  })

  await expect(page.getByText("Refactor the parser", { exact: true })).toBeVisible()

  await view.push([
    {
      id: "evt_chatgpt_limit_1",
      created: T0 + 2,
      type: "session.step.failed",
      location: { directory: view.directory },
      durable: { aggregateID: sessionID, seq: 1, version: 1 },
      data: {
        sessionID,
        assistantMessageID: "msg_chatgpt_assistant",
        error: {
          type: "provider.chatgpt-limit",
          message: "ChatGPT usage limit reached. Check ChatGPT Settings → Usage for details.",
          status: 429,
        },
      },
    },
  ])

  await expect(page.getByRole("dialog", { name: "ChatGPT usage limit reached" })).toBeVisible()
})

test("a catalog refresh cannot replace an existing session's model", async ({ page }) => {
  const alpha = { id: "alpha", name: "Alpha", variants: { low: {}, high: {} } }
  const beta = { id: "beta", name: "Beta" }
  const catalog = { current: provider(alpha, beta) }
  const switches: unknown[] = []
  const prompts: unknown[] = []
  const sessionID = "ses_catalog_selection"
  page.on("request", (request) => {
    if (request.method() === "POST" && new URL(request.url()).pathname === `/api/session/${sessionID}/model`)
      switches.push(request.postDataJSON())
  })

  const view = await openSession(page, {
    name: "CatalogSelection",
    sessions: [{ id: sessionID, agent: "build", model: { id: "alpha", providerID: "opencode", variant: "high" } }],
    provider: () => catalog.current,
    onPrompt: (input) => void prompts.push(input.body),
    seed: { storage: { "openrho.global.dat:model": { recent: [{ providerID: "opencode", modelID: "beta" }] } } },
  })

  const control = modelPill(page)
  await expect(control).toHaveText("Alpha")
  await view.editor.fill("Keep my selected model")

  catalog.current = provider(beta)
  await view.push([
    {
      id: "evt_catalog_missing",
      created: T0 + 1,
      type: "model.updated",
      location: { directory: view.directory },
      data: {},
    },
  ])
  await expect(control).toHaveText("alpha (unavailable)")
  await view.editor.press("Enter")
  await expect(
    page.getByText("alpha is not here any more. Pick another model, and your message goes by itself."),
  ).toBeVisible()
  await expect(view.editor).toHaveText("Keep my selected model")
  expect(switches).toEqual([])
  expect(prompts).toEqual([])

  catalog.current = provider(alpha, beta)
  await view.push([
    {
      id: "evt_catalog_restored",
      created: T0 + 2,
      type: "model.updated",
      location: { directory: view.directory },
      data: {},
    },
  ])
  await expect(control).toHaveText("Alpha")
  await expect(page.locator('[data-pop="think"]')).toHaveText("High")
  // The held message goes by itself, once, now that its model is back.
  await expect.poll(() => prompts.length).toBe(1)
  // The session already runs Alpha high, so the send has no switch to make.
  expect(switches).toEqual([])

  catalog.current = provider(beta)
  await view.push([
    {
      id: "evt_catalog_removed",
      created: T0 + 3,
      type: "model.updated",
      location: { directory: view.directory },
      data: {},
    },
  ])
  await expect(control).toHaveText("alpha (unavailable)")
  await control.click()
  await modelMenu(page).getByRole("menuitemradio", { name: /^Beta/ }).click()
  await expect(control).toHaveText("Beta")
  await view.editor.fill("Use the replacement I chose")
  await view.editor.press("Enter")
  await expect.poll(() => prompts.length).toBe(2)
  expect(switches).toEqual([{ model: { id: "beta", providerID: "opencode" } }])
})

test("an existing session's model never shows a fallback while its agent loads", async ({ page }) => {
  const sessionID = "ses_agent_pending"
  await mockWorkspace(page, {
    name: "AgentPending",
    sessions: [{ id: sessionID, agent: "build", model: { id: "alpha", providerID: "opencode" } }],
    provider: provider({ id: "alpha", name: "Alpha" }, { id: "beta", name: "Beta" }),
    seed: { storage: { "openrho.global.dat:model": { recent: [{ providerID: "opencode", modelID: "beta" }] } } },
  })
  const agents = Promise.withResolvers<void>()
  await page.route(/\/api\/agent(\?|$)/, async (route) => {
    await agents.promise
    await route.fallback()
  })

  // Every chip text painted from the first frame, so a fallback shown for even one frame fails the test.
  await page.addInitScript(() => {
    const seen = new Set<string>()
    window.__chipTexts = seen

    const tick = () => {
      const text = document.querySelector('[data-pop="model"] .or-pill-name')?.textContent

      if (text) seen.add(text)
      requestAnimationFrame(tick)
    }

    requestAnimationFrame(tick)
  })

  const catalog = ["/api/model", "/api/provider", "/api/config"].map((path) =>
    page.waitForResponse((response) => new URL(response.url()).pathname === path),
  )

  const agentRequested = page.waitForRequest((request) => new URL(request.url()).pathname === "/api/agent")
  await page.goto(sessionHref(sessionID))
  await Promise.all(catalog)
  await expect(page.locator('[data-component="composer-editor"]')).toBeEditable()

  const control = modelPill(page)
  // The recent model must not stand in for the session's model while its agent is unresolved. The chip may stay
  // hidden or name the session's own model, which the loaded selection then keeps.
  await agentRequested
  const agentLoaded = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/agent")
  agents.resolve()
  await agentLoaded
  await expect(control).toHaveText("Alpha")
  expect(await page.evaluate(() => [...(window.__chipTexts ?? [])])).toEqual(["Alpha"])
})

test("a send pressed while the Location's plugins activate waits, Esc cancels it, and it sends once catalogs load", async ({
  page,
}) => {
  const sessionID = "ses_plugins_booting"
  const prompts: Parameters<NonNullable<MockServerConfig["onPrompt"]>>[0]["body"][] = []
  await mockWorkspace(page, {
    name: "PluginsBooting",
    sessions: [{ id: sessionID, agent: "build", model: { id: "alpha", providerID: "opencode" } }],
    provider: provider({ id: "alpha", name: "Alpha" }),
    onPrompt: (input) => void prompts.push(input.body),
  })
  // The server answers the catalogs once plugins activate, and the model list gives up first with a 503.
  await mockPluginsActivating(page)
  const held = await holdRoute(page, /\/api\/(agent|provider|model)(\?|$)/)
  const toast = page.getByText("Select an agent and model")
  const submit = page.locator('[data-action="composer-submit"]')

  try {
    await page.goto(sessionHref(sessionID))
    const editor = page.locator('[data-component="composer-editor"]')
    await expect(editor).toBeEditable()
    await held.arrived
    await editor.fill("ship it")
    await editor.press("Enter")
    await expect(submit).toHaveAttribute("aria-busy", "true")
    // Esc cancels the held send and keeps the prompt for the next press.
    await editor.press("Escape")
    await expect(submit).not.toHaveAttribute("aria-busy", "true")
    await expect(editor).toHaveText("ship it")
    await editor.press("Enter")
    await expect(submit).toHaveAttribute("aria-busy", "true")
    await expect(toast).toHaveCount(0)
    expect(prompts).toEqual([])

    held.release()
    await expect.poll(() => prompts.length).toBe(1)
    expect(prompts[0]).toMatchObject({ text: "ship it" })
    await expect(editor).toHaveText("")
    await expect(submit).not.toHaveAttribute("aria-busy", "true")
    await expect(toast).toHaveCount(0)
  } finally {
    held.release()
  }
})

test("an opened session in another Location names its model from a loaded catalog before its agents load", async ({
  page,
}) => {
  const other = "C:/OpenRho/WarmOther"
  await mockWorkspace(page, {
    name: "WarmOpen",
    sessions: [
      { id: "ses_warm_here", title: "Here", agent: "build", model: { id: "alpha", providerID: "opencode" } },
      {
        id: "ses_warm_there",
        title: "There",
        directory: other,
        location: { directory: other },
        agent: "build",
        model: { id: "beta", providerID: "opencode", variant: "high" },
      },
    ],
    provider: provider(
      { id: "alpha", name: "Alpha" },
      { id: "beta", name: "Beta (latest)", variants: { low: {}, high: {} } },
    ),
    seed: { settings: { appearance: { tabLayout: "vertical" } } },
  })

  const control = modelPill(page)
  await page.goto(sessionHref("ses_warm_here"))
  await expect(control).toHaveText("Alpha")

  const held = await holdRoute(
    page,
    (url) =>
      ["/api/agent", "/api/config"].includes(url.pathname) && url.searchParams.get("location[directory]") === other,
  )

  try {
    await openChatAt(page, sessionHref("ses_warm_there", SERVER))
    await held.arrived
    await expect(control).toHaveText("Beta")
    const painted = await control.elementHandle()

    const loaded = ["/api/agent", "/api/config"].map((path) =>
      page.waitForResponse((response) => {
        const url = new URL(response.url())

        return url.pathname === path && url.searchParams.get("location[directory]") === other
      }),
    )

    held.release()
    await Promise.all(loaded)
    await control.click()
    await expect(modelMenu(page)).toBeVisible()
    await expect(page.locator('[data-pop="think"]')).toHaveText("High")
    // The loaded selection keeps the same chip instead of replacing it.
    await expect(control).toHaveText("Beta")
    expect(await painted?.evaluate((element) => element.isConnected)).toBe(true)
  } finally {
    held.release()
  }
})

declare global {
  interface Window {
    __chipTexts?: Set<string>
  }
}

test("a chosen model stays chosen while other providers come and go", async ({ page }) => {
  const sessionID = "ses_managed_provider"
  const connected = { direct: false }
  const switches: unknown[] = []
  const prompts: Parameters<NonNullable<MockServerConfig["onPrompt"]>>[0]["body"][] = []
  page.on("request", (request) => {
    if (request.method() === "POST" && new URL(request.url()).pathname === `/api/session/${sessionID}/model`)
      switches.push(request.postDataJSON())
  })

  const view = await openSession(page, {
    name: "ManagedProvider",
    sessions: [{ id: sessionID, agent: "build", model: { id: "gpt", providerID: "console-openai" } }],
    provider: () => ({
      all: [
        {
          id: "opencode",
          integrationID: "opencode",
          name: "Foo / OpenRho",
          models: {},
        },
        {
          id: "console-openai",
          canonical: "openai",
          integrationID: "opencode",
          name: "Foo / Bar",
          models: { gpt: { id: "gpt", name: "GPT" } },
        },
        ...(connected.direct
          ? [
              {
                id: "openai",
                name: "OpenAI",
                models: { "direct-model": { id: "direct-model", name: "Direct Model" } },
              },
            ]
          : []),
      ],
      connected: ["opencode", "console-openai", ...(connected.direct ? ["openai"] : [])],
      default: {},
    }),
    onPrompt: (input) => void prompts.push(input.body),
    seed: {
      storage: {
        "openrho.global.dat:model": {
          user: [
            { providerID: "console-openai", modelID: "gpt", visibility: "show" },
            { providerID: "openai", modelID: "direct-model", visibility: "show" },
          ],
        },
      },
    },
  })

  const control = modelPill(page)
  const selected = modelMenu(page).getByRole("menuitemradio", { name: /^GPT/ })
  await expect(control).toHaveText("GPT")

  connected.direct = true
  await view.push([
    {
      id: "evt_direct_connected",
      created: T0 + 1,
      type: "provider.updated",
      location: { directory: view.directory },
      data: {},
    },
    {
      id: "evt_direct_models_connected",
      created: T0 + 2,
      type: "model.updated",
      location: { directory: view.directory },
      data: {},
    },
  ])
  // One more provider changes nothing about the model that was chosen.
  await expect(control).toHaveText("GPT")
  await control.click()
  await expect(modelMenu(page).getByRole("menuitemradio", { name: /^Direct Model/ })).toBeVisible()
  await modelMenu(page).getByRole("searchbox").fill("GPT")
  await expect(modelMenu(page).getByRole("menuitemradio", { name: /^Direct Model/ })).toHaveCount(0)
  await expect(selected).toHaveAttribute("aria-checked", "true")
  await page.keyboard.press("Escape")
  await expect(modelMenu(page)).toHaveCount(0)

  connected.direct = false
  await view.push([
    {
      id: "evt_direct_disconnected",
      created: T0 + 3,
      type: "provider.updated",
      location: { directory: view.directory },
      data: {},
    },
    {
      id: "evt_direct_models_disconnected",
      created: T0 + 4,
      type: "model.updated",
      location: { directory: view.directory },
      data: {},
    },
  ])
  await expect(control).toHaveText("GPT")

  await view.editor.fill("Keep the managed provider selected")
  await view.editor.press("Enter")
  await expect.poll(() => prompts.length).toBe(1)
  expect(prompts[0]).toMatchObject({ text: "Keep the managed provider selected" })
  expect(switches).toEqual([])
})

/** The pill with the model's name under the message box, and the list it opens. */
const modelPill = (page: Page) => page.locator('[data-pop="model"] .or-pill-name')

const modelMenu = (page: Page) => page.getByRole("menu", { name: /^Model: / })

async function draft(page: Page) {
  const { editor } = await openDraft(page, { name: "ComposerDraft", provider: NO_PROVIDER })
  await editor.click()

  return editor
}

async function expectCaretVisible(input: Locator) {
  await expect
    .poll(() =>
      input.evaluate((element) => {
        const selection = window.getSelection()

        if (!selection?.isCollapsed || !selection.rangeCount || !element.contains(selection.anchorNode)) return false
        const caret = selection.getRangeAt(0).getBoundingClientRect()
        const viewport = (element.closest("[data-scrollable]") ?? element).getBoundingClientRect()

        return caret.height > 0 && caret.top >= viewport.top - 1 && caret.bottom <= viewport.bottom + 1
      }),
    )
    .toBe(true)
}

test("a 25000-line crash report becomes a file, and one press brings the text back into the box", async ({ page }) => {
  const written: number[] = []

  const { editor: input } = await openDraft(page, {
    name: "ComposerLongPaste",
    provider: NO_PROVIDER,
    onFileWrite: (file) => void written.push(file.body.length),
  })

  await input.click()
  const text = "Thread 0 Crashed:\n" + "0   Example  0x0000000100000000 frame + 32\n".repeat(25000) + "End of report"
  await page.evaluate((text) => navigator.clipboard.writeText(text), text)
  await page.keyboard.press("ControlOrMeta+V")
  await expect(page.locator('[data-component="composer"]')).toContainText("Pasted")
  await expect(input).toBeFocused()
  await expect.poll(() => written).toEqual([text.length])
  await page.keyboard.type("Why?")
  await expect(input).toHaveText("Why?")
  await page.getByRole("button", { name: "Put it in the box" }).click()
  await expect.poll(async () => (await input.innerText()).length).toBeGreaterThan(1_000_000)
  await expect(input).toBeFocused()
  await page.keyboard.type("!")
  await expect.poll(async () => (await input.innerText()).slice(-15)).toBe("End of report!".padStart(15, "\n"))
  await expectCaretVisible(input)
})

test("keeps a line added at the end of a scrolling prompt clear of the bottom fade", async ({ page }) => {
  const { editor } = await openSession(page, { name: "ComposerFade" })
  await editor.click()

  for (const line of Array.from({ length: 12 }, (_, index) => `Line ${index + 1}`)) {
    await page.keyboard.type(line)
    await page.keyboard.press("Shift+Enter")
  }

  await page.keyboard.type("Last line")
  await expect.poll(() => editor.innerText()).toMatch(/Line 12\nLast line$/)

  // The mask fades the viewport's bottom --composer-fade-bottom pixels; the last line must end above them.
  await expect
    .poll(() =>
      editor.evaluate((element) => {
        const viewport = element.closest('[data-component="composer-scroll"]')!
        const range = document.createRange()
        range.selectNodeContents(element)

        const line = Array.from(range.getClientRects()).reduce((last, rect) =>
          rect.bottom > last.bottom ? rect : last,
        )

        const fade = parseFloat(getComputedStyle(viewport).getPropertyValue("--composer-fade-bottom"))

        return Math.max(0, Math.round(line.bottom - (viewport.getBoundingClientRect().bottom - fade)))
      }),
    )
    .toBe(0)
})

test("Enter that confirms an IME candidate never sends, even after Safari's early compositionend", async ({ page }) => {
  const prompts: Parameters<NonNullable<MockServerConfig["onPrompt"]>>[0]["body"][] = []
  const view = await openSession(page, { name: "ComposerImeEnter", onPrompt: (input) => void prompts.push(input.body) })

  const enter = (keyCode: number) =>
    view.editor.evaluate(
      (element, keyCode) =>
        element.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", keyCode, bubbles: true, cancelable: true })),
      keyCode,
    )

  await view.editor.fill("にほん")
  // Safari delivers the confirming Enter after compositionend, so isComposing is false and only keyCode marks it.
  await enter(229)
  await expect(view.editor).toHaveText("にほん")
  await enter(13)
  await expect.poll(() => prompts.map((body) => body.text)).toEqual(["にほん"])
})

test.describe("touch keyboard", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

  test("Return only adds a line, even over suggestions; the touch bar and Cmd+Return send", async ({ page }) => {
    const prompts: Parameters<NonNullable<MockServerConfig["onPrompt"]>>[0]["body"][] = []

    const view = await openSession(page, {
      name: "ComposerTouchReturn",
      onPrompt: (input) => void prompts.push(input.body),
    })

    const bar = page.locator('[data-slot="composer-touch-bar"]')

    // Opening the session focuses the editor without a keyboard; the touch bar waits for a press into the editor.
    await expect(bar).toHaveCount(0)
    await view.editor.tap()
    await expect(bar).toBeVisible()
    await expect(page.locator('[data-action="composer-attach"]')).toHaveCount(0)
    await expect(view.editor).toHaveAttribute("enterkeyhint", "enter")

    await view.editor.fill("/model")
    await expect(page.locator('[data-suggestion-id="model.choose"]')).toHaveAttribute("data-active", "")
    await view.editor.press("Enter")
    await expect(page.locator('[data-component="composer-suggestions"]')).toBeHidden()
    await expect.poll(() => view.editor.innerText()).toMatch(/^\/model\n/)
    await expect(page.getByRole("dialog", { name: "Select model", exact: true })).toBeHidden()

    await view.editor.fill("first line")
    await view.editor.press("Enter")
    await view.editor.pressSequentially("second line")
    await expect.poll(() => view.editor.innerText()).toBe("first line\nsecond line")
    expect(prompts).toEqual([])

    await bar.getByRole("button", { name: "Send", exact: true }).tap()
    await expect.poll(() => prompts.map((body) => body.text)).toEqual(["first line\nsecond line"])
    await expect(view.editor).toBeEmpty()

    // A hardware keyboard, as on an iPad, still sends with Cmd+Return.
    await view.editor.fill("from the iPad keyboard")
    await view.editor.press("ControlOrMeta+Enter")
    await expect
      .poll(() => prompts.map((body) => body.text))
      .toEqual(["first line\nsecond line", "from the iPad keyboard"])
  })

  test("the / and @ keys toggle their lists, and Backspace or typing in the editor closes them", async ({ page }) => {
    const view = await openSession(page, { name: "ComposerTouchSlash" })
    const suggestions = page.locator('[data-component="composer-suggestions"]')
    const slash = page.locator('[data-slot="composer-touch-bar"] [data-action="composer-commands"]')

    await view.editor.tap()
    await slash.tap()
    await expect(suggestions).toBeVisible()
    await expect(view.editor).toHaveText("/")
    await slash.tap()
    await expect(suggestions).toBeHidden()
    await expect(view.editor).toBeEmpty()

    await slash.tap()
    await expect(suggestions).toBeVisible()
    await page.keyboard.press("Backspace")
    await expect(suggestions).toBeHidden()

    // With a draft, / opens the searchable menu instead. Backspace backs out of it and keeps the draft, from the editor
    // as well: iOS keeps the keyboard there rather than moving it to the menu's search.
    await view.editor.fill("keep me")
    await slash.tap()
    await expect(suggestions).toBeVisible()
    await view.editor.press("Backspace")
    await expect(suggestions).toBeHidden()
    await expect(view.editor).toHaveText("keep me")

    await slash.tap()
    await expect(suggestions).toBeVisible()
    // Focusing the editor programmatically leaves the caret wherever the browser puts it, so move it to the end first.
    await expect(suggestions.getByRole("combobox", { name: "Commands", exact: true })).toBeFocused()
    await view.editor.focus()
    await page.keyboard.press("End")
    await page.keyboard.type(" now")
    await expect(suggestions).toBeHidden()
    await expect(view.editor).toHaveText("keep me now")

    // @ toggles the same way, taking back only the @ it typed.
    const at = page.locator('[data-slot="composer-touch-bar"] [data-action="composer-context"]')
    await view.editor.pressSequentially(" ")
    await at.tap()
    await expect(suggestions).toBeVisible()
    await expect(view.editor).toHaveText("keep me now @")
    await at.tap()
    await expect(suggestions).toBeHidden()
    await expect(view.editor).toHaveText("keep me now ")
  })

  test("a new draft focuses the editor but waits for a tap to show the touch bar", async ({ page }) => {
    const view = await openDraft(page, { name: "ComposerTouchDraft" })
    const bar = page.locator('[data-slot="composer-touch-bar"]')

    await expect(view.editor).toBeFocused()
    await expect(bar).toHaveCount(0)
    await view.editor.tap()
    await expect(bar).toBeVisible()
  })
})

test("a key-up never moves the caret back after later navigation", async ({ page }) => {
  const input = await draft(page)
  await input.pressSequentially("first line")
  await expect(input).toHaveText("first line")

  // Navigation can land before the next frame; the cursor a key-up recorded must not overwrite it there.
  const offset = await input.evaluate(async (element) => {
    const text = document.createTreeWalker(element, NodeFilter.SHOW_TEXT).nextNode()!
    const selection = window.getSelection()!
    selection.collapse(text, 0)
    element.dispatchEvent(new KeyboardEvent("keyup", { key: "Home", bubbles: true }))
    selection.collapse(text, text.textContent!.length)
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))

    return selection.anchorOffset
  })

  expect(offset).toBe("first line".length)
})

for (const [width, direction] of [
  [390, "rtl"],
  [1280, "ltr"],
] as const) {
  test(`reveals a multiline paste in the middle at ${width}px in ${direction}`, async ({ page }) => {
    const input = await draft(page)
    await page.setViewportSize({ width, height: 800 })
    await page.evaluate((direction) => (document.documentElement.dir = direction), direction)
    const suffix = "\nExisting trailing content".repeat(100)
    await input.fill("Before " + suffix)
    await input.press("ControlOrMeta+Home")
    await input.press("ArrowRight")
    const text = "Pasted line /tmp/example.ts 123 \u0645\u0631\u062d\u0628\u0627\n".repeat(100) + "End of paste"
    await page.evaluate((text) => navigator.clipboard.writeText(text), text)
    await page.keyboard.press("ControlOrMeta+V")
    await expect.poll(() => input.innerText()).toBe("B" + text + "efore " + suffix)
    await expectCaretVisible(input)
    await page.keyboard.type("!")
    await expect.poll(() => input.innerText()).toBe("B" + text + "!efore " + suffix)
    await expectCaretVisible(input)
  })
}

test("pastes plain text without markup and keeps native undo", async ({ page }) => {
  const input = await draft(page)

  for (const text of [
    "single line <b> &amp;",
    "first\nsecond",
    "\n\n  indented\ttext  \n\nlast\n\n",
    'literal <b>bold</b> &amp; & < > "quotes"\n<script>not code</script>\n<img src="example">',
    "first\r\nsecond\rthird",
  ]) {
    await page.evaluate((text) => navigator.clipboard.writeText(text), text)
    await page.keyboard.press("ControlOrMeta+V")
    const expected = text.replace(/\r\n?/g, "\n")
    await expect.poll(() => input.innerText()).toBe(expected)
    await expect(input.locator("b, script, img")).toHaveCount(0)
    await page.keyboard.press("ControlOrMeta+Z")
    await expect(input).toBeEmpty()
    await page.keyboard.press("ControlOrMeta+Shift+Z")
    await expect.poll(() => input.innerText()).toBe(expected)
    await page.keyboard.press("ControlOrMeta+Z")
    await expect(input).toBeEmpty()
  }
})

test("replaces only the selected text and leaves the caret after the paste", async ({ page }) => {
  const input = await draft(page)
  await page.evaluate(() => navigator.clipboard.writeText("one\ntwo"))
  await page.keyboard.type("before replace after")
  await expect(input).toHaveText("before replace after")
  await page.evaluate(() => document.fonts.ready)

  const word = await input.evaluate((element) => {
    const range = document.createRange()
    range.setStart(element.firstChild!, 7)
    range.setEnd(element.firstChild!, 14)
    const rect = range.getBoundingClientRect()

    return { x: rect.x, y: rect.y + rect.height / 2, width: rect.width }
  })

  await page.mouse.move(word.x, word.y)
  await page.mouse.down()
  await page.mouse.move(word.x + word.width, word.y, { steps: 5 })
  await page.mouse.up()
  await expect.poll(() => page.evaluate(() => window.getSelection()?.toString())).toBe("replace")
  await page.keyboard.press("ControlOrMeta+V")
  await expect.poll(() => input.innerText()).toBe("before one\ntwo after")
  await page.keyboard.press("ControlOrMeta+Z")
  await expect(input).toHaveText("before replace after")
  await page.keyboard.press("ControlOrMeta+Shift+Z")
  await expect.poll(() => input.innerText()).toBe("before one\ntwo after")
  await page.keyboard.type("!")
  await expect.poll(() => input.innerText()).toBe("before one\ntwo! after")
})

test("shows the dropzone and attaches a dropped file", async ({ page }) => {
  const writes: { path: string; directory: string; body: string }[] = []
  await openDraft(page, {
    name: "ComposerDraft",
    provider: NO_PROVIDER,
    onFileWrite: (write) => void writes.push(write),
  })
  const surface = page.locator('[data-component="new-session"]')
  const dropzone = page.locator('[data-component="session-dropzone"]')

  const transfer = await page.evaluateHandle(() => {
    const value = new DataTransfer()
    value.items.add(new File(["Dropzone fixture"], "dropzone.txt", { type: "text/plain" }))

    return value
  })

  await expect(dropzone).toHaveCount(0)
  await surface.dispatchEvent("dragover", { dataTransfer: transfer })
  await expect(dropzone).toHaveAttribute("data-visible", "true")
  await expect(dropzone).toContainText("Drop files to add")

  await surface.dispatchEvent("drop", { dataTransfer: transfer })
  await expect(page.locator('[data-component="composer-attachments"]')).toContainText("dropzone.txt")
  await expect(dropzone).toHaveCount(0)
  // The file is uploaded to its own directory in the server's temporary directory, then attached by path.
  await expect
    .poll(() => writes)
    .toEqual([
      {
        path: expect.stringMatching(/\/uploads\/[0-9a-f-]{36}\/dropzone\.txt$/),
        directory: "C:/OpenRho/ComposerDraft",
        body: "Dropzone fixture",
      },
    ])
  await expect(page.locator('[data-component="upload-progress"]')).toHaveCount(0)
  await expect(page.locator('[data-component="composer-attachments"]')).toContainText("dropzone.txt")
})

test("an attachment pasted mid-sentence leaves the text and the caret where they were", async ({ page }) => {
  const { editor } = await openDraft(page, {
    name: "ComposerDraft",
    provider: NO_PROVIDER,
    onFileWrite: () => undefined,
  })

  await editor.click()
  await page.keyboard.type("Hello world")
  await editor.press("Home")

  for (let count = 0; count < "Hello".length; count++) await editor.press("ArrowRight")

  const text = await editor.evaluateHandle((element) => element.firstChild)

  await editor.evaluate((element) => {
    const data = new DataTransfer()
    data.items.add(new File(["Attachment fixture"], "notes.txt", { type: "text/plain" }))
    element.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }))
  })
  await expect(page.locator('[data-component="composer-attachments"]')).toContainText("notes.txt")
  // A rewrite of the editor would replace this node, even when it put the caret back in the same place.
  expect(await editor.evaluate((element, node) => element.firstChild === node, text)).toBe(true)
  await page.keyboard.type(",")
  await expect(editor).toHaveText("Hello, world")
})

test("keeps one dropzone while a file drag crosses the composer, and none for a text drag", async ({ page }) => {
  const editor = await draft(page)
  await page.keyboard.type("worktree off the latest dev")
  const surface = page.locator('[data-component="new-session"]')
  const dropzone = page.locator('[data-component="session-dropzone"]')

  const text = await page.evaluateHandle(() => {
    const value = new DataTransfer()
    value.setData("text/plain", "worktree off the latest dev")

    return value
  })

  await editor.dispatchEvent("dragenter", { dataTransfer: text })
  await editor.dispatchEvent("dragover", { dataTransfer: text })
  await expect(page.locator("[data-slot='session-dropzone-blur']")).toHaveAttribute("data-visible", "false")
  await expect(dropzone).toHaveCount(0)

  const files = await page.evaluateHandle(() => {
    const value = new DataTransfer()
    value.items.add(new File(["Dropzone fixture"], "dropzone.txt", { type: "text/plain" }))

    return value
  })

  await surface.dispatchEvent("dragover", { dataTransfer: files })
  await expect(dropzone).toHaveAttribute("data-visible", "true")
  const shown = await dropzone.elementHandle()

  // Moving onto the editor's own text fires dragleave on the editor before the next dragover.
  await editor.evaluate((element, dataTransfer) => {
    const inner = element.firstElementChild ?? element

    const fire = (type: string, target: Element, relatedTarget: Element) =>
      target.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer, relatedTarget }))

    fire("dragenter", inner, element)
    fire("dragleave", element, inner)
    fire("dragover", inner, element)
  }, files)
  await expect.poll(() => shown?.evaluate((element) => element.isConnected)).toBe(true)
  await expect(dropzone).toHaveAttribute("data-visible", "true")
})

test("keeps a narrow session composer contained when invoking a built-in", async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 600 })
  const { editor } = await openSession(page, { name: "ComposerCommand", provider: NO_PROVIDER })
  const composer = page.locator('[data-component="composer"]')
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)

  await editor.fill("keep me")
  await composer.getByRole("button", { name: "Add images and files" }).click()
  await page.getByRole("menuitem", { name: "Commands" }).click()
  await page.locator('[data-suggestion-id="model.choose"]').click()

  const dialog = modelMenu(page)
  const search = dialog.getByRole("searchbox")
  await expect(search).toBeFocused()
  await expect(editor).toHaveText("keep me")
  await page.keyboard.press("Escape")
  await expect(dialog).toBeHidden()

  await editor.fill("/model")
  await expect(page.locator('[data-suggestion-id="model.choose"]')).toHaveAttribute("data-active", "")
  await editor.press("Enter")
  await expect(search).toBeFocused()
  await expect(editor).toBeEmpty()
})

test("a choice from the model list returns the focus to the composer caret", async ({ page }) => {
  const { editor } = await openSession(page, {
    name: "ComposerDialogFocus",
    provider: provider({ id: "paid", name: "Paid", cost: { input: 1, output: 1 } }),
  })

  await editor.fill("keep me")
  await editor.press("End")
  await editor.press("ArrowLeft")
  await editor.press("ArrowLeft")
  await editor.press("ArrowLeft")
  // Choosing from the list gives the focus back to where the person was writing.
  await page.locator('[data-component="composer"]').locator('[data-pop="model"]').click()
  await expect(modelMenu(page).getByRole("searchbox")).toBeFocused()
  await modelMenu(page).getByRole("menuitemradio", { name: /^Paid/ }).click()
  await expect(modelMenu(page)).toHaveCount(0)
  await expect(editor).toBeFocused()
  await page.keyboard.type(",")
  await expect(editor).toHaveText("keep, me")
})

test("lists OpenRho's free models in the model picker however old they are", async ({ page }) => {
  await page.clock.setFixedTime(T0)
  const year = { released: T0 - 365 * 24 * 60 * 60 * 1000 }
  await openSession(page, {
    name: "ComposerFreeModels",
    provider: provider(
      { id: "new-paid", name: "New Paid", cost: { input: 1, output: 1 }, time: { released: T0 } },
      { id: "old-paid", name: "Old Paid", cost: { input: 1, output: 1 }, time: year },
      { id: "big-pickle", name: "Big Pickle", cost: { input: 0, output: 0 }, time: year },
    ),
  })

  await modelPill(page).click()
  const model = (name: RegExp) => modelMenu(page).getByRole("menuitemradio", { name })
  await expect(model(/^New Paid/)).toBeVisible()
  await expect(model(/^Big Pickle/)).toBeVisible()
  await expect(model(/^Old Paid/)).toHaveCount(0)
})

test("lists slash commands in their built-in order", async ({ page }) => {
  const { editor } = await openSession(page, {
    name: "ComposerSlash",
    provider: NO_PROVIDER,
    commands: [
      { name: "init", description: "Create AGENTS.md" },
      { name: "review", description: "Review changes" },
    ],
    // A sent message enables /undo, /compact and /fork.
    pageMessages: () => ({ items: [{ id: "msg_slash", type: "user", text: "Hello", time: { created: T0 } }] }),
  })

  await editor.fill("/")
  await expect(page.locator('[data-component="composer-suggestions"] [data-suggestion-id] bdi')).toHaveText([
    "/init",
    "/review",
    "/rename",
    "/new",
    "/undo",
    "/compact",
    "/fork",
    "/export",
    "/copy",
    "/open",
    "/terminal",
    "/mcp",
    "/model",
    "/server",
    "/connect",
    "/reload",
    "/agent",
    "/btw",
  ])
})

test("/reload reloads the server's configuration once and reports it", async ({ page }) => {
  const { editor } = await openSession(page, { name: "ComposerReload", provider: NO_PROVIDER })
  const reloaded = Promise.withResolvers<void>()
  let reloads = 0
  await page.route(/\/api\/location\/reload$/, async (route) => {
    reloads++
    await reloaded.promise
    await route.fulfill({ status: 204 })
  })

  await editor.fill("/reload")
  await expect(page.locator('[data-suggestion-id="config.reload"]')).toHaveAttribute("data-active", "")
  await editor.press("Enter")
  await expect(page.getByText("Reloading configuration…", { exact: true })).toBeVisible()
  // A second /reload while the first runs joins it: no second request and no second toast.
  await expect(editor).toBeEmpty()
  await editor.fill("/reload")
  await expect(page.locator('[data-suggestion-id="config.reload"]')).toHaveAttribute("data-active", "")
  await editor.press("Enter")
  await expect(editor).toBeEmpty()
  await expect(page.getByText("Reloading configuration…", { exact: true })).toHaveCount(1)
  reloaded.resolve()
  await expect(page.getByText("Configuration reloaded", { exact: true })).toBeVisible()
  await expect(page.getByText("Reloading configuration…", { exact: true })).toBeHidden()
  await expect(editor).toBeEmpty()
  expect(reloads).toBe(1)
})

test("/fork forks once while its request is pending, can retry a failure, and restores the prompt", async ({
  page,
}) => {
  const source = { id: "ses_fork_source", title: "Fork source" }
  const forks: string[] = []
  const answers = [Promise.withResolvers<void>(), Promise.withResolvers<void>()]

  const { editor } = await openSession(page, {
    name: "ComposerFork",
    provider: NO_PROVIDER,
    sessions: [source],
    pageMessages: pageMessagesFrom({
      [source.id]: [
        { id: "msg_fork_first", type: "user", text: "First prompt", time: { created: T0 } },
        { id: "msg_fork_second", type: "user", text: "Second prompt", time: { created: T0 + 1 } },
      ],
    }),
    onFork: async ({ body }) => {
      forks.push(String(body.before))
      await answers[forks.length - 1]?.promise

      if (forks.length === 1) return { status: 500, body: { message: "Fork failed" } }
    },
  })

  await editor.fill("/fork")
  await expect(page.locator('[data-suggestion-id="session.fork"]')).toHaveAttribute("data-active", "")
  await editor.press("Enter")

  const dialog = page.getByRole("dialog", { name: "Fork from message", exact: true })
  const search = dialog.getByRole("searchbox")
  const newest = dialog.getByRole("option", { name: /Second prompt/ })
  await expect(search).toBeFocused()

  // "Full session" leads the list; the newest prompt sits right below it. A second Enter while the fork runs sends
  // nothing.
  await expect(dialog.getByRole("option").first()).toHaveText("Full chat")
  await search.press("ArrowDown")
  await expect(newest).toHaveAttribute("data-active", "")
  await search.press("Enter")
  await expect(newest).toHaveAttribute("aria-busy", "true")
  await expect(dialog.getByRole("option", { name: /First prompt/ })).toBeDisabled()
  await search.press("Enter")
  answers[0].resolve()

  await expect(page.getByText("Request failed", { exact: true })).toBeVisible()
  await expect(newest).toBeEnabled()
  await expect(newest).not.toHaveAttribute("aria-busy")
  expect(forks).toEqual(["msg_fork_second"])

  await search.press("Enter")
  await expect(newest).toHaveAttribute("aria-busy", "true")
  answers[1].resolve()

  await expectPath(page, sessionHref(`${source.id}_fork`))
  await expect(dialog).toBeHidden()
  await expect(editor).toHaveText("Second prompt")
  expect(forks).toEqual(["msg_fork_second", "msg_fork_second"])
})

test("/fork's Full session copies the whole history and opens with an empty composer", async ({ page }) => {
  const source = { id: "ses_fork_full", title: "Fork full" }
  const forks: unknown[] = []

  const { editor } = await openSession(page, {
    name: "ComposerForkFull",
    provider: NO_PROVIDER,
    sessions: [source],
    pageMessages: pageMessagesFrom({
      [source.id]: [
        { id: "msg_fork_full_first", type: "user", text: "First prompt", time: { created: T0 } },
        { id: "msg_fork_full_second", type: "user", text: "Second prompt", time: { created: T0 + 1 } },
      ],
    }),
    onFork: ({ body }) => {
      forks.push(body.before)
    },
  })

  await editor.fill("/fork")
  await expect(page.locator('[data-suggestion-id="session.fork"]')).toHaveAttribute("data-active", "")
  await editor.press("Enter")

  const dialog = page.getByRole("dialog", { name: "Fork from message", exact: true })
  const full = dialog.getByRole("option", { name: "Full chat", exact: true })
  await expect(full).toHaveAttribute("data-active", "")

  // A bare Enter takes the first row, as in the TUI.
  await dialog.getByRole("searchbox").press("Enter")

  await expectPath(page, sessionHref(`${source.id}_fork`))
  await expect(dialog).toBeHidden()
  await expect(editor).toBeEmpty()
  expect(forks).toEqual([undefined])
})

// OpenRho's frame names who the chat talks to in place of upstream's prompt and follow-up hints; shell mode keeps its
// example.
const message = "Message Rho"

test("the shell shortcut toggles modes and keeps explicit bindings", async ({ page }) => {
  const view = await openDraft(page, {
    name: "ShellToggle",
    seed: {
      settings: {
        keybinds: { "prompt.mode.shell": "mod+alt+s", "prompt.mode.normal": "mod+alt+e" },
      },
    },
  })

  const modifier = await page.evaluate(() => (/Mac/i.test(navigator.platform) ? "Meta" : "Control"))

  const exit = page.getByRole("button", { name: /^Exit/ })

  await view.editor.fill("echo hello")
  await view.editor.press(`${modifier}+Shift+x`)
  await expect(exit).toBeVisible()
  await expect(view.editor).toHaveText("echo hello")
  await view.editor.press(`${modifier}+Shift+x`)
  await expect(exit).toHaveCount(0)
  await expect(view.editor).toHaveText("echo hello")
  await view.editor.press(`${modifier}+Shift+x`)
  await expect(exit).toBeVisible()
  await view.editor.press("Escape")
  await expect(exit).toHaveCount(0)
  await expect(view.editor).toBeFocused()
  await view.editor.press(`${modifier}+Alt+s`)
  await expect(exit).toBeVisible()
  await view.editor.press(`${modifier}+Alt+e`)
  await expect(exit).toHaveCount(0)
  await expect(view.editor).toHaveText("echo hello")
})

for (const row of [
  { state: "an idle" },
  {
    state: "a running",
    says: "Add something while Rho works",
    sessionStatus: { ses_placeholder: { type: "running" } },
  },
  {
    state: "an idle queued",
    inbox: [
      {
        id: "inb_placeholder",
        sessionID: "ses_placeholder",
        time: { created: T0 },
        type: "user",
        payload: { text: "Queued follow-up" },
        delivery: "queue",
      },
    ],
  },
]) {
  test(`shows the placeholder for ${row.state} session and the shell example in shell mode`, async ({ page }) => {
    const { editor } = await openSession(page, {
      name: "ComposerPlaceholder",
      sessions: [{ id: "ses_placeholder", title: "Placeholder" }],
      sessionStatus: row.sessionStatus,
      inbox: row.inbox,
    })

    const scroll = page.locator('[data-component="composer-scroll"]')
    await expect(scroll).toHaveText(row.says ?? message)
    await editor.pressSequentially("!")
    await expect(scroll).toHaveText("Enter shell command… git status")
  })
}

test("a sent shell command returns the composer to prompt mode, and ! enters shell mode again", async ({ page }) => {
  const { editor } = await openSession(page, {
    name: "ShellSend",
    sessions: [{ id: "ses_shell_send", title: "Shell send" }],
  })

  const scroll = page.locator('[data-component="composer-scroll"]')
  await expect(scroll).toHaveText(message)
  await editor.pressSequentially("!")
  await expect(scroll).toHaveText("Enter shell command… git status")
  await editor.pressSequentially("git status")

  const sent = page.waitForRequest(
    (request) => request.method() === "POST" && new URL(request.url()).pathname.endsWith("/ses_shell_send/shell"),
  )

  await editor.press("Enter")
  expect((await sent).postDataJSON()).toMatchObject({ command: "git status" })
  await expect(editor).toBeEmpty()
  await expect(scroll).toHaveText(message)
  await expect(page.getByRole("button", { name: /^Exit/ })).toHaveCount(0)

  // The editor reads the draft's mode, so it agrees with the draft the send reset.
  await editor.pressSequentially("!")
  await expect(scroll).toHaveText("Enter shell command… git status")
})

test("pastes into the composer from the session view but not into other inputs", async ({ page }) => {
  const prompts: unknown[] = []
  const { editor } = await openSession(page, { name: "PasteFocus", onPrompt: (input) => void prompts.push(input.body) })
  await editor.fill("hello")
  await editor.press("Enter")
  await expect.poll(() => prompts.length).toBe(1)
  const message = page.locator('[data-timeline-row="UserMessage"]')
  await message.click()
  await expect(editor).not.toBeFocused()

  await page.evaluate(() => navigator.clipboard.writeText("pasted from the timeline"))
  await page.keyboard.press("ControlOrMeta+V")
  await expect(editor).toBeFocused()
  await expect.poll(() => editor.innerText()).toBe("pasted from the timeline")

  await editor.blur()
  await page.evaluate(() => {
    const field = document.createElement("input")
    field.id = "elsewhere"
    document.body.append(field)
    field.focus()
  })
  await page.keyboard.press("ControlOrMeta+V")
  await expect(page.locator("#elsewhere")).toHaveValue("pasted from the timeline")
  await expect(page.locator("#elsewhere")).toBeFocused()
  await expect.poll(() => editor.innerText()).toBe("pasted from the timeline")
})
