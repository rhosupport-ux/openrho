import type { Side } from "./chat-side-model"
import type { Panel } from "./panel-model"
import agents from "../../vendor/rhobear-design/parts/place-signs/rb-sign-agents.svg"
import automations from "../../vendor/rhobear-design/parts/place-signs/rb-sign-automations.svg"
import keys from "../../vendor/rhobear-design/parts/place-signs/rb-sign-keys.svg"
import machines from "../../vendor/rhobear-design/parts/place-signs/rb-sign-machines.svg"
import market from "../../vendor/rhobear-design/parts/place-signs/rb-sign-market.svg"
import memory from "../../vendor/rhobear-design/parts/place-signs/rb-sign-memory.svg"
import pulls from "../../vendor/rhobear-design/parts/place-signs/rb-sign-pulls.svg"
import questions from "../../vendor/rhobear-design/parts/place-signs/rb-sign-questions.svg"
import rooms from "../../vendor/rhobear-design/parts/place-signs/rb-sign-rooms.svg"
import running from "../../vendor/rhobear-design/parts/place-signs/rb-sign-running.svg"
import skills from "../../vendor/rhobear-design/parts/place-signs/rb-sign-skills.svg"
import tools from "../../vendor/rhobear-design/parts/place-signs/rb-sign-tools.svg"

type Place = {
  /** The panel it opens. Terminals are a page of their own. */
  readonly id: Panel | "terminals"
  readonly words: `openrho.nav.${string}` | `openrho.panel.${string}`
  /** Without one the place shows the terminal's glyph. */
  readonly sign?: string
  /** Also on the Chat side, for a person who does not build anything. Code has them all. */
  readonly chat?: boolean
  /** Its number says that something waits for the person, so the button that opens the list shows it too. */
  readonly waits?: boolean
}

/**
 * Every place of the app, once, in the order a person reads them. Whatever shows places draws them from here: a new
 * place is one line. What each counts and how it opens is `use-places.ts`.
 */
export const PLACES = [
  { id: "front", words: "openrho.nav.marketplace", sign: market, chat: true },
  { id: "agents", words: "openrho.nav.agents", sign: agents },
  { id: "skills", words: "openrho.nav.skills", sign: skills, chat: true },
  { id: "memory", words: "openrho.panel.memory", sign: memory, chat: true },
  { id: "automations", words: "openrho.panel.automations", sign: automations, chat: true },
  { id: "tools", words: "openrho.panel.tools", sign: tools, chat: true },
  { id: "machines", words: "openrho.nav.machines", sign: machines },
  { id: "terminals", words: "openrho.nav.terminals" },
  { id: "pulls", words: "openrho.panel.pulls", sign: pulls, waits: true },
  { id: "rooms", words: "openrho.nav.rooms", sign: rooms },
  { id: "questions", words: "openrho.panel.questions", sign: questions, chat: true, waits: true },
  { id: "keys", words: "openrho.nav.keys", sign: keys },
  { id: "running", words: "openrho.panel.running", sign: running },
] as const satisfies readonly Place[]

export type PlaceID = (typeof PLACES)[number]["id"]

export const placesOn = (side: Side): readonly (Place & { readonly id: PlaceID })[] =>
  side === "code" ? PLACES : PLACES.filter((place) => "chat" in place)

export function findPlaces<T extends { readonly name: string }>(places: readonly T[], query: string) {
  const wanted = query.trim().toLowerCase()

  return places.filter((place) => place.name.toLowerCase().includes(wanted))
}
