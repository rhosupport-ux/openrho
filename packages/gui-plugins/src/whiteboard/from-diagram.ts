import { detectType, parse, render } from "pele"

/** One piece of a drawing, in Excalidraw's short form. The view makes it full after its fonts have loaded. */
export type Piece = {
  id: string
  type: string
  x?: number
  y?: number
  width?: number
  height?: number
  label?: { text: string; fontSize?: number; strokeColor?: string }
  start?: { id: string }
  end?: { id: string }
  children?: string[]
  name?: string
  strokeStyle?: string
  strokeColor?: string
  backgroundColor?: string
  strokeWidth?: number
  [key: string]: unknown
}

export type DiagramOptions = {
  /** How wide a word is in the font the drawing will use. Tests pass one; the app lets pele measure. */
  measurer?: { width(text: string, size: number): number }
  fontFamily?: string
  fontSize?: number
}

const defaultSize = 14

function number(value: string | null | undefined) {
  const parsed = Number(value)

  return Number.isFinite(parsed) ? parsed : 0
}

function translate(value: string | null) {
  const match = /translate\(\s*([-\d.]+)[ ,]+([-\d.]+)\s*\)/.exec(value ?? "")

  return match ? { x: Number(match[1]), y: Number(match[2]) } : { x: 0, y: 0 }
}

function corners(points: string) {
  const xs: number[] = []
  const ys: number[] = []

  for (const pair of points.trim().split(/\s+/)) {
    const [x, y] = pair.split(",").map(Number)

    if (Number.isFinite(x) && Number.isFinite(y)) {
      xs.push(x!)
      ys.push(y!)
    }
  }

  if (!xs.length) return

  const x = Math.min(...xs)
  const y = Math.min(...ys)

  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y }
}

type Shape = "rectangle" | "diamond" | "ellipse"

type Box = { x: number; y: number; width: number; height: number; cx: number; cy: number; shape?: Shape }

/** Excalidraw's handwriting font is wider than the one pele measures with, so every box gets room to breathe. */
function grow(box: Box, amount: number): Box {
  return {
    ...box,
    x: box.x - amount,
    y: box.y - amount,
    width: box.width + amount * 2,
    height: box.height + amount * 2,
  }
}

function shapeBox(group: Element, text: string | undefined, size: number, options: DiagramOptions): Box {
  const at = translate(group.getAttribute("transform"))
  const shape = group.querySelector("rect, polygon, circle, ellipse, path")
  let box: { x: number; y: number; width: number; height: number } | undefined

  if (shape?.tagName.toLowerCase() === "rect")
    box = {
      x: number(shape.getAttribute("x")),
      y: number(shape.getAttribute("y")),
      width: number(shape.getAttribute("width")),
      height: number(shape.getAttribute("height")),
    }
  else if (shape?.tagName.toLowerCase() === "polygon") box = corners(shape.getAttribute("points") ?? "")
  else if (shape?.tagName.toLowerCase() === "circle") {
    const radius = number(shape.getAttribute("r"))
    box = { x: -radius, y: -radius, width: radius * 2, height: radius * 2 }
  } else if (shape?.tagName.toLowerCase() === "ellipse") {
    const rx = number(shape.getAttribute("rx"))
    const ry = number(shape.getAttribute("ry"))
    box = { x: -rx, y: -ry, width: rx * 2, height: ry * 2 }
  }

  // A shape pele draws with a path still gets a box its words fit in.
  if (!box || !box.width || !box.height) {
    const width = Math.max(40, options.measurer?.width(text ?? "", size) ?? (text?.length ?? 0) * size * 0.55)
    const height = size * 1.25

    box = { x: -width / 2 - 8, y: -height / 2 - 8, width: width + 16, height: height + 16 }
  }

  return { x: at.x + box.x, y: at.y + box.y, width: box.width, height: box.height, cx: at.x, cy: at.y }
}

function inside(box: Box, x: number, y: number) {
  const across = Math.abs(x - box.cx) / (box.width / 2)
  const down = Math.abs(y - box.cy) / (box.height / 2)

  if (box.shape === "diamond") return across + down <= 1
  if (box.shape === "ellipse") return Math.hypot(across, down) <= 1

  return Math.max(across, down) <= 1
}

type Point = { x: number; y: number }

/** Where the way from one point to another leaves a box, a little short of its edge so the arrow does not touch it. */
function edgePoint(box: Box, from: Point, to: Point): Point {
  const at = (along: number) => ({ x: from.x + (to.x - from.x) * along, y: from.y + (to.y - from.y) * along })
  let within = 0
  let beyond = 1

  // Halving finds the edge of any shape, also from a point beside its middle.
  for (let step = 0; step < 24; step++) {
    const middle = (within + beyond) / 2
    const point = at(middle)

    if (inside(box, point.x, point.y)) within = middle
    else beyond = middle
  }

  return at(Math.min(0.45, within + 6 / (Math.hypot(to.x - from.x, to.y - from.y) || 1)))
}

function paint(styles: readonly string[]) {
  const result = {
    backgroundColor: "transparent",
    strokeColor: "#1e1e1e",
    strokeWidth: 1,
    strokeStyle: "solid",
    textColor: undefined as string | undefined,
  }

  for (const style of styles) {
    const [rawName, ...rest] = style.split(":")
    const name = rawName?.trim()
    const value = rest.join(":").trim()

    if (!name || !value) continue

    if (name === "fill") result.backgroundColor = value
    else if (name === "stroke") result.strokeColor = value
    else if (name === "color") result.textColor = value
    else if (name === "stroke-width") result.strokeWidth = Number.parseFloat(value) || 1
    else if (name === "stroke-dasharray") result.strokeStyle = "dashed"
  }

  return result
}

const letters = (value: string) => value.replace(/\s+/g, "")

/** A label's words without their markup: `<br/>` breaks the line, `&amp;` is a sign, `<b>` only looks. */
function unmarked(text: string) {
  const html = text.replace(/<br\s*\/?>/gi, "\n")

  return new DOMParser().parseFromString(html, "text/html").body.textContent ?? html
}

/** The words as the picture shows them. Pele also breaks long lines, which the board does by itself. */
function shown(text: string | undefined, drawn: Element | null | undefined) {
  if (!text || !drawn) return text ?? ""

  const picture = letters(drawn.textContent ?? "")

  for (const words of [text, unmarked(text)]) if (letters(words) === picture) return words

  const lines: string[] = []

  for (const part of drawn.querySelectorAll("tspan")) {
    // A part with a place of its own starts a line; one without goes on in it.
    if (part.hasAttribute("x") || !lines.length) lines.push(part.textContent ?? "")
    else lines[lines.length - 1] += part.textContent ?? ""
  }

  return lines.join("\n") || unmarked(text)
}

/** Where an arrow runs. More than one between the same two boxes lie side by side, never on each other. */
function route(start: Box, end: Box, place: number, of: number) {
  if (start === end) {
    const x = start.cx - start.width / 6
    const y = start.y - 6
    const up = 30 + place * 18
    const wide = start.width / 3

    return {
      x,
      y,
      points: [
        [0, 0],
        [0, -up],
        [wide, -up],
        [wide, 0],
      ],
    }
  }

  // Measured from the same box for both directions, so one there and one back part too.
  const turn = start.cx < end.cx || (start.cx === end.cx && start.cy < end.cy) ? 1 : -1
  const length = Math.hypot(end.cx - start.cx, end.cy - start.cy) || 1
  const room = Math.min(start.width, start.height, end.width, end.height) * 0.6
  const aside = of > 1 ? (place / (of - 1) - 0.5) * Math.min(room, (of - 1) * 24) * turn : 0
  const beside = (box: Box) => ({
    x: box.cx - ((end.cy - start.cy) / length) * aside,
    y: box.cy + ((end.cx - start.cx) / length) * aside,
  })
  const from = edgePoint(start, beside(start), beside(end))
  const to = edgePoint(end, beside(end), beside(start))

  return {
    ...from,
    // Excalidraw counts from the first point: it is always 0, 0, also when the arrow goes up or back.
    points: [
      [0, 0],
      [to.x - from.x, to.y - from.y],
    ],
  }
}

function shapeOf(kind: string | undefined, group: Element) {
  if (kind === "diamond") return "diamond"

  if (kind === "circle" || kind === "double-circle") return "ellipse"

  if (group.classList.contains("pele-shape-diam")) return "diamond"

  if (group.classList.contains("pele-shape-circle")) return "ellipse"

  return "rectangle"
}

/**
 * Turns a diagram a person can already see in the chat into boxes, arrows and groups they can move.
 *
 * Pele parses the words and lays the drawing out; its SVG then says where every box and group stands. Joining the two
 * by id is the whole converter, so a drawing and the picture above it cannot disagree.
 *
 * A kind whose drawing is not made of boxes says so by returning undefined; it stays a picture.
 */
export async function fromDiagram(text: string, options: DiagramOptions = {}): Promise<Piece[] | undefined> {
  if (typeof DOMParser === "undefined") {
    // The tests run in Bun, which has no browser; the app always has one and never loads this. The name is a variable
    // so a browser build leaves the package out instead of bundling its Node-only parts.
    const name = "@happy-dom/global-registrator"

    const { GlobalRegistrator } = (await import(
      /* @vite-ignore */ name
    )) as typeof import("@happy-dom/global-registrator")

    if (!GlobalRegistrator.isRegistered) GlobalRegistrator.register()
  }

  let type: string | null = null

  try {
    type = detectType(text)
  } catch {
    return
  }

  if (type !== "flowchart") return

  let model: ReturnType<typeof parse>
  let svg: string

  try {
    model = parse(text)
    svg = render(text, {
      measurer: options.measurer,
      fontFamily: options.fontFamily,
      fontSize: options.fontSize ?? defaultSize,
      padding: 8,
      // The boxes grow below, so they are laid out further apart than in the picture: the arrows keep their length.
      config: { flowchart: { nodeSpacing: 78, rankSpacing: 96 } },
    }).svg
  } catch {
    return
  }

  if (model.type !== "flowchart") return

  const size = options.fontSize ?? defaultSize
  const doc = new DOMParser().parseFromString(svg, "image/svg+xml")
  const groups = new Map<string, Element>()

  for (const group of doc.querySelectorAll("g.pele-node")) {
    const id = group.getAttribute("data-id")

    if (id) groups.set(id, group)
  }

  const pieces: Piece[] = []
  const boxes = new Map<string, Box>()
  const nodeIds = new Set(model.nodes.keys())

  for (const [id, node] of model.nodes) {
    const group = groups.get(id)

    if (!group) continue
    const words = shown(node.text, group.querySelector("text"))
    const shape = shapeOf(node.type, group)
    const box = grow(shapeBox(group, words, size, options), shape === "diamond" ? 24 : 14)
    const colour = paint(node.styles)

    const together = model.edges.some((edge) => edge.start === id && edge.end === id)
      ? { groupIds: [`${id}-loop`] }
      : {}

    boxes.set(id, { ...box, shape })
    pieces.push({
      id,
      type: shape,
      x: box.x,
      y: box.y,
      width: box.width,
      height: box.height,
      ...together,
      roundness: node.type === "round" || node.type === "stadium" ? { type: 3 } : null,
      backgroundColor: colour.backgroundColor,
      strokeColor: colour.strokeColor,
      strokeWidth: colour.strokeWidth,
      strokeStyle: colour.strokeStyle,
      ...(words
        ? {
            label: {
              text: words,
              fontSize: size,
              ...together,
              ...(colour.textColor ? { strokeColor: colour.textColor } : {}),
            },
          }
        : {}),
    })
  }

  for (const group of model.subgraphs) {
    const element = doc.querySelector(`g.pele-cluster[data-id="${cssEscape(group.id)}"]`)
    const rect = element?.querySelector("rect")
    const children = group.nodes.filter((id) => nodeIds.has(id) && boxes.has(id)).sort()

    if (!rect || !children.length) continue
    pieces.push({
      id: group.id,
      type: "frame",
      // The group keeps a little more room than pele drew, so the grown boxes still sit inside it.
      x: number(rect.getAttribute("x")) - 14,
      y: number(rect.getAttribute("y")) - 14,
      width: number(rect.getAttribute("width")) + 28,
      height: number(rect.getAttribute("height")) + 28,
      name: shown(group.title, element?.querySelector("text")) || group.id,
      children,
    })
  }

  for (const edge of model.edges) {
    const start = boxes.get(edge.start)
    const end = boxes.get(edge.end)
    if (!start || !end) continue
    const colour = paint(edge.style ?? [])
    const side = model.edges.filter(
      (other) =>
        (other.start === edge.start && other.end === edge.end) ||
        (other.start === edge.end && other.end === edge.start),
    )
    const way = route(start, end, side.indexOf(edge), side.length)
    const label = shown(edge.text, doc.querySelector(`g.pele-edge-label[data-id="${cssEscape(edge.id ?? "")}"] text`))

    pieces.push({
      id: edge.id ?? `${edge.start}-${edge.end}`,
      type: "arrow",
      x: way.x,
      y: way.y,
      width: Math.max(...way.points.map(([x]) => Math.abs(x!))),
      height: Math.max(...way.points.map(([, y]) => Math.abs(y!))),
      points: way.points,
      // Tied to one box at both ends, a loop folds up when that box moves. As one group they move as they are.
      ...(edge.start === edge.end
        ? { groupIds: [`${edge.start}-loop`] }
        : { start: { id: edge.start }, end: { id: edge.end } }),
      strokeStyle: edge.stroke === "dotted" ? "dotted" : colour.strokeStyle,
      strokeColor: colour.strokeColor,
      strokeWidth: edge.stroke === "thick" ? 2 : colour.strokeWidth,
      ...(label ? { label: { text: label, fontSize: Math.max(10, size - 2) } } : {}),
    })
  }

  return pieces.length ? pieces : undefined
}

function cssEscape(value: string) {
  return value.replace(/["\\]/g, "\\$&")
}

/** The first words of a diagram, as a file name: letters, digits and single spaces, and never punctuation. */
export function diagramName(text: string) {
  let words = ""

  try {
    const model = parse(text)

    if (model.type === "flowchart") {
      for (const node of model.nodes.values()) {
        if (node.text) {
          words = unmarked(node.text)
          break
        }
      }

      if (!words && model.subgraphs[0]) words = unmarked(model.subgraphs[0].title)
    }
  } catch {
    // A diagram pele cannot read still gets the fallback name below.
  }

  const plain = words
    .replace(/[^\p{L}\p{N} ]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim()

  if (plain.length <= 48) return plain || "plan"

  return plain.slice(0, 48).replace(/\s+\S*$/, "") || plain.slice(0, 48)
}
