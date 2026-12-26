import { expect, test } from "bun:test"
import { RGBA, SyntaxStyle } from "@opentui/core"
import { createTestRenderer } from "@opentui/core/testing"
import { render } from "@opentui/solid"
import { createSignal } from "solid-js"
import { createPanelRenderer, panelText } from "../src/feature-plugins/session/panels"
import { createMarkdownRenderer } from "../src/plugin/markdown"

const bars =
  '{"type":"bars","title":"Latency","unit":"ms","better":"lower","items":[{"label":"A","value":35,"highlight":true},{"label":"B","value":52}]}'

test("a panel from the app is said in words, also while the answer still comes", async () => {
  const output = await createTestRenderer({ width: 80, height: 16, remote: true })
  const [text, setText] = createSignal('A is faster.\n\n```widget\n{"type":"bars","title":"Lat')

  await render(() => {
    const renderBlock = createMarkdownRenderer(() => [
      { widget: createPanelRenderer(output.renderer, () => RGBA.fromHex("#ffffff")) },
    ])

    return (
      <markdown
        syntaxStyle={SyntaxStyle.fromStyles({ default: { fg: "#ffffff" } }, output.renderer.nativeScene)}
        renderBlock={renderBlock()}
        content={text()}
        streaming
      />
    )
  }, output.renderer)

  try {
    output.renderer.start()
    await output.waitForFrame((frame) => frame.includes("A is faster."))
    expect(output.captureCharFrame()).not.toContain('"type"')
    setText(`A is faster.\n\n\`\`\`widget\n${bars}\n\`\`\`\n\nBy 17 ms.`)
    await output.waitForFrame((frame) => frame.includes("By 17 ms."))
    const frame = output.captureCharFrame()
    expect(frame).toContain("Latency")
    expect(frame).toContain("B  52 ms")
    expect(frame).not.toContain('"type"')
  } finally {
    output.renderer.destroy()
  }
})

test("every kind of panel says all its words", () => {
  const said = (panel: object) => panelText(JSON.stringify(panel)).split("\n")

  expect(
    said({
      type: "table",
      columns: ["Plan", "Price"],
      rows: [
        ["Basic", "$12"],
        ["Plus", 0],
      ],
    }),
  ).toEqual(["Plan  Price", "Basic  $12", "Plus  0"])
  expect(said({ type: "card", eyebrow: "Deploy", title: "Ready", checks: ["Disk free", "Index built"] })).toEqual([
    "Deploy",
    "Ready",
    "✓ Disk free",
    "✓ Index built",
  ])
  expect(said({ type: "stack", unit: "MB", total: "192 MB", items: [{ label: "Index", value: 0 }] })).toEqual([
    "Index  0 MB",
    "192 MB",
  ])
  expect(
    said({
      type: "tiles",
      rows: [{ tiles: [{ label: "Collect" }, { label: "Check" }] }, { tiles: [{ label: "Publish" }] }],
    }),
  ).toEqual(["Collect, Check", "Publish"])
  expect(
    said({
      type: "graph",
      nodes: [
        { id: "search", label: "Search" },
        { id: "docs", label: "Docs" },
        { id: "mail", label: "Mail" },
      ],
      edges: [["search", "docs"]],
    }),
  ).toEqual(["Search → Docs", "Mail"])
  expect(
    said({
      type: "calculator",
      inputs: [
        { id: "n", label: "Units", kind: "number", default: 10 },
        { id: "rate", label: "Plan", kind: "chips", default: 2, options: [{ label: "Basic", value: 2 }] },
      ],
      outputs: [{ id: "cost", label: "Cost", formula: "n * rate" }],
    }),
  ).toEqual(["Units  10", "Plan  Basic", "Cost = Units * Plan"])
  expect(
    said({
      type: "images",
      items: [{ token: "x", alt: "A bridge", source_url: "https://example.com/", license: "CC0" }],
    }),
  ).toEqual(["A bridge  https://example.com/"])
  expect(panelText("not json")).toBe("")
})

test("a panel whose answer was cut off still says that it is there", async () => {
  const output = await createTestRenderer({ width: 80, height: 10, remote: true })

  await render(() => {
    const renderBlock = createMarkdownRenderer(() => [
      { widget: createPanelRenderer(output.renderer, () => RGBA.fromHex("#ffffff")) },
    ])

    return (
      <markdown
        syntaxStyle={SyntaxStyle.fromStyles({ default: { fg: "#ffffff" } }, output.renderer.nativeScene)}
        renderBlock={renderBlock()}
        content={'Before.\n\n```widget\n{"type":"card","title":"Stor'}
      />
    )
  }, output.renderer)

  try {
    output.renderer.start()
    await output.waitForFrame((frame) => frame.includes("A panel, drawn in the OpenRho app."))
    expect(output.captureCharFrame()).not.toContain('"type"')
  } finally {
    output.renderer.destroy()
  }
})
