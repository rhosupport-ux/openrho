import { expect, test } from "bun:test"
import { createRoot } from "solid-js"
import {
  GenericTool,
  SessionErrorCard,
  sessionErrorComponent,
  setSessionErrorCard,
  toolComponent,
  ToolRegistry,
  type ToolProps,
} from "@opencode/session-ui/message-part"

// session-ui's hooks for an app's own cards (OpenRho's tool and credit cards); tested here, where session-ui's
// renderer loads under the browser build.

const Card = (_: ToolProps) => null
const ErrorCard = (_: { message: string }) => null

test("a tool call keeps OpenCode's renderer until an app sets its card, and again after it clears it", () => {
  const Registered = (_: ToolProps) => null
  ToolRegistry.register({ name: "override-test", render: Registered })
  createRoot((dispose) => {
    const registered = toolComponent(() => "override-test")
    const unknown = toolComponent(() => "no-such-tool")
    expect(registered()).toBe(Registered)
    expect(unknown()).toBe(GenericTool)
    // Set after the parts mounted: they switch to the card, as a lazily loaded app would need.
    ToolRegistry.card(Card)
    expect(registered()).toBe(Card)
    expect(unknown()).toBe(Card)
    ToolRegistry.card(undefined)
    expect(registered()).toBe(Registered)
    expect(unknown()).toBe(GenericTool)
    dispose()
  })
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
