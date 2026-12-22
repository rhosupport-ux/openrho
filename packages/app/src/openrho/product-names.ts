// Tool ids keep the old product keys; people read the new names (renames 12-17 and 12-20). A short name like "mcp" is an acronym.
const PRODUCT_NAMES = new Map([
  ["forge", "ShapeRho"],
  ["herald", "DeskRho"],
  ["computer", "DriveRho"],
  ["capturd", "DemoRho"],
  ["regent", "ReachRho"],
  ["builds", "OpenRho"],
])

export const product = (name: string) =>
  PRODUCT_NAMES.get(name) ??
  (name.length <= 3 ? name.toUpperCase() : name.slice(0, 1).toUpperCase() + name.slice(1))
