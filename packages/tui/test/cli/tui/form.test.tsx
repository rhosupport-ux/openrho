/** @jsxImportSource @opentui/solid */
import type { OpenRhoEvent } from "@openrho/client"
import { InputRenderable, TextareaRenderable } from "@opentui/core"
import { testRender } from "@opentui/solid"
import { expect, test } from "bun:test"
import { mkdir } from "node:fs/promises"
import path from "node:path"
import { onMount, Show } from "solid-js"
import { CommandPaletteDialog } from "../../../src/component/command-palette"
import { DialogSessionRename } from "../../../src/component/dialog-session-rename"
import { DataProvider, useData, type FormWithLocation } from "../../../src/context/data"
import { ClientProvider } from "../../../src/context/client"
import { ThemeProvider } from "../../../src/context/theme"
import { Keymap } from "../../../src/context/keymap"
import { ConfigProvider } from "../../../src/config"
import { saveDraft, takeDraft } from "../../../src/component/prompt/draft-stash"
import { emptyPrompt } from "../../../src/prompt/history"
import { DialogProvider, useDialog, type DialogContext } from "../../../src/ui/dialog"
import { ToastProvider } from "../../../src/ui/toast"
import { cardQuiet, pressTimes, emptyThemeSource, tmpdir } from "../../fixture/fixture"
import { TestTuiContexts } from "../../fixture/tui-environment"
import { createTuiResolvedConfig } from "../../fixture/tui-runtime"
import { createApi, createEventStream, createFetch, directory, json } from "../../fixture/tui-client"

async function mountForm(
  root: string,
  width = 80,
  fields?: FormWithLocation["fields"],
  height = 20,
  clipboardText?: string,
  response?: { reply?: 404 | 409; cancel?: 404 | 409; syncFailure?: boolean },
) {
  const state = path.join(root, "state")
  await mkdir(state, { recursive: true })

  const replies: unknown[] = []
  const cancellations: unknown[] = []
  const copied: string[] = []
  let terminal = false
  let formLists = 0
  const events = createEventStream()
  const config = createTuiResolvedConfig()
  const form = {
    id: "frm_test",
    sessionID: "ses_test",
    title: "Authorization required",
    fields: fields ?? [
      {
        key: "authorization",
        type: "external",
        url: "https://example.com/authorize",
        title: "Authorize access",
      },
    ],
  } satisfies FormWithLocation
  const failure = (status: 404 | 409) => {
    terminal = true
    return json(
      {
        _tag: status === 404 ? "FormNotFoundError" : "FormAlreadySettledError",
        id: form.id,
        message: status === 404 ? `Form not found: ${form.id}` : `Form already settled: ${form.id}`,
      },
      { status },
    )
  }
  const transport = createFetch((url, request) => {
    if (url.pathname === "/api/session/ses_test/form" && request.method === "GET")
      return response?.syncFailure && formLists++ > 0
        ? json({ message: "Could not refresh forms" }, { status: 500 })
        : json({ data: terminal ? [] : [form] })
    if (url.pathname === "/api/session/ses_test/form/frm_test/reply")
      return request.json().then((answer) => {
        replies.push(answer)
        return response?.reply ? failure(response.reply) : new Response(null, { status: 204 })
      })
    if (url.pathname === "/api/session/ses_test/form/frm_test" && request.method === "DELETE") {
      cancellations.push(true)
      return response?.cancel ? failure(response.cancel) : new Response(null, { status: 204 })
    }
  }, events)
  const { FormPrompt } = await import("../../../src/routes/session/form")

  function CurrentForm() {
    const data = useData()
    onMount(() => void data.session.form.sync(form.sessionID))
    return (
      <Show when={data.session.form.list(form.sessionID)?.[0]} keyed fallback={<text>Composer ready</text>}>
        {(current) => <FormPrompt form={current} />}
      </Show>
    )
  }

  function Harness() {
    return (
      <TestTuiContexts
        directory={root}
        paths={{
          home: root,
          state,
          worktree: root,
        }}
        clipboard={{
          async read() {
            return clipboardText === undefined ? undefined : { data: clipboardText, mime: "text/plain" }
          },
          write(text) {
            copied.push(text)
            return Promise.resolve()
          },
        }}
      >
        <ConfigProvider config={config}>
          <Keymap.Provider>
            <ClientProvider api={createApi(transport.fetch)}>
              <DataProvider directory={process.cwd()}>
                <ThemeProvider mode="dark" source={emptyThemeSource}>
                  <ToastProvider>
                    <DialogProvider>{response ? <CurrentForm /> : <FormPrompt form={form} />}</DialogProvider>
                  </ToastProvider>
                </ThemeProvider>
              </DataProvider>
            </ClientProvider>
          </Keymap.Provider>
        </ConfigProvider>
      </TestTuiContexts>
    )
  }

  const app = await testRender(() => <Harness />, { width, height, kittyKeyboard: true, targetFps: 240, maxFps: 1000 })
  app.renderer.start()
  await app.waitForFrame((frame) => frame.includes("Authorization required"))
  await cardQuiet()
  return { app, cancellations, copied, replies }
}

function mountRecoveringForm(root: string, response: { reply?: 404 | 409; cancel?: 404 | 409; syncFailure?: boolean }) {
  return mountForm(
    root,
    80,
    [{ key: "target", type: "string", options: [{ value: "staging", label: "Staging" }] }],
    20,
    undefined,
    response,
  )
}

test("restores the composer when terminal-form revalidation fails", async () => {
  await using tmp = await tmpdir()
  const prompt = await mountRecoveringForm(tmp.path, { reply: 404, syncFailure: true })
  try {
    await pressTimes(() => prompt.app.mockInput.pressTab(), 1)
    prompt.app.mockInput.pressEnter()
    await prompt.app.waitForFrame((frame) => frame.includes("Composer ready"))

    expect(prompt.replies).toHaveLength(1)
  } finally {
    prompt.app.renderer.destroy()
  }
})

for (const status of [404] as const) {
  test(`restores the composer after a terminal ${status} reply`, async () => {
    await using tmp = await tmpdir()
    const prompt = await mountRecoveringForm(tmp.path, { reply: status })
    try {
      await pressTimes(() => prompt.app.mockInput.pressTab(), 1)
      prompt.app.mockInput.pressEnter()
      await prompt.app.waitForFrame((frame) => frame.includes("Composer ready"))

      expect(prompt.replies).toHaveLength(1)
      expect(prompt.app.captureCharFrame()).not.toContain("Form not found")
      expect(prompt.app.captureCharFrame()).not.toContain("Form already settled")
    } finally {
      prompt.app.renderer.destroy()
    }
  })

  test(`restores the composer after a terminal ${status} cancellation`, async () => {
    await using tmp = await tmpdir()
    const prompt = await mountRecoveringForm(tmp.path, { cancel: status })
    try {
      prompt.app.mockInput.pressEscape()
      await prompt.app.waitForFrame((frame) => frame.includes("Composer ready"))

      expect(prompt.cancellations).toHaveLength(1)
      expect(prompt.app.captureCharFrame()).not.toContain("Form not found")
      expect(prompt.app.captureCharFrame()).not.toContain("Form already settled")
    } finally {
      prompt.app.renderer.destroy()
    }
  })
}

test("requires explicit acknowledgement before submitting an external field", async () => {
  await using tmp = await tmpdir()
  const prompt = await mountForm(tmp.path)
  try {
    await pressTimes(() => prompt.app.mockInput.pressTab(), 2)
    await prompt.app.waitForFrame((frame) => frame.includes("(acknowledgement required)"))
    await pressTimes(() => prompt.app.mockInput.pressTab(), 1)
    prompt.app.mockInput.pressEnter()
    await prompt.app.waitForFrame((frame) => frame.includes("External action must be acknowledged"))
    expect(prompt.replies).toEqual([])

    prompt.app.mockInput.pressTab({ shift: true })
    await Bun.sleep(170)
    prompt.app.mockInput.pressTab({ shift: true })
    await prompt.app.waitForFrame((frame) => frame.includes("https://example.com/authorize"))
    await Bun.sleep(170)
    prompt.app.mockInput.pressTab()
    await prompt.app.waitForFrame((frame) => frame.includes("› Open the link"))
    prompt.app.mockInput.pressKey("c")
    await prompt.app.waitForFrame((frame) => frame.includes("I finished"))
    await cardQuiet()
    expect(prompt.copied).toEqual(["https://example.com/authorize"])
    expect(prompt.replies).toEqual([])

    prompt.app.mockInput.pressEnter()
    await prompt.app.waitForFrame((frame) => frame.includes("Acknowledged"))
    expect(prompt.replies).toEqual([])

    await pressTimes(() => prompt.app.mockInput.pressTab(), 1)
    prompt.app.mockInput.pressEnter()
    await prompt.app.waitFor(() => prompt.replies.length === 1)
    expect(prompt.replies).toEqual([{ answer: { authorization: true } }])
  } finally {
    prompt.app.renderer.destroy()
  }
})

test("includes external acknowledgements in progress", async () => {
  await using tmp = await tmpdir()
  const prompt = await mountForm(tmp.path, 32)
  try {
    expect(prompt.app.captureCharFrame()).toContain("0/1")
    expect(prompt.replies).toEqual([])
  } finally {
    prompt.app.renderer.destroy()
  }
})

test("shows a compact confirmation summary", async () => {
  await using tmp = await tmpdir()
  const prompt = await mountForm(tmp.path, 80, [
    {
      key: "targets",
      type: "multiselect",
      options: [{ value: "staging", label: "Staging" }],
    },
  ])
  try {
    await pressTimes(() => prompt.app.mockInput.pressTab(), 1)
    prompt.app.mockInput.pressEnter()
    await pressTimes(() => prompt.app.mockInput.pressTab(), 1)
    await prompt.app.waitForFrame((frame) => frame.includes("Enter to submit"))

    const frame = prompt.app.captureCharFrame()
    expect(frame).not.toContain("Review")
    expect(frame).not.toContain("Submit answers")
    await pressTimes(() => prompt.app.mockInput.pressTab(), 1)
    prompt.app.mockInput.pressEnter()
    await prompt.app.waitFor(() => prompt.replies.length === 1)
    expect(prompt.replies).toEqual([{ answer: { targets: ["staging"] } }])
  } finally {
    prompt.app.renderer.destroy()
  }
})

test("confirmation fits wrapped answers before offering scroll", async () => {
  await using tmp = await tmpdir()
  const prompt = await mountForm(
    tmp.path,
    48,
    [
      {
        key: "targets",
        title: "Include",
        type: "multiselect",
        options: [
          {
            value: "a very long selected deliverable that wraps",
            label: "A very long selected deliverable that wraps",
          },
        ],
      },
      {
        key: "priority",
        title: "Priority",
        type: "multiselect",
        options: [{ value: "now", label: "Now" }],
      },
    ],
    40,
  )
  try {
    expect(prompt.app.captureCharFrame()).toContain("Include  Priority  Submit")
    await pressTimes(() => prompt.app.mockInput.pressTab(), 1)
    prompt.app.mockInput.pressEnter()
    await pressTimes(() => prompt.app.mockInput.pressTab(), 2)
    prompt.app.mockInput.pressEnter()
    await pressTimes(() => prompt.app.mockInput.pressTab(), 1)
    await prompt.app.waitForFrame((frame) => frame.includes("Priority: Now") && frame.includes("Enter to"))

    const frame = prompt.app.captureCharFrame()
    expect(frame).not.toContain("↑↓ scroll")
    const lines = frame.split("\n")
    expect(lines.findIndex((line) => line.includes("Enter to"))).toBeLessThan(20)
  } finally {
    prompt.app.renderer.destroy()
  }
})

test("pasting on a custom choice opens its editor without submitting", async () => {
  await using tmp = await tmpdir()
  const prompt = await mountForm(tmp.path, 80, [
    {
      key: "target",
      type: "string",
      options: [{ value: "staging", label: "Staging" }],
      custom: true,
    },
  ])
  try {
    await prompt.app.mockInput.pasteBracketedText("production\nwest")
    await prompt.app.waitFor(() => prompt.app.renderer.currentFocusedEditor?.plainText === "production\nwest")

    await prompt.app.waitForFrame((frame) => frame.includes("production"))
    expect(prompt.app.captureCharFrame()).not.toContain("Type your own answer")
    expect(prompt.replies).toEqual([])
  } finally {
    prompt.app.renderer.destroy()
  }
})

test("pasting in an active custom editor inserts at the cursor", async () => {
  await using tmp = await tmpdir()
  const prompt = await mountForm(tmp.path, 80, [
    {
      key: "target",
      type: "string",
      options: [{ value: "staging", label: "Staging" }],
      custom: true,
    },
  ])
  try {
    await pressTimes(() => prompt.app.mockInput.pressTab(), 2)
    prompt.app.mockInput.pressEnter()
    await prompt.app.waitFor(() => prompt.app.renderer.currentFocusedEditor !== null)
    await prompt.app.mockInput.typeText("prodwest")
    const editor = prompt.app.renderer.currentFocusedEditor
    if (editor) editor.cursorOffset = 4

    await prompt.app.mockInput.pasteBracketedText("uction ")
    await prompt.app.waitFor(() => prompt.app.renderer.currentFocusedEditor?.plainText === "production west")
    await prompt.app.mockInput.typeText("!")

    expect(prompt.app.renderer.currentFocusedEditor?.plainText).toBe("production !west")
    expect(prompt.replies).toEqual([])
  } finally {
    prompt.app.renderer.destroy()
  }
})

test("clipboard shortcut opens a custom choice editor without submitting", async () => {
  await using tmp = await tmpdir()
  const prompt = await mountForm(
    tmp.path,
    80,
    [
      {
        key: "target",
        type: "string",
        options: [{ value: "staging", label: "Staging" }],
        custom: true,
      },
    ],
    20,
    "production\nwest",
  )
  try {
    prompt.app.mockInput.pressKey("v", { ctrl: true })
    await prompt.app.waitFor(() => prompt.app.renderer.currentFocusedEditor?.plainText === "production\nwest")

    await prompt.app.waitForFrame((frame) => frame.includes("production"))
    expect(prompt.app.captureCharFrame()).not.toContain("Type your own answer")
    expect(prompt.replies).toEqual([])
  } finally {
    prompt.app.renderer.destroy()
  }
})

test("typing a custom multiselect answer selects it before commit", async () => {
  await using tmp = await tmpdir()
  const prompt = await mountForm(tmp.path, 80, [
    {
      key: "targets",
      type: "multiselect",
      options: [{ value: "staging", label: "Staging" }],
      custom: true,
      minItems: 1,
    },
  ])
  try {
    await pressTimes(() => prompt.app.mockInput.pressTab(), 2)
    prompt.app.mockInput.pressEnter()
    await prompt.app.waitFor(() => prompt.app.renderer.currentFocusedEditor !== null)
    await prompt.app.mockInput.typeText("production")
    await prompt.app.waitForFrame((frame) => frame.includes("[✓] production"))

    expect(prompt.replies).toEqual([])
  } finally {
    prompt.app.renderer.destroy()
  }
})

test("up leaves a custom editor only from its first visual line", async () => {
  await using tmp = await tmpdir()
  const prompt = await mountForm(tmp.path, 80, [
    {
      key: "targets",
      type: "multiselect",
      options: [{ value: "staging", label: "Staging" }],
      custom: true,
    },
  ])
  try {
    await pressTimes(() => prompt.app.mockInput.pressTab(), 2)
    prompt.app.mockInput.pressEnter()
    await prompt.app.waitFor(() => prompt.app.renderer.currentFocusedEditor !== null)
    const editor = prompt.app.renderer.currentFocusedEditor
    editor?.setText("production\nwest")
    if (editor) editor.cursorOffset = editor.plainText.length
    await prompt.app.waitFor(() => prompt.app.renderer.currentFocusedEditor?.visualCursor.visualRow === 1)

    prompt.app.mockInput.pressArrow("up")
    await prompt.app.waitFor(() => prompt.app.renderer.currentFocusedEditor?.visualCursor.visualRow === 0)
    expect(prompt.app.renderer.currentFocusedEditor).not.toBeNull()

    prompt.app.mockInput.pressArrow("up")
    await prompt.app.waitFor(() => prompt.app.renderer.currentFocusedEditor === null)
    await pressTimes(() => prompt.app.mockInput.pressTab(), 1)
    prompt.app.mockInput.pressEnter()
    await prompt.app.waitForFrame((frame) => frame.includes("[✓] Staging"))
  } finally {
    prompt.app.renderer.destroy()
  }
})

test("typing on the highlighted custom option opens it without losing burst input", async () => {
  await using tmp = await tmpdir()
  const prompt = await mountForm(tmp.path, 80, [
    {
      key: "targets",
      type: "multiselect",
      options: [{ value: "staging", label: "Staging" }],
      custom: true,
    },
  ])
  try {
    await pressTimes(() => prompt.app.mockInput.pressTab(), 2)
    await prompt.app.mockInput.typeText("production target")
    await prompt.app.waitFor(() => prompt.app.renderer.currentFocusedEditor?.plainText === "production target")
    await prompt.app.waitForFrame((frame) => frame.includes("[✓] production target"))

    expect(prompt.replies).toEqual([])
  } finally {
    prompt.app.renderer.destroy()
  }
})

test("enter on an empty custom multiselect option clearly enters editing", async () => {
  await using tmp = await tmpdir()
  const prompt = await mountForm(tmp.path, 80, [
    {
      key: "targets",
      type: "multiselect",
      options: [{ value: "staging", label: "Staging" }],
      custom: true,
      minItems: 1,
    },
  ])
  try {
    await pressTimes(() => prompt.app.mockInput.pressTab(), 2)
    await prompt.app.waitForFrame((frame) => frame.includes("› [ ] Type your own answer"))

    prompt.app.mockInput.pressEnter()
    await prompt.app.waitFor(() => prompt.app.renderer.currentFocusedEditor !== null)
    await prompt.app.waitForFrame((frame) => frame.includes("[✓] Type your own answer") && frame.includes("enter done"))
    expect(prompt.app.captureCharFrame()).toContain("esc close")
    expect(prompt.app.captureCharFrame()).not.toContain("Tab to choose")

    prompt.app.mockInput.pressEscape()
    await prompt.app.waitFor(() => prompt.app.renderer.currentFocusedEditor === null)
    await prompt.app.waitForFrame((frame) => frame.includes("[ ] Type your own answer"))

    prompt.app.mockInput.pressEnter()
    await prompt.app.waitFor(() => prompt.app.renderer.currentFocusedEditor !== null)
    prompt.app.mockInput.pressEnter()
    await prompt.app.waitFor(() => prompt.app.renderer.currentFocusedEditor === null)
    await prompt.app.waitForFrame((frame) => frame.includes("[ ] Type your own answer"))
    expect(prompt.app.captureCharFrame()).not.toContain("Select at least")

    expect(prompt.replies).toEqual([])
  } finally {
    prompt.app.renderer.destroy()
  }
})

test("defers multiselect validation until submission", async () => {
  await using tmp = await tmpdir()
  const prompt = await mountForm(tmp.path, 80, [
    {
      key: "targets",
      type: "multiselect",
      options: [{ value: "staging", label: "Staging" }],
      required: true,
      minItems: 1,
    },
    {
      key: "priority",
      type: "multiselect",
      options: [{ value: "now", label: "Now" }],
    },
  ])
  try {
    await pressTimes(() => prompt.app.mockInput.pressTab(), 1)
    prompt.app.mockInput.pressEnter()
    await cardQuiet()
    prompt.app.mockInput.pressEnter()
    await pressTimes(() => prompt.app.mockInput.pressTab(), 1)
    await prompt.app.waitForFrame((frame) => frame.includes("[ ] Now"))
    expect(prompt.app.captureCharFrame()).not.toContain("Select at least")

    await pressTimes(() => prompt.app.mockInput.pressTab(), 3)
    prompt.app.mockInput.pressEnter()
    await prompt.app.waitForFrame((frame) => frame.includes("Select at least"))
    expect(prompt.replies).toEqual([])
  } finally {
    prompt.app.renderer.destroy()
  }
})

test("submits an optional empty multiselect as an omitted answer", async () => {
  await using tmp = await tmpdir()
  const prompt = await mountForm(tmp.path, 80, [
    {
      key: "targets",
      type: "multiselect",
      options: [{ value: "staging", label: "Staging" }],
      minItems: 1,
    },
    {
      key: "priority",
      type: "multiselect",
      options: [{ value: "now", label: "Now" }],
    },
  ])
  try {
    await pressTimes(() => prompt.app.mockInput.pressTab(), 1)
    prompt.app.mockInput.pressEnter()
    await cardQuiet()
    prompt.app.mockInput.pressEnter()
    await pressTimes(() => prompt.app.mockInput.pressTab(), 2)
    prompt.app.mockInput.pressEnter()
    await pressTimes(() => prompt.app.mockInput.pressTab(), 2)
    prompt.app.mockInput.pressEnter()

    await prompt.app.waitFor(() => prompt.replies.length === 1)
    expect(prompt.replies).toEqual([{ answer: { priority: ["now"] } }])
  } finally {
    prompt.app.renderer.destroy()
  }
})

test("typing a custom single-select answer selects it without submitting", async () => {
  await using tmp = await tmpdir()
  const prompt = await mountForm(tmp.path, 80, [
    {
      key: "target",
      type: "string",
      options: [{ value: "staging", label: "Staging" }],
      custom: true,
    },
  ])
  try {
    await pressTimes(() => prompt.app.mockInput.pressTab(), 2)
    prompt.app.mockInput.pressEnter()
    await prompt.app.waitFor(() => prompt.app.renderer.currentFocusedEditor !== null)
    await prompt.app.mockInput.typeText("production")
    await prompt.app.waitForFrame((frame) => frame.includes("production"))

    expect(prompt.replies).toEqual([])
  } finally {
    prompt.app.renderer.destroy()
  }
})

test("committing a custom multiselect answer keeps one editable custom row", async () => {
  await using tmp = await tmpdir()
  const prompt = await mountForm(tmp.path, 80, [
    {
      key: "targets",
      type: "multiselect",
      options: [{ value: "staging", label: "Staging" }],
      custom: true,
    },
  ])
  try {
    await prompt.app.mockInput.pasteBracketedText("production")
    await prompt.app.waitFor(() => prompt.app.renderer.currentFocusedEditor?.plainText === "production")
    prompt.app.mockInput.pressEnter()
    await prompt.app.waitForFrame((frame) => frame.includes("› [✓] production"))

    const frame = prompt.app.captureCharFrame()
    expect(frame).not.toContain("Type your own answer")
    expect(frame.split("[").length).toBe(3)
    expect(prompt.replies).toEqual([])
  } finally {
    prompt.app.renderer.destroy()
  }
})

test("text fields retain default paste behavior", async () => {
  await using tmp = await tmpdir()
  const prompt = await mountForm(tmp.path, 80, [{ key: "notes", type: "string" }])
  try {
    await prompt.app.mockInput.pasteBracketedText("normal paste")

    expect(prompt.app.renderer.currentFocusedEditor?.plainText).toBe("normal paste")
    expect(prompt.replies).toEqual([])
  } finally {
    prompt.app.renderer.destroy()
  }
})

test("ctrl+c clears a text field before cancelling its form", async () => {
  await using tmp = await tmpdir()
  const prompt = await mountForm(tmp.path, 80, [{ key: "notes", type: "string" }])

  try {
    await prompt.app.mockInput.typeText("draft answer")
    await prompt.app.waitFor(() => prompt.app.renderer.currentFocusedEditor?.plainText === "draft answer")

    prompt.app.mockInput.pressKey("c", { ctrl: true })
    await prompt.app.waitFor(() => prompt.app.renderer.currentFocusedEditor?.plainText === "")
    expect(prompt.cancellations).toEqual([])

    prompt.app.mockInput.pressKey("c", { ctrl: true })
    await prompt.app.waitFor(() => prompt.cancellations.length === 1)
  } finally {
    prompt.app.renderer.destroy()
  }
})

test("pasting on a choice without custom answers does not open an editor", async () => {
  await using tmp = await tmpdir()
  const prompt = await mountForm(tmp.path, 80, [
    {
      key: "target",
      type: "string",
      options: [{ value: "staging", label: "Staging" }],
    },
  ])
  try {
    await prompt.app.mockInput.pasteBracketedText("production")

    expect(prompt.app.renderer.currentFocusedEditor).toBeNull()
    expect(prompt.app.captureCharFrame()).not.toContain("production")
    expect(prompt.replies).toEqual([])
  } finally {
    prompt.app.renderer.destroy()
  }
})

test("space ticks nothing and lets go of the option that was chosen", async () => {
  await using tmp = await tmpdir()
  const prompt = await mountForm(tmp.path, 80, [
    {
      key: "targets",
      type: "multiselect",
      options: [
        { value: "staging", label: "Staging" },
        { value: "production", label: "Production" },
      ],
    },
  ])
  try {
    await pressTimes(() => prompt.app.mockInput.pressTab(), 1)
    await prompt.app.waitForFrame((frame) => frame.includes("› [ ] Staging"))
    prompt.app.mockInput.pressKey(" ")
    await cardQuiet()
    prompt.app.mockInput.pressEnter()
    await prompt.app.waitForVisualIdle({ quietFrames: 3 })
    expect(prompt.app.captureCharFrame()).toContain("  [ ] Staging")
    expect(prompt.app.captureCharFrame()).not.toContain("✓")
    expect(prompt.replies).toEqual([])
  } finally {
    prompt.app.renderer.destroy()
  }
})

test("keeps a visible space between a multiselect marker and wrapped label", async () => {
  await using tmp = await tmpdir()
  const prompt = await mountForm(tmp.path, 58, [
    {
      key: "targets",
      type: "multiselect",
      options: [
        {
          value: "responsive verification across narrow and wide terminal layouts",
          label: "Responsive verification across narrow and wide terminal layouts",
        },
      ],
    },
  ])
  try {
    await pressTimes(() => prompt.app.mockInput.pressTab(), 1)
    prompt.app.mockInput.pressEnter()
    await prompt.app.waitForFrame((frame) => frame.includes("[✓] Responsive verification"))
  } finally {
    prompt.app.renderer.destroy()
  }
})

test("a space opens no own answer", async () => {
  await using tmp = await tmpdir()
  const prompt = await mountForm(tmp.path, 80, [
    {
      key: "targets",
      type: "multiselect",
      options: [{ value: "staging", label: "Staging" }],
      custom: true,
    },
  ])
  try {
    await pressTimes(() => prompt.app.mockInput.pressTab(), 2)
    prompt.app.mockInput.pressKey(" ")

    await prompt.app.waitForVisualIdle({ quietFrames: 3 })
    expect(prompt.app.renderer.currentFocusedEditor).toBeNull()
    expect(prompt.app.captureCharFrame()).toContain("[ ] Type your own answer")
    expect(prompt.replies).toEqual([])
  } finally {
    prompt.app.renderer.destroy()
  }
})

test("space does not select a single-choice option", async () => {
  await using tmp = await tmpdir()
  const prompt = await mountForm(tmp.path, 80, [
    {
      key: "target",
      type: "string",
      options: [{ value: "staging", label: "Staging" }],
    },
  ])
  try {
    prompt.app.mockInput.pressKey(" ")
    expect(prompt.app.captureCharFrame()).not.toContain("Staging ✓")
    expect(prompt.replies).toEqual([])
  } finally {
    prompt.app.renderer.destroy()
  }
})

async function mountDialogForm(root: string) {
  const state = path.join(root, "state")
  await mkdir(state, { recursive: true })

  const replies: unknown[] = []
  const cancellations: unknown[] = []
  const renames: unknown[] = []
  const events = createEventStream()
  const config = createTuiResolvedConfig({ animations: false })
  let dialog!: DialogContext

  const formID = `frm_${crypto.randomUUID()}`
  const transport = createFetch((url, request) => {
    if (url.pathname === "/api/session/ses_test" && request.method === "PATCH")
      return request.json().then((body) => {
        renames.push(body)
        return new Response(null, { status: 204 })
      })
    if (url.pathname === "/api/session/ses_test/form" && request.method === "GET") return json({ data: [] })
    if (url.pathname === `/api/session/ses_test/form/${formID}/reply`)
      return request.json().then((answer) => {
        replies.push(answer)
        events.emit({
          id: "evt_form_replied",
          created: 2,
          type: "form.replied",
          location: { directory },
          data: { id: formID, sessionID: "ses_test", answer: answer.answer },
        })
        return new Response(null, { status: 204 })
      })
    if (url.pathname === `/api/session/ses_test/form/${formID}` && request.method === "DELETE") {
      cancellations.push(true)
      events.emit({
        id: "evt_form_cancelled",
        created: 2,
        type: "form.cancelled",
        location: { directory },
        data: { id: formID, sessionID: "ses_test" },
      })
      return new Response(null, { status: 204 })
    }
  }, events)
  const { FormPrompt } = await import("../../../src/routes/session/form")

  function Scene() {
    const data = useData()
    dialog = useDialog()
    onMount(() => void data.session.form.sync("ses_test"))
    return (
      <box height="100%" justifyContent="flex-end">
        <Show when={data.session.form.list("ses_test")?.[0]} keyed fallback={<text>Composer ready</text>}>
          {(current) => <FormPrompt form={current} />}
        </Show>
      </box>
    )
  }

  const app = await testRender(
    () => (
      <TestTuiContexts directory={directory} paths={{ home: root, state, worktree: directory }}>
        <ConfigProvider config={config}>
          <Keymap.Provider>
            <ClientProvider api={createApi(transport.fetch)}>
              <DataProvider directory={directory}>
                <ThemeProvider mode="dark" source={emptyThemeSource}>
                  <ToastProvider>
                    <DialogProvider>
                      <Scene />
                    </DialogProvider>
                  </ToastProvider>
                </ThemeProvider>
              </DataProvider>
            </ClientProvider>
          </Keymap.Provider>
        </ConfigProvider>
      </TestTuiContexts>
    ),
    { width: 80, height: 30, kittyKeyboard: true, targetFps: 240, maxFps: 1000 },
  )
  app.renderer.start()
  await app.waitForFrame((frame) => frame.includes("Composer ready"))

  const ask = (fields: Extract<OpenRhoEvent, { type: "form.created" }>["data"]["form"]["fields"]) =>
    events.emit({
      id: "evt_form_created",
      created: 1,
      type: "form.created",
      location: { directory },
      data: {
        form: {
          id: formID,
          sessionID: "ses_test",
          title: "Question",
          fields,
        },
      },
    })

  return { app, ask, cancellations, dialog: () => dialog, renames, replies }
}

test("arriving choice question keeps focus with an open rename dialog until it closes", async () => {
  await using tmp = await tmpdir()
  const scene = await mountDialogForm(tmp.path)
  try {
    DialogSessionRename.show(scene.dialog(), "ses_test", "Initial")
    await scene.app.waitForFrame(
      (frame) =>
        frame.includes("Rename session") && scene.app.renderer.currentFocusedRenderable instanceof TextareaRenderable,
    )

    scene.ask([
      {
        key: "approach",
        type: "string",
        description: "Which approach should I take?",
        options: [
          { value: "a", label: "Option A" },
          { value: "b", label: "Option B" },
        ],
        custom: true,
      },
    ])
    await scene.app.waitForFrame((frame) => frame.includes("Option A"))

    await scene.app.mockInput.typeText(" 2")
    scene.app.mockInput.pressArrow("down")
    scene.app.mockInput.pressEnter()
    await scene.app.waitForFrame((frame) => !frame.includes("Rename session"))

    expect(scene.renames).toEqual([{ title: "Initial 2" }])
    expect(scene.replies).toEqual([])
    expect(scene.cancellations).toEqual([])

    await cardQuiet()
    await pressTimes(() => scene.app.mockInput.pressTab(), 2)
    scene.app.mockInput.pressEnter()
    await scene.app.waitFor(() => scene.replies.length === 1)
    expect(scene.replies).toEqual([{ answer: { approach: "b" } }])
  } finally {
    scene.app.renderer.destroy()
  }
})

test("arriving text question does not steal editor focus from an open rename dialog", async () => {
  await using tmp = await tmpdir()
  const scene = await mountDialogForm(tmp.path)
  try {
    DialogSessionRename.show(scene.dialog(), "ses_test", "Draft")
    await scene.app.waitForFrame(
      (frame) =>
        frame.includes("Rename session") && scene.app.renderer.currentFocusedRenderable instanceof TextareaRenderable,
    )

    scene.ask([{ key: "notes", type: "string", description: "Explain why" }])
    await scene.app.waitForFrame((frame) => frame.includes("Explain why"))

    await scene.app.mockInput.typeText(" title")
    scene.app.mockInput.pressEnter()
    await scene.app.waitForFrame(
      (frame) =>
        !frame.includes("Rename session") && scene.app.renderer.currentFocusedRenderable instanceof TextareaRenderable,
    )

    expect(scene.renames).toEqual([{ title: "Draft title" }])
    expect(scene.replies).toEqual([])

    await scene.app.mockInput.typeText("because")
    await cardQuiet()
    scene.app.mockInput.pressEnter()
    await scene.app.waitForFrame((frame) => frame.includes("Enter to submit"))
    await pressTimes(() => scene.app.mockInput.pressTab(), 1)
    scene.app.mockInput.pressEnter()
    await scene.app.waitFor(() => scene.replies.length === 1)
    expect(scene.replies).toEqual([{ answer: { notes: "because" } }])
  } finally {
    scene.app.renderer.destroy()
  }
})

test("escape closes an open command palette instead of cancelling an arriving question", async () => {
  await using tmp = await tmpdir()
  const scene = await mountDialogForm(tmp.path)
  try {
    scene.dialog().replace(() => <CommandPaletteDialog />)
    await scene.app.waitForFrame(
      (frame) => frame.includes("Commands") && scene.app.renderer.currentFocusedRenderable instanceof InputRenderable,
    )

    scene.ask([
      {
        key: "approach",
        type: "string",
        options: [
          { value: "a", label: "Option A" },
          { value: "b", label: "Option B" },
        ],
      },
    ])
    await scene.app.waitForFrame((frame) => frame.includes("Option A"))

    scene.app.mockInput.pressEscape()
    await scene.app.waitForFrame((frame) => !frame.includes("Commands"))
    expect(scene.cancellations).toEqual([])
    expect(scene.app.captureCharFrame()).toContain("Option A")

    await cardQuiet()
    await pressTimes(() => scene.app.mockInput.pressTab(), 1)
    scene.app.mockInput.pressEnter()
    await scene.app.waitFor(() => scene.replies.length === 1)
    expect(scene.replies).toEqual([{ answer: { approach: "a" } }])
  } finally {
    scene.app.renderer.destroy()
  }
})

test.each(["ask 1", "2 hours", "yes please"])('typing "%s" while a question opens answers nothing', async (text) => {
  await using tmp = await tmpdir()
  const scene = await mountDialogForm(tmp.path)
  try {
    scene.ask([{ key: "sure", type: "boolean", description: "Delete the old photos?" }])
    await scene.app.waitForFrame((frame) => frame.includes("Delete the old photos?"))
    await scene.app.mockInput.typeText(text)
    for (let press = 0; press < 20; press++) {
      scene.app.mockInput.pressEnter()
      await Bun.sleep(30)
    }
    expect(scene.replies).toEqual([])
    expect(scene.cancellations).toEqual([])

    // Nothing is chosen until Tab.
    await cardQuiet()
    scene.app.mockInput.pressEnter()
    await scene.app.waitForVisualIdle({ quietFrames: 3 })
    expect(scene.replies).toEqual([])
    await pressTimes(() => scene.app.mockInput.pressTab(), 1)
    scene.app.mockInput.pressEnter()
    await scene.app.waitFor(() => scene.replies.length === 1)
    expect(scene.replies).toEqual([{ answer: { sure: false } }])
  } finally {
    scene.app.renderer.destroy()
  }
})

const wipe = "Delete the old photos?"
const choices = [
  { value: "yes", label: "Yes, delete them" },
  { value: "no", label: "No, keep them" },
]
const questions = [
  { name: "yes or no", fields: [{ key: "go", type: "boolean", title: wipe }] },
  { name: "a preset yes", fields: [{ key: "go", type: "boolean", title: wipe, default: true }] },
  { name: "choices", fields: [{ key: "go", type: "string", title: wipe, options: choices }] },
  { name: "a preset choice", fields: [{ key: "go", type: "string", title: wipe, options: choices, default: "yes" }] },
  { name: "choices and an own answer", fields: [{ key: "go", type: "string", title: wipe, options: choices, custom: true }] },
  { name: "preset ticks", fields: [{ key: "go", type: "multiselect", title: wipe, options: choices, default: ["yes"] }] },
  {
    name: "a page of a connector to open",
    fields: [{ key: "go", type: "external", url: "https://example.com/authorize", title: "Authorize access" }],
  },
  {
    name: "two fields, the first a preset yes",
    fields: [
      { key: "go", type: "boolean", title: wipe, default: true },
      { key: "why", type: "string", title: "Why" },
    ],
  },
] satisfies { name: string; fields: FormWithLocation["fields"] }[]

for (const { name, fields } of questions) {
  const own = name.includes("own answer")

  test(`${name}: nothing is chosen until Tab, whatever else is pressed before Enter`, async () => {
    await using tmp = await tmpdir()
    const prompt = await mountForm(tmp.path, 80, fields)
    const input = prompt.app.mockInput
    const enter = async () => {
      await cardQuiet()
      input.pressEnter()
      await prompt.app.waitForVisualIdle({ quietFrames: 3 })
      expect(prompt.replies).toEqual([])
      expect(prompt.app.captureCharFrame()).not.toMatch(/›|✓/)
      if (!prompt.app.renderer.currentFocusedEditor)
        expect(prompt.app.captureCharFrame()).toContain("Choose with Tab first")
    }
    try {
      await enter()
      for (const direction of ["up", "down", "left", "right"] as const) {
        await pressTimes(() => input.pressArrow(direction), 3)
        await enter()
      }
      for (const key of ["HOME", "END", " "] as const) {
        input.pressKey(key)
        await enter()
      }
      if (own) return
      for (const text of ["1", "2", "hjkl", "please make the header blue"]) {
        await input.typeText(text)
        await enter()
      }
      await input.pasteBracketedText("yes\n")
      input.pressEnter()
      await enter()
      // A letter lets go of what Tab had chosen.
      await pressTimes(() => input.pressTab(), 1)
      await prompt.app.waitForFrame((frame) => frame.includes("› "))
      await input.typeText("wait")
      await enter()
    } finally {
      prompt.app.renderer.destroy()
    }
  }, 30_000)

  test(`${name}: Tab held down chooses nothing`, async () => {
    for (const repeat of [33, 90, 110]) {
      await using tmp = await tmpdir()
      const prompt = await mountForm(tmp.path, 80, fields)
      try {
        prompt.app.mockInput.pressTab()
        await Bun.sleep(400)
        for (let press = 0; press < 8; press++) {
          prompt.app.mockInput.pressTab()
          await Bun.sleep(repeat)
        }
        prompt.app.mockInput.pressEnter()
        await prompt.app.waitForVisualIdle({ quietFrames: 3 })
        expect(prompt.replies).toEqual([])
        expect(prompt.app.captureCharFrame()).not.toContain("I finished")
      } finally {
        prompt.app.renderer.destroy()
      }
    }
  }, 30_000)
}

test("words typed at a question with an own answer go into it, and only Enter there sends them", async () => {
  await using tmp = await tmpdir()
  const prompt = await mountForm(tmp.path, 80, questions[4]!.fields)
  try {
    await prompt.app.mockInput.typeText("please make the header blue")
    await prompt.app.waitFor(
      () => prompt.app.renderer.currentFocusedEditor?.plainText === "please make the header blue",
    )
    expect(prompt.replies).toEqual([])
    prompt.app.mockInput.pressEnter()
    await prompt.app.waitFor(() => prompt.replies.length === 1)
    expect(prompt.replies).toEqual([{ answer: { go: "please make the header blue" } }])
  } finally {
    prompt.app.renderer.destroy()
  }
})

test("a sentence under way when a question with an own answer opens is kept there, unsent", async () => {
  await using tmp = await tmpdir()
  const scene = await mountDialogForm(tmp.path)
  try {
    scene.ask(questions[4]!.fields)
    await scene.app.waitForFrame((frame) => frame.includes(wipe))
    await scene.app.mockInput.typeText("the header blue")
    scene.app.mockInput.pressEnter()
    await scene.app.waitForVisualIdle({ quietFrames: 3 })
    expect(scene.replies).toEqual([])
    expect(scene.app.renderer.currentFocusedEditor?.plainText).toBe("the header blue")
  } finally {
    scene.app.renderer.destroy()
  }
})

test("Tab walks a yes or no question from nothing to No to Yes and stays there; Shift+Tab goes back", async () => {
  await using tmp = await tmpdir()
  const prompt = await mountForm(tmp.path, 80, questions[0]!.fields)
  const chosen = () => prompt.app.captureCharFrame().match(/› (\S+)/)?.[1]
  try {
    expect(prompt.app.captureCharFrame()).toContain("Tab to choose, Enter to answer")
    for (const answer of ["No", "Yes", "Yes"]) {
      await pressTimes(() => prompt.app.mockInput.pressTab(), 1)
      await prompt.app.waitForVisualIdle({ quietFrames: 3 })
      expect(chosen()).toBe(answer)
    }
    prompt.app.mockInput.pressTab({ shift: true })
    await prompt.app.waitFor(() => chosen() === "No")
    await Bun.sleep(170)
    prompt.app.mockInput.pressTab()
    await prompt.app.waitFor(() => chosen() === "Yes")
    prompt.app.mockInput.pressEnter()
    await prompt.app.waitFor(() => prompt.replies.length === 1)
    expect(prompt.replies).toEqual([{ answer: { go: true } }])
  } finally {
    prompt.app.renderer.destroy()
  }
}, 20_000)

test("a click chooses and Enter gives it; a click too early, or a mouse passing over, chooses nothing", async () => {
  await using tmp = await tmpdir()
  const scene = await mountDialogForm(tmp.path)
  try {
    scene.ask(questions[2]!.fields)
    const lines = (await scene.app.waitForFrame((frame) => frame.includes("Yes, delete"))).split("\n")
    const row = lines.findIndex((line) => line.includes("Yes, delete"))
    const column = lines[row]!.indexOf("Yes, delete") + 1
    await scene.app.mockMouse.click(column, row)
    await cardQuiet()
    await scene.app.mockMouse.moveTo(column, row + 1)
    await scene.app.mockMouse.moveTo(column, row)
    scene.app.mockInput.pressEnter()
    await scene.app.waitForVisualIdle({ quietFrames: 3 })
    expect(scene.replies).toEqual([])
    await scene.app.mockMouse.click(column, row)
    await scene.app.waitForFrame((frame) => frame.includes("› Yes, delete"))
    expect(scene.replies).toEqual([])
    await Bun.sleep(170)
    scene.app.mockInput.pressEnter()
    await scene.app.waitFor(() => scene.replies.length === 1)
    expect(scene.replies).toEqual([{ answer: { go: "yes" } }])
  } finally {
    scene.app.renderer.destroy()
  }
})

test("Enter pressed on and on answers one question, not the next one, and does not send the form", async () => {
  await using tmp = await tmpdir()
  const prompt = await mountForm(tmp.path, 80, [
    { key: "first", type: "boolean", title: "First" },
    { key: "second", type: "boolean", title: "Second" },
  ])
  try {
    await pressTimes(() => prompt.app.mockInput.pressTab(), 1)
    await pressTimes(() => prompt.app.mockInput.pressEnter(), 3)
    expect(prompt.app.captureCharFrame()).toContain("Tab to choose")
    await pressTimes(() => prompt.app.mockInput.pressTab(), 1)
    await pressTimes(() => prompt.app.mockInput.pressEnter(), 4)
    await prompt.app.waitForFrame((frame) => frame.includes("Enter to submit"))
    expect(prompt.replies).toEqual([])
    await pressTimes(() => prompt.app.mockInput.pressTab(), 1)
    prompt.app.mockInput.pressEnter()
    await prompt.app.waitFor(() => prompt.replies.length === 1)
    expect(prompt.replies).toEqual([{ answer: { first: false, second: false } }])
  } finally {
    prompt.app.renderer.destroy()
  }
}, 20_000)

test("a preset text goes along as it stands; a preset choice nobody took is left out", async () => {
  await using tmp = await tmpdir()
  const prompt = await mountForm(tmp.path, 80, [
    { key: "name", type: "string", title: "Name", default: "shop" },
    { key: "count", type: "integer", title: "Count", default: 3 },
    { key: "wipe", type: "boolean", title: "Wipe", default: true },
  ])
  try {
    prompt.app.mockInput.pressEnter()
    await Bun.sleep(170)
    prompt.app.mockInput.pressEnter()
    await prompt.app.waitForFrame((frame) => frame.includes("Yes (suggested)"))
    await pressTimes(() => prompt.app.mockInput.pressTab(), 3)
    await prompt.app.waitForFrame((frame) => frame.includes("Wipe: (not answered)"))
    await pressTimes(() => prompt.app.mockInput.pressTab(), 1)
    prompt.app.mockInput.pressEnter()
    await prompt.app.waitFor(() => prompt.replies.length === 1)
    expect(prompt.replies).toEqual([{ answer: { name: "shop", count: 3 } }])
  } finally {
    prompt.app.renderer.destroy()
  }
})

test("a digit takes the place of a preset number; once the person edits it, digits are added", async () => {
  for (const [keys, count] of [
    ["2", 2],
    ["25", 25],
    ["left 2", 27],
  ] as const) {
    await using tmp = await tmpdir()
    const prompt = await mountForm(tmp.path, 80, [{ key: "count", type: "integer", title: "Count", default: 7 }])
    try {
      await prompt.app.waitFor(() => prompt.app.renderer.currentFocusedEditor?.plainText === "7")
      if (keys.startsWith("left")) prompt.app.mockInput.pressArrow("left")
      await prompt.app.mockInput.typeText(keys.replace("left ", ""))
      await prompt.app.waitForVisualIdle({ quietFrames: 3 })
      expect({ keys, shown: prompt.app.renderer.currentFocusedEditor?.plainText }).toEqual({
        keys,
        shown: String(count),
      })
      await cardQuiet()
      prompt.app.mockInput.pressEnter()
      await prompt.app.waitForFrame((frame) => frame.includes("Enter to submit"))
      await cardQuiet()
      await pressTimes(() => prompt.app.mockInput.pressTab(), 1)
      prompt.app.mockInput.pressEnter()
      await prompt.app.waitFor(() => prompt.replies.length === 1)
      expect(prompt.replies).toEqual([{ answer: { count } }])
    } finally {
      prompt.app.renderer.destroy()
    }
  }
})

test("words typed at a question that takes none wait in the message box, behind what stood there", async () => {
  await using tmp = await tmpdir()
  saveDraft("ses_test", { prompt: { ...emptyPrompt(), text: "make it " }, cursor: 8 })
  const prompt = await mountForm(tmp.path, 80, [{ key: "wipe", type: "boolean", title: "Wipe" }])
  try {
    await prompt.app.mockInput.typeText("blue")
    await prompt.app.mockInput.pasteBracketedText(" and small")
    await prompt.app.waitForVisualIdle({ quietFrames: 3 })
    expect(prompt.replies).toEqual([])
    expect(takeDraft("ses_test")?.prompt.text).toBe("make it blue and small")
  } finally {
    prompt.app.renderer.destroy()
  }
})

test("the last page names a required answer nobody chose", async () => {
  await using tmp = await tmpdir()
  const prompt = await mountForm(tmp.path, 80, [
    { key: "wipe", type: "boolean", title: "Wipe", default: true, required: true },
    { key: "name", type: "string", title: "Name", default: "shop" },
  ])
  try {
    await pressTimes(() => prompt.app.mockInput.pressTab(), 3)
    await prompt.app.waitFor(() => prompt.app.renderer.currentFocusedEditor?.plainText === "shop")
    prompt.app.mockInput.pressEnter()
    await prompt.app.waitForFrame((frame) => frame.includes("Enter to submit"))
    await pressTimes(() => prompt.app.mockInput.pressTab(), 1)
    prompt.app.mockInput.pressEnter()
    await prompt.app.waitForVisualIdle({ quietFrames: 3 })
    expect(prompt.app.captureCharFrame()).toMatch(/Wipe: .*(required|Answer required)/)
    expect(prompt.replies).toEqual([])
  } finally {
    prompt.app.renderer.destroy()
  }
})

test("ticks that whoever asks had made are shown as suggested and not sent; the person's own are", async () => {
  for (const own of [false, true]) {
    await using tmp = await tmpdir()
    const prompt = await mountForm(
      tmp.path,
      80,
      questions.find((question) => question.name === "preset ticks")!.fields,
    )
    try {
      expect(prompt.app.captureCharFrame()).toContain("[ ] Yes, delete them (suggested)")
      expect(prompt.app.captureCharFrame()).not.toContain("[ ] No, keep them (suggested)")
      await pressTimes(() => prompt.app.mockInput.pressTab(), 2)
      if (own) prompt.app.mockInput.pressEnter()
      await pressTimes(() => prompt.app.mockInput.pressTab(), 2)
      await prompt.app.waitForFrame((frame) => frame.includes("› Submit"))
      prompt.app.mockInput.pressEnter()
      await prompt.app.waitFor(() => prompt.replies.length === 1)
      expect(prompt.replies).toEqual([{ answer: own ? { go: ["no"] } : {} }])
    } finally {
      prompt.app.renderer.destroy()
    }
  }
})

test.each(["yes or no", "choices", "preset ticks", "a page of a connector to open"])(
  "%s: a paste lets go of what Tab chose, and the Enter behind it gives nothing",
  async (name) => {
    await using tmp = await tmpdir()
    const prompt = await mountForm(tmp.path, 80, questions.find((question) => question.name === name)!.fields)
    try {
      await pressTimes(() => prompt.app.mockInput.pressTab(), 1)
      await prompt.app.waitForFrame((frame) => frame.includes("› "))
      await prompt.app.mockInput.pasteBracketedText("make the header blue")
      prompt.app.mockInput.pressEnter()
      await prompt.app.waitForVisualIdle({ quietFrames: 3 })
      expect(prompt.replies).toEqual([])
      expect(prompt.app.captureCharFrame()).not.toMatch(/›|✓|I finished/)
      await cardQuiet()
      prompt.app.mockInput.pressEnter()
      await prompt.app.waitForFrame((frame) => frame.includes("Choose with Tab first"))
      expect(prompt.replies).toEqual([])
    } finally {
      prompt.app.renderer.destroy()
    }
  },
)

test("a paste lets go of Submit", async () => {
  await using tmp = await tmpdir()
  const prompt = await mountForm(tmp.path, 80, [{ key: "name", type: "string", title: "Name", default: "shop" }])
  try {
    prompt.app.mockInput.pressEnter()
    await prompt.app.waitForFrame((frame) => frame.includes("Enter to submit"))
    await pressTimes(() => prompt.app.mockInput.pressTab(), 1)
    await prompt.app.waitForFrame((frame) => frame.includes("› Submit"))
    await prompt.app.mockInput.pasteBracketedText("make the header blue")
    prompt.app.mockInput.pressEnter()
    await prompt.app.waitForVisualIdle({ quietFrames: 3 })
    expect(prompt.replies).toEqual([])
    expect(prompt.app.captureCharFrame()).not.toContain("› Submit")
  } finally {
    prompt.app.renderer.destroy()
  }
})

test("with an own answer a paste goes into it, away from what Tab chose", async () => {
  await using tmp = await tmpdir()
  const prompt = await mountForm(
    tmp.path,
    80,
    questions.find((question) => question.name === "choices and an own answer")!.fields,
  )
  try {
    await pressTimes(() => prompt.app.mockInput.pressTab(), 1)
    await prompt.app.waitForFrame((frame) => frame.includes("› Yes, delete"))
    await prompt.app.mockInput.pasteBracketedText("make the header blue")
    await prompt.app.waitFor(() => prompt.app.renderer.currentFocusedEditor?.plainText === "make the header blue")
    prompt.app.mockInput.pressEnter()
    await prompt.app.waitFor(() => prompt.replies.length === 1)
    expect(prompt.replies).toEqual([{ answer: { go: "make the header blue" } }])
  } finally {
    prompt.app.renderer.destroy()
  }
})
