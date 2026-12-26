import type { SessionMessageInfo } from "@openrho/client/promise"
import { expect, test } from "@playwright/test"
import { holdRoute, sessionHref } from "../utils/app"
import { mockWorkspace } from "../utils/workspace"

// OpenRho's sidebar lists root chats, so a subagent's chat is selected under its parent's entry; the chat's top bar
// still titles the chat that is open.

const parent = { id: "ses_top_parent", title: "Plan the release", created: 1700000000000 }

const child = { id: "ses_top_child", title: "Check the changelog", created: 1700000001000, parentID: parent.id }

test("a subagent's chat is titled as itself, not as its parent", async ({ page }) => {
  await mockWorkspace(page, { name: "ChatTop", sessions: [parent, child] })
  await page.goto(sessionHref(child.id))

  const top = page.locator('[data-component="openrho-chat-top"]')
  await expect(top.getByRole("heading", { name: child.title, exact: true })).toBeVisible()
  await expect(top.getByRole("heading", { name: parent.title, exact: true })).toHaveCount(0)

  // Its dot has the color its row has in the list.
  const hue = await page
    .locator(".openrho-chat-row")
    .filter({ hasText: parent.title })
    .evaluate((row) => getComputedStyle(row).getPropertyValue("--chat-hue"))

  expect(hue).not.toBe("")
  await expect(top.getByRole("heading", { name: child.title, exact: true })).toHaveCSS("--chat-hue", hue)
})

test("a subagent's chat shows no title until its own session loads", async ({ page }) => {
  await mockWorkspace(page, { name: "ChatTop", sessions: [parent, child] })
  const held = await holdRoute(page, (url) => url.pathname === `/api/session/${child.id}`, { method: "GET" })
  await page.goto(sessionHref(child.id))
  await held.arrived

  const top = page.locator('[data-component="openrho-chat-top"]')
  await expect(top).toBeVisible()
  await expect(top.getByRole("heading")).toHaveCount(0)
  held.release()
  await expect(top.getByRole("heading", { name: child.title, exact: true })).toBeVisible()
})

test("a subagent's chat is named by the task that started it, as OpenRho's header named it", async ({ page }) => {
  const task = "Review the release notes"

  const ask: SessionMessageInfo = {
    id: "msg_top_ask",
    type: "user",
    time: { created: 1700000000400 },
    text: "Check the release",
  }

  const spawn: SessionMessageInfo = {
    id: "msg_top_spawn",
    type: "assistant",
    time: { created: 1700000000500, completed: 1700000000900 },
    model: { id: "claude-opus-4-6", providerID: "opencode" },
    agent: "build",
    cost: 0,
    tokens: { input: 1, output: 1, reasoning: 0, cache: { read: 0, write: 0 } },
    finish: "stop",
    content: [
      {
        type: "tool",
        id: "call_top_spawn",
        name: "subagent",
        time: { created: 1700000000500, ran: 1700000000500, completed: 1700000000900 },
        state: {
          status: "completed",
          input: { description: task, agent: "explore", prompt: "Read the notes." },
          content: [{ type: "text", text: "Done" }],
          metadata: { sessionID: child.id },
        },
      },
    ],
  }

  await mockWorkspace(page, {
    name: "ChatTop",
    sessions: [parent, child],
    pageMessages: (sessionID) => ({ items: sessionID === parent.id ? [ask, spawn] : [] }),
  })
  await page.goto(sessionHref(parent.id))
  await expect(page.getByRole("heading", { level: 1, name: parent.title, exact: true })).toBeVisible()
  await page.getByRole("link", { name: `Explore ${task}`, exact: true }).click()
  await expect(page).toHaveURL(new RegExp(`/session/${child.id}$`))

  await expect(page.locator('[data-component="openrho-chat-top"]').getByRole("heading", { level: 1 })).toHaveText(task)
})
