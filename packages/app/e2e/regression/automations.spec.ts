import type { AutomationInfo } from "@openrho/client/promise"
import { expect, test } from "@playwright/test"
import { project, provider, REMOTE_SERVER, seed, SERVER, sessionHref } from "../utils/app"
import { runCommand } from "../utils/command-palette"
import { mockServers } from "../utils/mock-server"
import { mockWorkspace } from "../utils/workspace"
import { skipWhatTheFrameReplaces } from "../utils/openrho-frame"

skipWhatTheFrameReplaces()

test("inspects event and timer automations and manages the selected row", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  const directory = "C:/OpenRho/Atlas"
  const now = Date.UTC(2026, 10, 17, 9, 10)

  const base = {
    projectID: "proj_atlas",
    directory: `${directory}/release`,
    tz: "UTC",
    sessionID: "ses_release",
    status: "active",
    runCount: 3,
    time: { created: now, updated: now },
  } as const

  const automations: AutomationInfo[] = [
    {
      ...base,
      id: "aut_deploy",
      name: "Release health watch",
      trigger: { type: "event", server: "deployments", event: "deployment.finished", args: { environment: "staging" } },
      action: {
        type: "code",
        code: 'console.log(`Deployment status: ${event.data.status}`)\nif (event.data.status === "failed")\n  return { send: { prompt: "Review the failed deployment." } }',
      },
      lastRunAt: now,
      lastOutcome: "fired",
      lastOutput: "Deployment status: succeeded",
    },
    {
      ...base,
      id: "aut_brief",
      name: "Morning release brief",
      trigger: { type: "cron", cron: "0 9 * * 1-5" },
      action: { type: "prompt", prompt: "Summarize release activity since yesterday.", to: { session: "ses_brief" } },
      nextDueAt: now + 86_400_000,
    },
    {
      ...base,
      id: "aut_smoke",
      name: "Nightly smoke test",
      trigger: { type: "cron", cron: "0 2 * * *" },
      action: { type: "shell", command: "bun run test:smoke --reporter=dot" },
      nextDueAt: now + 2 * 86_400_000,
      lastRunAt: now,
      lastOutcome: "fired",
      lastOutput: "Exit code: 0\n42 pass, 0 fail",
    },
    {
      ...base,
      id: "aut_docs",
      name: "Documentation review",
      status: "paused",
      trigger: { type: "every", every: "1 day" },
      action: { type: "prompt", prompt: "Review the documentation changes.", to: { subagent: "reviewer" } },
    },
  ]

  await mockWorkspace(page, {
    name: "Atlas",
    directory,
    project: { name: "Atlas (sample)" },
    hostname: "release-runner-03",
    commands: [{ name: "automation" }],
    sessions: [
      { id: "ses_release", title: "Release planning" },
      { id: "ses_brief", title: "Release notes" },
    ],
    automations,
    automationRuns: ({ automationID }) => {
      if (automationID === "aut_smoke")
        return {
          runs: [
            {
              run: 2,
              at: now,
              outcome: "fired",
              usage: {
                tokens: { input: 1_200, output: 300, reasoning: 0, cache: { read: 0, write: 0 } },
                cost: 0.02,
              },
            },
            { run: 1, at: now - 86_400_000, outcome: "failed" },
          ],
          unknown: 1,
          earlier: 0,
        }

      const row = automations.find((item) => item.id === automationID)

      // A fixture that ran before this version answers like the server: counted, not kept, and no total.
      if (row && row.runCount > 0) return { runs: [], unknown: 0, earlier: row.runCount }

      return {
        runs: [],
        total: { tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }, cost: 0 },
        unknown: 0,
        earlier: 0,
      }
    },
    seed: {
      theme: { id: "oc-2", scheme: "dark" },
      settings: { appearance: { tabLayout: "vertical", sidebarOpen: true } },
    },
  })
  await page.goto(sessionHref("ses_release"))
  await runCommand(page, "Automations")
  const detail = page.getByRole("article")
  await expect(page.getByRole("button", { name: /Morning release brief/ })).toContainText("Weekdays at 9 AM")
  await page.getByRole("button", { name: /Morning release brief/ }).click()
  await expect(detail).toContainText("Weekdays at 9 AM")
  await page.getByRole("button", { name: /Release health watch/ }).click()
  await expect(detail.getByRole("heading", { name: "Release health watch" })).toBeVisible()
  await expect(detail.getByText("deployment.finished from deployments", { exact: true })).toBeVisible()
  await expect(detail.getByText("release-runner-03")).toHaveCount(0)
  await detail.getByText("deployment.finished from deployments", { exact: true }).hover()
  await expect(page.getByRole("tooltip")).toContainText('environment = "staging"')
  await expect(detail.getByText("Next run")).toHaveCount(0)
  await expect(
    detail.getByText("Runs a script and messages the chat if it returns send", { exact: false }),
  ).toBeVisible()
  await expect(detail.getByText(`${directory}/release`, { exact: true })).toBeVisible()
  await expect(detail.getByText("Deployment status: succeeded", { exact: true })).toBeVisible()
  // Its three runs came before costs were kept: the total says so rather than counting them as spending nothing.
  await expect(detail.getByText("Not kept for runs before this version", { exact: true })).toBeVisible()
  await page.screenshot({ path: test.info().outputPath("automation-inspector.png"), animations: "disabled" })
  await detail.getByRole("button", { name: "Stop", exact: true }).click()
  await expect(detail.getByRole("button", { name: "Resume", exact: true })).toBeVisible()
  await detail.getByRole("button", { name: "Resume", exact: true }).click()
  await expect(detail.getByRole("button", { name: "Stop", exact: true })).toBeVisible()
  await detail.getByRole("button", { name: "Delete", exact: true }).click()
  await page.getByRole("dialog").getByRole("button", { name: "Delete", exact: true }).click()
  await expect(page.getByRole("button", { name: /Release health watch/ })).toHaveCount(0)
  await expect(detail.getByText("Next run")).toBeVisible()
  await expect(detail.getByRole("button", { name: "Release planning" })).toBeVisible()
  await expect(detail.getByRole("button", { name: "Release notes" })).toBeVisible()
  await page.getByRole("button", { name: /Nightly smoke test/ }).click()
  await expect(detail.getByText("bun run test:smoke --reporter=dot", { exact: true })).toBeVisible()
  // What each run spent, and a run nobody could count leaves the total not known.
  await expect(detail.getByText("What it spent", { exact: true })).toBeVisible()
  await expect(detail.getByText("$0.02", { exact: true })).toBeVisible()
  await expect(detail.getByText("Unknown", { exact: true })).toHaveCount(1)

  const run = page.waitForRequest(
    (request) => request.method() === "POST" && request.url().endsWith("/api/experimental/automation/aut_smoke/run"),
  )

  await detail.getByRole("button", { name: "Run now", exact: true }).click()
  await run
  await expect(detail.getByRole("button", { name: "Stop", exact: true })).toBeVisible()
  await expect(detail.getByText("Running", { exact: true })).toBeVisible()
  await expect(page.getByRole("button", { name: /Nightly smoke test/ })).toContainText("Running")

  await page.getByRole("button", { name: /Documentation review/ }).click()
  await expect(detail.getByText("Sends a prompt to a new reviewer subagent")).toBeVisible()
  await expect(detail.getByRole("button", { name: "Run now", exact: true })).toHaveCount(0)
  await page.getByRole("button", { name: "New automation" }).click()
  const editor = page.locator('[data-component="composer-editor"]')
  await expect(editor).toHaveText("/automation Summarize open PRs every weekday at 9 AM")
  await expect
    .poll(() => page.evaluate(() => window.getSelection()?.toString() ?? ""))
    .toBe("Summarize open PRs every weekday at 9 AM")
})

test("keeps the entry for an empty server and withdraws New automation when the server removes its command", async ({
  page,
}) => {
  let enabled = true

  const { push, directory } = await mockWorkspace(page, {
    name: "Empty",
    commands: () => (enabled ? [{ name: "automation" }] : []),
  })

  await page.goto("/automations")
  await expect(page.getByRole("heading", { name: "No automations yet" })).toBeVisible()
  enabled = false
  await push([
    { id: "evt_automation_disabled", created: 1, type: "command.updated", location: { directory }, data: {} },
  ])
  await expect(page.getByRole("button", { name: "New automation" })).toHaveCount(0)
  await expect(page.getByRole("heading", { name: "No automations yet" })).toBeVisible()
  await page.getByRole("button", { name: /^Places/ }).click()
  await expect(page.getByRole("option", { name: "Automations" })).toBeVisible()
})

test("manages a watch outside open locations and opens the recipient instead of its last viewed child", async ({
  page,
}) => {
  const directory = "/projects/repo"
  const docs = `${directory}/docs`
  await mockWorkspace(page, {
    name: "Repo",
    directory,
    commands: (dir) => (dir === docs ? [{ name: "automation" }] : []),
    automations: [
      {
        id: "aut_docs",
        projectID: "proj_repo",
        directory: docs,
        name: "Review docs",
        tz: "UTC",
        trigger: { type: "every", every: "1 day" },
        action: { type: "prompt", prompt: "Review new documentation.", to: { session: "ses_parent" } },
        status: "active",
        runCount: 0,
        time: { created: 1, updated: 1 },
      },
    ],
    sessions: [
      { id: "ses_parent", title: "Docs planning" },
      { id: "ses_child", title: "Research notes", parentID: "ses_parent" },
    ],
    seed: {
      storage: {
        "openrho.window.browser.dat:tabs": [
          {
            type: "session",
            sessionId: "ses_parent",
            server: SERVER,
            routeSessionId: "ses_child",
            routeParentId: "ses_parent",
          },
        ],
      },
    },
  })
  await page.goto(sessionHref("ses_child"))
  await expect(page.getByRole("heading", { name: "Research notes", exact: true })).toBeVisible()
  await runCommand(page, "Automations")
  const detail = page.getByRole("article")
  await expect(detail.getByRole("heading", { name: "Review docs" })).toBeVisible()
  await expect(detail.getByText(docs, { exact: true })).toBeVisible()
  await expect(page.getByRole("button", { name: "New automation" })).toBeVisible()
  await detail.getByRole("button", { name: /Docs planning|ses_parent/ }).click()
  await expect(page).toHaveURL(sessionHref("ses_parent"))
  await expect(page.locator('[data-component="composer-editor"]')).toBeEditable()
})

test("says a row's runs came before their cost was kept, not that they spent nothing", async ({ page }) => {
  const now = Date.UTC(2026, 10, 17, 9, 10)
  await mockWorkspace(page, {
    name: "Old",
    directory: "/projects/old",
    commands: [{ name: "automation" }],
    sessions: [{ id: "ses_old", title: "Old work" }],
    automations: [
      {
        id: "aut_old",
        name: "Old brief",
        projectID: "proj_old",
        directory: "/projects/old",
        tz: "UTC",
        sessionID: "ses_old",
        status: "active",
        runCount: 3,
        lastRunAt: now,
        lastOutcome: "fired",
        trigger: { type: "every", every: "1 day" },
        action: { type: "prompt", prompt: "Summarize the day.", to: { session: "ses_old" } },
        nextDueAt: now + 86_400_000,
        time: { created: now, updated: now },
      },
    ],
  })
  await page.goto("/automations")
  await page.getByRole("button", { name: /Old brief/ }).click()
  const detail = page.getByRole("article")
  // The harness answers this row from its default fixture, which knows the count and no kept runs.
  await expect(detail.getByText("What it spent", { exact: true })).toBeVisible()
  await expect(detail.getByText("Not kept for runs before this version", { exact: true })).toBeVisible()
  await expect(detail.getByText(/runs: nothing/)).toHaveCount(0)
})

test("keeps identically keyed automations on separate servers and starts the draft in the row’s saved directory", async ({
  page,
}) => {
  const servers = [SERVER, REMOTE_SERVER] as const
  const creates: unknown[] = []
  const commands: unknown[] = []
  await mockServers(
    page,
    Object.fromEntries(
      servers.map((server) => {
        const name = server === SERVER ? "Local" : "Remote"
        const directory = `/projects/${name.toLowerCase()}`

        const row: AutomationInfo = {
          id: "aut_brief",
          name: `${name} brief`,
          projectID: "proj_shared",
          directory: `${directory}/worktrees/docs`,
          status: "active",
          runCount: 0,
          trigger: { type: "at", at: "2027-01-04T09:00" },
          tz: "UTC",
          action: { type: "prompt", prompt: "Review the release notes.", to: { session: "ses_notes" } },
          time: { created: 1, updated: 1 },
        }

        return [
          server,
          {
            directory,
            project: project({ id: row.projectID, directory, name: `${name} project` }),
            provider: provider(),
            pageMessages: () => ({ items: [] }),
            onSessionCreate: (body: { location?: unknown }) => void creates.push({ server, location: body.location }),
            onCommand: (input: { body: unknown }) => void commands.push({ server, body: input.body }),
            sessions: [],
            commands: [{ name: "automation" }],
            automations: [row],
          },
        ]
      }),
    ),
  )
  await seed(page, {
    servers: [REMOTE_SERVER],
    usedProjects: { local: ["proj_shared"], [REMOTE_SERVER]: ["proj_shared"] },
  })
  await page.goto("/automations")
  await page.getByRole("button", { name: /Remote brief/ }).click()
  const detail = page.getByRole("article")
  await expect(detail.getByText("Remote project", { exact: true })).toBeVisible()
  await expect(detail.getByText("Created by")).toHaveCount(0)
  await expect(detail.getByRole("button", { name: "another chat" })).toBeVisible()
  const directory = "/projects/remote/worktrees/docs"
  await expect(detail.getByText(directory, { exact: true })).toBeVisible()
  await page.getByRole("button", { name: "New automation" }).click()
  const editor = page.locator('[data-component="composer-editor"]')
  await expect(editor).toHaveText(/\/automation/)
  await editor.fill("/automation Review the release notes on Friday")
  await editor.press("Enter")
  await expect.poll(() => creates).toEqual([{ server: REMOTE_SERVER, location: { directory } }])
  await expect
    .poll(() => commands)
    .toMatchObject([
      { server: REMOTE_SERVER, body: { name: "automation", text: "Review the release notes on Friday" } },
    ])
})

test("says nothing about a cost until it is read, and that a run still going is counted when it is done", async ({
  page,
}) => {
  const now = Date.UTC(2026, 10, 17, 9, 10)
  const tokens = { input: 1_200, output: 300, reasoning: 0, cache: { read: 0, write: 0 } }
  const status = { ses_run: { type: "running" } }
  let done = false

  await mockWorkspace(page, {
    name: "Counted",
    directory: "/projects/counted",
    commands: [{ name: "automation" }],
    sessions: [{ id: "ses_run", title: "Counted work" }],
    sessionStatus: () => status,
    automations: [
      {
        id: "aut_counted",
        name: "Do the work",
        projectID: "proj_counted",
        directory: "/projects/counted",
        tz: "UTC",
        sessionID: "ses_run",
        status: "active",
        runCount: 1,
        lastRunAt: now,
        lastOutcome: "fired",
        trigger: { type: "every", every: "1 day" },
        action: { type: "prompt", prompt: "Do the work.", to: { session: "ses_run" } },
        nextDueAt: now + 86_400_000,
        time: { created: now, updated: now },
      },
    ],
    automationRuns: () => {
      const run = { run: 1, at: now, outcome: "fired" as const, sessionID: "ses_run" }

      return done
        ? { runs: [{ ...run, usage: { tokens, cost: 0.11 } }], total: { tokens, cost: 0.11 }, unknown: 0, earlier: 0 }
        : { runs: [run], unknown: 1, earlier: 0 }
    },
  })
  const read = Promise.withResolvers<void>()
  await page.route(/\/automation\/aut_counted\/runs/, async (route) => {
    await read.promise
    await route.fallback()
  })

  await page.goto("/automations")
  await page.getByRole("button", { name: /Do the work/ }).click()
  const detail = page.getByRole("article")
  await expect(detail.getByText("Do the work.", { exact: true })).toBeVisible()
  await expect(detail.getByText("Not known", { exact: true })).toHaveCount(0)

  read.resolve()
  // The total, and the newest run in the list below it.
  await expect(detail.getByText("Counted when this run is done", { exact: true })).toHaveCount(2)
  await expect(detail.getByText("Not known", { exact: true })).toHaveCount(0)

  done = true
  await expect(detail.getByText("1 run: $0.11", { exact: true })).toBeVisible({ timeout: 15_000 })
})
