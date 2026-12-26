/** @jsxImportSource @opentui/solid */
import { expect, test } from "bun:test"
import { RGBA } from "@opentui/core"
import { testRender } from "@opentui/solid"
import { ConfigProvider } from "../../../src/config"
import { ThemeProvider } from "../../../src/context/theme"
import { createTimelineAnchors } from "../../../src/routes/session/anchors"
import { FindText } from "../../../src/routes/session/find-view"
import { context } from "../../../src/routes/session/render-context"
import { emptyThemeSource } from "../../fixture/fixture"
import { TestTuiContexts } from "../../fixture/tui-environment"
import { createTuiResolvedConfig } from "../../fixture/tui-runtime"

// The person's message is drawn in look.onAccent on look.fill. A URL in it must use that same readable colour, not
// the theme's link colour, which is the fill itself on Graphite, Pink and Clear.
test("a link in the person's message is painted in the message's colour", async () => {
  const fg = RGBA.fromHex("#ffffff")
  const config = createTuiResolvedConfig({ theme: { name: "graphite", mode: "light" } })
  const app = await testRender(
    () => (
      <TestTuiContexts>
        <ConfigProvider config={config}>
          <ThemeProvider mode="light" source={emptyThemeSource}>
            <context.Provider
              value={{
                width: 60,
                terminal: { width: 60, height: 3 },
                sessionID: "fixture",
                anchors: createTimelineAnchors(),
                groupExpanded: () => false,
                setGroupExpanded: () => {},
                thinkingMode: () => "show",
                markdownMode: () => "rendered",
                groupExploration: () => true,
                legacyTurns: () => false,
                diffWrapMode: () => "word",
                models: () => [],
                messageIndex: () => undefined,
                config,
                mutatePending: async () => true,
                pendingDelivery: () => undefined,
                find: { pattern: () => undefined, current: () => undefined, counted: () => {}, located: () => {} },
              }}
            >
              <FindText part={{ messageID: "m", partID: "message", text: "see https://example.com now" }} fg={fg} />
            </context.Provider>
          </ThemeProvider>
        </ConfigProvider>
      </TestTuiContexts>
    ),
    { width: 60, height: 3 },
  )
  try {
    await app.renderOnce()
    const link = app.renderer.currentRenderBuffer
      .getSpanLines()
      .flatMap((line) => line.spans)
      .find((span) => span.text.includes("https://example.com"))
    expect(link?.fg.equals(fg)).toBeTrue()
  } finally {
    app.renderer.destroy()
  }
})
