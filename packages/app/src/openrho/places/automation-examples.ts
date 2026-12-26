import morning from "../../../vendor/rhobear-design/parts/place-signs/rb-sign-vision.svg"
import pulls from "../../../vendor/rhobear-design/parts/place-signs/rb-sign-reviews.svg"
import page from "../../../vendor/rhobear-design/parts/place-signs/rb-sign-open.svg"
import downloads from "../../../vendor/rhobear-design/parts/place-signs/rb-sign-folder.svg"
import backup from "../../../vendor/rhobear-design/parts/place-signs/rb-sign-vault.svg"
import packages from "../../../vendor/rhobear-design/parts/place-signs/rb-sign-plug.svg"
import week from "../../../vendor/rhobear-design/parts/place-signs/rb-sign-week.svg"

/** Jobs to pick from. Only things OpenRho can do today, and each sentence is read without a model. */
export const EXAMPLES = [
  { id: "morning", icon: morning },
  { id: "pulls", icon: pulls },
  { id: "page", icon: page },
  { id: "downloads", icon: downloads },
  { id: "backup", icon: backup },
  { id: "packages", icon: packages },
  { id: "week", icon: week },
] as const

export type Example = (typeof EXAMPLES)[number]["id"]

export const exampleName = (id: Example) => `openrho.autos.example.${id}.name` as const

export const exampleSentence = (id: Example) => `openrho.autos.example.${id}` as const
