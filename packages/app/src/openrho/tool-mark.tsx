import { smallProductMark } from "./brand/product-marks"
import type { OurMark } from "./tool-names"

const marks: Readonly<Record<OurMark, { name: string; picture: string }>> = {
  vision: { name: "Vision", picture: smallProductMark("vision") },
  search: { name: "Search", picture: smallProductMark("search") },
  voice: { name: "Voice", picture: smallProductMark("voice") },
  imagine: { name: "Imagine", picture: smallProductMark("imagine") },
  model: { name: "ShapeRho", picture: smallProductMark("shaperho") },
  servers: { name: "Servers", picture: smallProductMark("servers") },
  deskrho: { name: "DeskRho", picture: smallProductMark("deskrho") },
  reviews: { name: "Reviews", picture: smallProductMark("reviews") },
  // RHOBEAR's own sign is the claw.
  "rhobear-mcp": { name: "RHOBEAR", picture: smallProductMark("openrho") },
}

/** The sign of our product on a step that used its tool (24 October). */
export function ToolMark(props: { mark: OurMark }) {
  return (
    <span class="openrho-tool-mark" role="img" aria-label={marks[props.mark].name} title={marks[props.mark].name}>
      <img src={marks[props.mark].picture} alt="" width="16" height="16" />
    </span>
  )
}
