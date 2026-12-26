import { expect, test } from "bun:test"
import { createRoot } from "solid-js"
import {
  CurrentContextToolGroup,
  SessionErrorCard,
  sessionErrorComponent,
  setSessionErrorCard,
  toolGroupComponent,
  ToolRegistry,
} from "@openrho/session-ui/message-part"

// session-ui's hooks for an app's own cards (OpenRho's steps and credit card); tested here, where session-ui's
// renderer loads under the browser build.

const ErrorCard = (_: { message: string }) => null

test("a run of steps keeps OpenRho's group until an app sets its own, and again after it clears it", () => {
  const Group = () => null
  expect(toolGroupComponent()).toBe(CurrentContextToolGroup)
  ToolRegistry.group(Group)
  expect(toolGroupComponent()).toBe(Group)
  ToolRegistry.group(undefined)
  expect(toolGroupComponent()).toBe(CurrentContextToolGroup)
})

test("a turn's error keeps SessionErrorCard until an app sets its card, and again after it clears it", () => {
  createRoot((dispose) => {
    expect(sessionErrorComponent()).toBe(SessionErrorCard)
    setSessionErrorCard(ErrorCard)
    expect(sessionErrorComponent()).toBe(ErrorCard)
    setSessionErrorCard(undefined)
    expect(sessionErrorComponent()).toBe(SessionErrorCard)
    dispose()
  })
})
