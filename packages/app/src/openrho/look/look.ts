import bolt from "./pictures/bolt.webp"
import dragon from "./pictures/dragon.webp"
import lou from "./pictures/lou.webp"
import pip from "./pictures/pip.webp"
import { productMark } from "../brand/product-marks"

export const PICTURES = ["orb", "pip", "dragon", "bolt", "lou", "cub", "own"] as const

export const INKS = ["grey", "violet", "blue", "green"] as const

export const WAVES = ["bars", "line", "ribbon", "ring", "dots"] as const

/** What the buttons are made of, the first one first. */
export const BUTTONS = ["black", "violet"] as const

export type PictureName = (typeof PICTURES)[number]

export type InkName = (typeof INKS)[number]

export type WaveName = (typeof WAVES)[number]

export type ButtonsName = (typeof BUTTONS)[number]

/** How the empty chat and the voice look. The person's own picture stays on this computer. */
export type Look = {
  readonly picture: PictureName
  readonly ink: InkName
  /** Size of one dot and its gap, on a picture 760 wide. */
  readonly grain: number
  readonly wave: WaveName
  readonly colour: InkName
  /** 0 is calm, 100 is lively. */
  readonly lively: number
  readonly buttons: ButtonsName
  /** A small copy of the person's picture, as a data address. */
  readonly own?: string
  /** Photos the person put on agents, by agent id, as data addresses. */
  readonly faces?: Readonly<Record<string, string>>
}

export const FIRST_LOOK: Look = {
  picture: "orb",
  ink: "grey",
  grain: 9,
  wave: "bars",
  colour: "grey",
  lively: 55,
  buttons: "black",
}

// "cub" stays as the name people's saved settings have; its picture is the claw.
const FILES: Readonly<Record<Exclude<PictureName, "orb" | "own">, string>> = {
  pip,
  dragon,
  bolt,
  lou,
  cub: productMark("openrho"),
}

/** Where the picture's file is; undefined for our orb, which draws itself, and for a picture that is gone. */
export function pictureFile(picture: PictureName, own?: string) {
  if (picture === "orb") return

  return picture === "own" ? own : FILES[picture]
}

// Violet is the ramp's own colour: the role for an agent at work is ink in Black.
const INK_ROLES = { grey: "ink", violet: "ramp-4", blue: "blue", green: "green" } as const satisfies Record<
  InkName,
  string
>

/** An ink by its name in the house colours, so night follows by itself. */
export const inkColour = (ink: InkName) => `var(--rb-${INK_ROLES[ink]})`
