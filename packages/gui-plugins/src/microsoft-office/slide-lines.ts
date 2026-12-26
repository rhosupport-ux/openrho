/** A turn the slide gives a box before drawing it: about its middle, mirrored, then rotated. */
type Turn = {
  readonly x: number
  readonly y: number
  readonly degrees: number
  readonly flipH: boolean
  readonly flipV: boolean
}

/** One line of words on a slide, where it stands in the slide's own units before its box is turned. */
export type SlideLine = {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
  readonly text: string
  /** The turns of the boxes that hold the line, the outermost first. */
  readonly turns: readonly Turn[]
}

/** What this reads of a slide's layout: text boxes, and the tables and charts that hold more of them. */
type Drawn = {
  readonly kind: string
  readonly x?: number
  readonly y?: number
  readonly w?: number
  readonly h?: number
  readonly transform?: { readonly rotationDeg?: number; readonly flipH?: boolean; readonly flipV?: boolean }
  readonly lines?: readonly (Pick<SlideLine, "x" | "y" | "width" | "height"> & {
    readonly runs: readonly { readonly text: string }[]
  })[]
  readonly primitives?: readonly Drawn[]
}

/** The lines that say something, in the order they are painted. */
export function slideLines(drawn: readonly Drawn[], held: readonly Turn[] = []): SlideLine[] {
  return drawn.flatMap((item) => {
    const turns = item.transform
      ? [
          ...held,
          {
            x: (item.x ?? 0) + (item.w ?? 0) / 2,
            y: (item.y ?? 0) + (item.h ?? 0) / 2,
            degrees: item.transform.rotationDeg ?? 0,
            flipH: item.transform.flipH ?? false,
            flipV: item.transform.flipV ?? false,
          },
        ]
      : held

    return [
      ...(item.lines ?? []).flatMap(({ x, y, width, height, runs }) => {
        // A list's dot is drawn as part of its line; it is not one of the line's words.
        const text = runs
          .map((run) => run.text)
          .join("")
          .replace(/^\s*[•◦▪‣·●○■□➢✓]\s*/, "")
          .trim()

        return text ? [{ x, y, width, height, text, turns }] : []
      }),
      ...slideLines(item.primitives ?? [], turns),
    ]
  })
}

type Point = { readonly x: number; readonly y: number }

const rotate = (x: number, y: number, degrees: number) => {
  const angle = (degrees * Math.PI) / 180

  return { x: x * Math.cos(angle) - y * Math.sin(angle), y: x * Math.sin(angle) + y * Math.cos(angle) }
}

/** Where the slide draws a point of a turned box, as the painter does it. */
const drawnAt = (turns: readonly Turn[], point: Point) =>
  turns.reduceRight((at, turn) => {
    const moved = rotate((at.x - turn.x) * (turn.flipH ? -1 : 1), (at.y - turn.y) * (turn.flipV ? -1 : 1), turn.degrees)

    return { x: turn.x + moved.x, y: turn.y + moved.y }
  }, point)

/** Which point of the box before its turns is drawn here. */
const laidAt = (turns: readonly Turn[], point: Point) =>
  turns.reduce((at, turn) => {
    const back = rotate(at.x - turn.x, at.y - turn.y, -turn.degrees)

    return { x: turn.x + back.x * (turn.flipH ? -1 : 1), y: turn.y + back.y * (turn.flipV ? -1 : 1) }
  }, point)

/** The line under a point; where two lie over each other, the one painted last. */
export function lineAt(lines: readonly SlideLine[], x: number, y: number) {
  return lines.findLast((line) => {
    const at = laidAt(line.turns, { x, y })

    return at.x >= line.x && at.x <= line.x + line.width && at.y >= line.y && at.y <= line.y + line.height
  })
}

/** The box to mark a line with: where it is drawn, and how far it is turned about its own middle. */
export function boxOf(line: SlideLine) {
  const start = drawnAt(line.turns, { x: line.x, y: line.y })
  const across = drawnAt(line.turns, { x: line.x + line.width, y: line.y })
  const down = drawnAt(line.turns, { x: line.x, y: line.y + line.height })

  return {
    left: (across.x + down.x - line.width) / 2,
    top: (across.y + down.y - line.height) / 2,
    width: line.width,
    height: line.height,
    degrees: (Math.atan2(across.y - start.y, across.x - start.x) * 180) / Math.PI,
  }
}
