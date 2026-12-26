/** @jsxImportSource @opentui/solid */
import { testRender } from "@opentui/solid"
import { expect, test } from "bun:test"
import { ConfigProvider } from "../src/config"
import { Keymap } from "../src/context/keymap"
import { ThemeProvider } from "../src/context/theme"
import { SessionLocationUnavailable } from "../src/routes/session/location-missing"
import { DialogProvider } from "../src/ui/dialog"
import { ToastProvider } from "../src/ui/toast"
import { cardQuiet, emptyThemeSource, tmpdir } from "./fixture/fixture"
import { TestTuiContexts } from "./fixture/tui-environment"
import { createTuiResolvedConfig } from "./fixture/tui-runtime"

test("the card for a missing folder takes Enter, and neither typed words nor its first half second", async () => {
  await using tmp = await tmpdir()
  const config = createTuiResolvedConfig()
  let moves = 0
  const app = await testRender(
    () => (
      <TestTuiContexts directory={tmp.path} paths={{ home: tmp.path, state: tmp.path, worktree: tmp.path }}>
        <ConfigProvider config={config}>
          <Keymap.Provider>
            <ThemeProvider mode="dark" source={emptyThemeSource}>
              <ToastProvider>
                <DialogProvider>
                  <SessionLocationUnavailable directory={`${tmp.path}/gone`} onMove={() => moves++} />
                </DialogProvider>
              </ToastProvider>
            </ThemeProvider>
          </Keymap.Provider>
        </ConfigProvider>
      </TestTuiContexts>
    ),
    { width: 80, height: 20, kittyKeyboard: true },
  )
  try {
    app.renderer.start()
    await app.waitForFrame((frame) => frame.includes("Session location unavailable"))
    app.mockInput.pressEnter()
    await app.waitForVisualIdle({ quietFrames: 3 })
    expect(moves).toBe(0)
    await cardQuiet()
    await app.mockInput.typeText("yes please")
    app.mockInput.pressEnter()
    await app.waitForVisualIdle({ quietFrames: 3 })
    expect(moves).toBe(0)
    await cardQuiet()
    app.mockInput.pressEnter()
    await app.waitForVisualIdle({ quietFrames: 3 })
    expect(moves).toBe(1)
  } finally {
    app.renderer.destroy()
  }
})
