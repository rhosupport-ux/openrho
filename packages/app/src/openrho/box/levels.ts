/** The order a person reads thinking levels in; one we do not know keeps its place at the end. */
const ORDER = ["none", "off", "on", "minimal", "low", "medium", "high", "xhigh", "max"]

const KNOWN: Readonly<Record<string, string>> = {
  none: "off",
  off: "off",
  on: "on",
  minimal: "minimal",
  low: "low",
  medium: "medium",
  high: "high",
  xhigh: "xhigh",
  max: "max",
}

export const sortLevels = (levels: readonly string[]) =>
  levels.toSorted((left, right) => {
    const [a, b] = [ORDER.indexOf(left), ORDER.indexOf(right)]

    return (a < 0 ? ORDER.length : a) - (b < 0 ? ORDER.length : b)
  })

/** The word for a level, or its own name when it is one we have no word for. */
export const levelWord = (level: string) => KNOWN[level]

/** The level a model starts at: what its maker says, else high, else on. */
export const bestLevel = (levels: readonly string[], maker?: string) =>
  [maker, "high", "on"].find((level): level is string => !!level && levels.includes(level))

/** Only off and on: then the row says what each one does. */
export const plainSwitch = (levels: readonly string[]) => levels.includes("on")
