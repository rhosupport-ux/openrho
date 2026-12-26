/** An add-on as the server lists it. */
export interface Addon {
  readonly name: string
  readonly title: string
  readonly line: string
  readonly picture?: string
  readonly price: string
  readonly version: string
  readonly size: number
  readonly installed?: string
  readonly on: boolean
  readonly update: boolean
}

/** "soon" and "none" are not buttons: the card says where it stands and there is nothing to press. */
export type Action = "get" | "update" | "on" | "off" | "remove" | "buy" | "pick" | "open" | "check" | "soon" | "none"

/** Where the account is with DeskRho, as our server says it. */
export interface DeskState {
  readonly state: "buy" | "getting_ready" | "pick_number" | "on" | "off"
  readonly number: string | null
  readonly agents: boolean
}

/** null: signed out. "unknown": the server did not answer. */
export type Desk = DeskState | null | "unknown"

export interface Card extends Addon {
  readonly main: Exclude<Action, "remove">
  readonly removable: boolean
  readonly status: string
}

const UNLISTED = { version: "", size: 0, on: false, update: false }

/** The add-ons we have named that our list may have no package for yet. They stand there all the same, never hidden;
 * the screen says what each one does, in the person's language. */
const NAMED: readonly Addon[] = [
  {
    ...UNLISTED,
    name: "deskrho",
    title: "DeskRho",
    line: "",
    price: "From $29 a month",
  },
  { ...UNLISTED, name: "shaperho", title: "ShapeRho", line: "", price: "" },
]

export function cards(items: readonly Addon[], desk: Desk = null): Card[] {
  const unlisted = NAMED.filter((named) => !items.some((item) => item.name === named.name))

  return [
    ...items.map((item) => {
      // DeskRho is bought from its card. Any other paid package that is not here has no Buy yet.
      if (item.name === "deskrho") return deskrho(item, desk)

      return item.installed !== undefined || item.price === "Free" ? card(item) : soon(item)
    }),
    // DeskRho's line is sold without its package: buying and picking a number work, getting the package does not yet.
    ...unlisted.map((item) => {
      // ShapeRho's editor is already in the program: its card says where, with nothing to press.
      if (item.name !== "deskrho") return { ...item, main: "none" as const, removable: false, status: "" }
      const known = deskrho(item, desk)

      return known.main === "get" ? { ...known, main: "none" as const } : known
    }),
  ]
}

function soon(item: Addon): Card {
  return { ...item, main: "soon", removable: false, status: "Coming soon" }
}

function card(item: Addon): Card {
  if (item.installed === undefined)
    return { ...item, main: "get", removable: false, status: `${item.price} · ${sized(item.size)}` }
  const state = item.on ? "On" : "Off"

  return {
    ...item,
    main: item.update ? "update" : item.on ? "off" : "on",
    removable: true,
    status: item.update ? `${state} · ${item.version} is ready` : state,
  }
}

function deskrho(item: Addon, desk: Desk): Card {
  const removable = item.installed !== undefined
  const at = (main: Card["main"], status: string): Card => ({ ...item, main, removable, status })

  if (desk === "unknown") return at("check", "DeskRho did not answer.")

  if (desk === null || desk.state === "buy") return at("buy", item.price)

  if (desk.state === "pick_number") return at("pick", "Bought. Pick your business number.")

  if (desk.state === "getting_ready") return at("check", "Setting up your number…")

  if (desk.state === "off") return at("open", "Your plan ended or the line is paused.")

  if (!removable) return at("get", `Your number: ${desk.number}. Your chat reaches it through the RHOBEAR connector.`)
  const on = item.on && desk.agents

  return at(item.update ? "update" : on ? "off" : "on", `${on ? "On" : "Off"} · ${desk.number}`)
}

function sized(bytes: number) {
  if (bytes < 1_000_000) return `${Math.max(1, Math.round(bytes / 1000))} KB`

  return `${(bytes / 1_000_000).toFixed(1)} MB`
}
