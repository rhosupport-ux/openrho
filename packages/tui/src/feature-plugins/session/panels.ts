import { Plugin } from "@openrho/plugin/tui"
import { TextRenderable, type MarkdownCodeBlockRenderer, type RenderContext, type RGBA } from "@opentui/core"
import { Option, Schema } from "effect"

const Cell = Schema.Union([Schema.String, Schema.Finite])

const Item = Schema.Struct({
  label: Schema.optional(Schema.String),
  title: Schema.optional(Schema.String),
  alt: Schema.optional(Schema.String),
  source_url: Schema.optional(Schema.String),
  value: Schema.optional(Cell),
  detail: Schema.optional(Schema.String),
})

const Tile = Schema.Struct({ label: Schema.String, detail: Schema.optional(Schema.String) })

const Panel = Schema.Struct({
  eyebrow: Schema.optional(Schema.String),
  title: Schema.optional(Schema.String),
  subtitle: Schema.optional(Schema.String),
  body: Schema.optional(Schema.String),
  unit: Schema.optional(Schema.String),
  total: Schema.optional(Schema.String),
  items: Schema.optional(Schema.Array(Item)),
  checks: Schema.optional(Schema.Array(Schema.String)),
  columns: Schema.optional(Schema.Array(Schema.String)),
  rows: Schema.optional(Schema.Array(Schema.Union([Schema.Array(Cell), Schema.Struct({ tiles: Schema.Array(Tile) })]))),
  nodes: Schema.optional(Schema.Array(Schema.Struct({ id: Schema.String, label: Schema.String }))),
  edges: Schema.optional(Schema.Array(Schema.Array(Schema.String))),
  inputs: Schema.optional(
    Schema.Array(
      Schema.Struct({
        id: Schema.String,
        label: Schema.String,
        default: Schema.Finite,
        unit: Schema.optional(Schema.String),
        options: Schema.optional(Schema.Array(Schema.Struct({ label: Schema.String, value: Schema.Finite }))),
      }),
    ),
  ),
  outputs: Schema.optional(
    Schema.Array(Schema.Struct({ id: Schema.String, label: Schema.String, formula: Schema.String })),
  ),
  note: Schema.optional(Schema.String),
})

type Panel = typeof Panel.Type

const decode = Schema.decodeUnknownOption(Schema.fromJsonString(Panel))

const spaced = (parts: ReadonlyArray<string | number | undefined>) =>
  parts.filter((part) => part !== undefined && part !== "").join("  ")

/** A tree as its arrows, "Search → Docs"; what no arrow touches stands alone. */
function graph(panel: Panel) {
  const nodes = panel.nodes ?? []
  const edges = panel.edges ?? []
  const name = (id: string) => nodes.find((node) => node.id === id)?.label ?? id

  return [
    ...edges.map((edge) => edge.map(name).join(" → ")),
    ...nodes.filter((node) => !edges.some((edge) => edge.includes(node.id))).map((node) => node.label),
  ]
}

/** What a person would set, and how each result comes about, in the panel's own names. */
function calculator(panel: Panel) {
  const named = [...(panel.inputs ?? []), ...(panel.outputs ?? [])]

  return [
    ...(panel.inputs ?? []).map((input) =>
      spaced([
        input.label,
        input.options?.find((option) => option.value === input.default)?.label ??
          [input.default, input.unit].filter((part) => part !== undefined).join(" "),
      ]),
    ),
    ...(panel.outputs ?? []).map(
      (output) =>
        `${output.label} = ${output.formula.replace(/[a-z][a-z0-9_]*/g, (id) => named.find((item) => item.id === id)?.label ?? id)}`,
    ),
  ]
}

/** What a panel says, in words: the app draws it, a terminal reads it. Nothing when it cannot be read. */
export function panelText(json: string) {
  const panel = Option.getOrUndefined(decode(json))

  if (!panel) return ""

  return [
    panel.eyebrow,
    panel.title,
    panel.subtitle,
    panel.body,
    ...(panel.items ?? []).map((item) =>
      spaced([
        item.label ?? item.title ?? item.alt,
        item.value === undefined ? undefined : [item.value, panel.unit].filter((part) => part !== undefined).join(" "),
        item.detail,
        item.source_url,
      ]),
    ),
    panel.total,
    ...(panel.checks ?? []).map((check) => `✓ ${check}`),
    panel.columns && spaced(panel.columns),
    ...(panel.rows ?? []).map((row) =>
      "tiles" in row ? row.tiles.map((tile) => spaced([tile.label, tile.detail])).join(", ") : spaced(row),
    ),
    ...graph(panel),
    ...calculator(panel),
    panel.note,
  ]
    .filter(Boolean)
    .join("\n")
}

/**
 * A chat from the app may hold panels, a `widget` block of JSON. The terminal says them in words, never as raw JSON.
 * One that is still being written, or was cut off, says that it is there.
 */
export function createPanelRenderer(context: RenderContext, color: () => RGBA): MarkdownCodeBlockRenderer {
  return (block) =>
    new TextRenderable(context, {
      content: panelText(block.text) || "A panel, drawn in the OpenRho app.",
      fg: color(),
      marginBottom: 1,
    })
}

export default Plugin.define({
  id: "openrho.panels",
  setup(context) {
    context.markdown.registerCodeBlockRenderer(
      "widget",
      createPanelRenderer(context.renderer, () => context.theme.text.base),
    )
  },
})
