import type { SkillInfo } from "@openrho/client/promise"

/** Where a skill shows on the page. */
export type Group = "background" | "style" | "craft" | "selling" | "everyday" | "print" | "yours"

export type Card = {
  readonly name: string
  /** What it makes better, in one line. */
  readonly line: string
  readonly group: Group
  /** Its before and after pictures, `pictures/<picture>-0.webp` and `-1.webp`. */
  readonly picture?: string
  /** Something a person would really say that brings it along. */
  readonly sentence?: string
}

/** The tabs at the top; "design" holds three groups. */
export const TABS = ["design", "selling", "everyday", "yours"] as const

export type Tab = (typeof TABS)[number]

export const GROUPS: Record<Tab, readonly Group[]> = {
  design: ["background", "style", "craft"],
  selling: ["selling"],
  everyday: ["everyday", "print"],
  yours: ["yours"],
}

/** Our own skills in plain words, in the order they show. A skill that is not here is one the person or a project added. */
const OURS: Record<string, Card> = {
  "background-grass-texture": {
    name: "Meadow",
    line: "Grass that bends in the wind",
    group: "background",
    picture: "grass-texture",
    sentence: "a website for my kid's soccer team",
  },
  "background-water-ripples": {
    name: "Pool water",
    line: "Sunlight in water; a tap makes a ring",
    group: "background",
    picture: "water-ripples",
    sentence: "my dad fixes boats, make him a website",
  },
  "background-iridescent-shapes": {
    name: "Pearl shine",
    line: "A glossy shape that changes color",
    group: "background",
    picture: "iridescent-shapes",
    sentence: "i do nails with gems, make me a site",
  },
  "background-halftone": {
    name: "Printed dots",
    line: "Dots like an old comic or newspaper",
    group: "background",
    picture: "halftone",
    sentence: "website for my band, we're loud",
  },
  "background-felt": {
    name: "Pool table",
    line: "A game of pool that plays itself",
    group: "background",
    picture: "felt",
    sentence: "website for my pool hall",
  },
  "background-cloud-sky": {
    name: "Blue sky",
    line: "Clouds drift by behind your words",
    group: "background",
    picture: "cloud-sky",
    sentence: "a website for my hot air balloon rides",
  },
  "background-ascii-pixels": {
    name: "Night city in text",
    line: "A skyline made of letters that flicker",
    group: "background",
    picture: "ascii-pixels",
    sentence: "a homepage for my server company, terminal style",
  },
  "background-blueprint-grid": {
    name: "Drafting paper",
    line: "A pen draws your thing, line by line",
    group: "background",
    picture: "blueprint-grid",
    sentence: "portfolio site for an architect",
  },
  "background-blurred-photo": {
    name: "Soft photo",
    line: "A photo out of focus, slowly breathing",
    group: "background",
    picture: "blurred-photo",
    sentence: "a site for my slow travel tours, blurry photo look",
  },
  "background-contour-lines": {
    name: "Map lines",
    line: "Hills on a map that move under a finger",
    group: "background",
    picture: "contour-lines",
    sentence: "landing page for a hiking app",
  },
  "background-dithered-image": {
    name: "Two-ink moon",
    line: "A moon made of dots, turning slowly",
    group: "background",
    picture: "dithered-image",
    sentence: "a site for my telescope shop",
  },
  "background-fluted-glass": {
    name: "Ribbed glass",
    line: "Warm light behind ribbed glass",
    group: "background",
    picture: "fluted-glass",
    sentence: "i sell big clear ice for bars, make me a site",
  },
  "background-grainy-gradient": {
    name: "Color and film grain",
    line: "Slow color with a film look",
    group: "background",
    picture: "grainy-gradient",
    sentence: "a site for my laser light shows",
  },
  "background-impressionist-painting": {
    name: "Oil painting",
    line: "A Monet, with the light moving on it",
    group: "background",
    picture: "impressionist-painting",
    sentence: "a site for my flower shop that looks like a monet",
  },
  "background-lens-distortion": {
    name: "Fisheye",
    line: "A glass lens gliding over a grid",
    group: "background",
    picture: "lens-distortion",
    sentence: "photographer website, fish eye look",
  },
  "background-paper-texture": {
    name: "Paper and leaf shade",
    line: "Warm paper with leaves moving in the sun",
    group: "background",
    picture: "paper-texture",
    sentence: "my grandma's bakery is 50 this year, make her a site",
  },
  "background-pixel-mosaic": {
    name: "Chunky pixels",
    line: "Big color tiles that flow like water",
    group: "background",
    picture: "pixel-mosaic",
    sentence: "8 bit looking site for my retro game store",
  },
  "background-single-hue-landscape": {
    name: "Misty hills",
    line: "Blue ridges that slide past each other",
    group: "background",
    picture: "single-hue-landscape",
    sentence: "a page for my mountain cabin rental",
  },
  "background-speckled-graphite": {
    name: "Dark stone",
    line: "Black rock with silver that glints",
    group: "background",
    picture: "speckled-graphite",
    sentence: "i find meteorites and sell them, make a site",
  },
  "background-square-dot-grid": {
    name: "LED board",
    line: "Little lights with a wave running through",
    group: "background",
    picture: "square-dot-grid",
    sentence: "website for our led sign company",
  },
  "background-stippled-gradient": {
    name: "Ink dots",
    line: "Ink that spreads on paper",
    group: "background",
    picture: "stippled-gradient",
    sentence: "a site for my tattoo studio",
  },
  "background-thermal-gradient": {
    name: "Heat camera",
    line: "Glowing heat that follows a finger",
    group: "background",
    picture: "thermal-gradient",
    sentence: "i make hot sauce in my garage, need a site",
  },
  "style-raw": {
    name: "Raw and printed",
    line: "Giant type, thin lines, one color",
    group: "style",
    picture: "style-raw",
    sentence: "brutalist site for my print shop, huge type",
  },
  "style-quiet": {
    name: "Quiet and editorial",
    line: "Room to breathe, like a good magazine",
    group: "style",
    picture: "style-quiet",
    sentence: "clean minimal website for my pottery studio",
  },
  "style-rich": {
    name: "Rich and polished",
    line: "Deep, warm and a little expensive",
    group: "style",
    picture: "style-rich",
    sentence: "luxury website for a watch dealer",
  },
  redesign: {
    name: "Fix my site",
    line: "Keeps your words, fixes the look",
    group: "craft",
    picture: "redesign",
    sentence: "my website is so outdated, redesign it",
  },
  typography: {
    name: "Better type",
    line: "Headlines with character, text that reads well",
    group: "craft",
    picture: "typography",
    sentence: "the font on this page is ugly",
  },
  "oklch-colour": {
    name: "Better color",
    line: "Few colors that belong together",
    group: "craft",
    picture: "oklch-colour",
    sentence: "the colors look muddy on this page",
  },
  "corners-spacing": {
    name: "Neat spacing",
    line: "Even gaps, corners that match",
    group: "craft",
    picture: "corners-spacing",
    sentence: "the spacing on this screen is all over the place",
  },
  "depth-light": {
    name: "Light and depth",
    line: "Buttons you want to press, soft real shadows",
    group: "craft",
    picture: "depth-light",
    sentence: "the cards on this page need better shadows",
  },
  "ui-motion": {
    name: "Smooth motion",
    line: "Things move from where they live",
    group: "craft",
    picture: "ui-motion",
    sentence: "the drawer should slide in smoother",
  },
  "ui-states": {
    name: "Nothing left blank",
    line: "Empty, loading and error screens that help",
    group: "craft",
    picture: "ui-states",
    sentence: "the empty state on the inbox looks sad",
  },
  "ux-laws": {
    name: "Easy to use",
    line: "One clear thing to do on every screen",
    group: "craft",
    picture: "ux-laws",
    sentence: "people get lost in the menu, too many options",
  },
  "bottom-sheet-system": {
    name: "Slide-up panels",
    line: "A panel that follows the finger and stops where it should",
    group: "craft",
    picture: "bottom-sheet-system",
    sentence: "add a bottom sheet to the map screen",
  },
  "design-study": {
    name: "Learn from a page",
    line: "Measures how a page you like is made and writes it down as a style",
    group: "craft",
    picture: "design-study",
    sentence: "study how this page looks and make a style of it",
  },
  "frontend-design": {
    name: "A bold direction",
    line: "Picks one clear idea for the whole page and sees it through",
    group: "craft",
    picture: "frontend-design",
    sentence: "make this page look like nobody else's",
  },
  "design-rules": {
    name: "Final check",
    line: "Looks at phone and desktop before it says done",
    group: "craft",
    picture: "design-rules",
    sentence: "check the design of this page",
  },
  "show-the-thing": {
    name: "Show the thing",
    line: "A real picture of what you sell, up front",
    group: "selling",
    picture: "show-the-thing",
    sentence: "i sell hot sauce, make me a website",
  },
  "honest-commerce": {
    name: "Honest prices",
    line: "Clear totals, no tricks, easy to cancel",
    group: "selling",
    picture: "honest-commerce",
    sentence: "pricing page with three plans",
  },
  "saas-flows": {
    name: "Sign up and pay",
    line: "Sign-in, settings and checkout that just work",
    group: "selling",
    picture: "saas-flows",
    sentence: "make a sign up and login screen",
  },
  "web-research": {
    name: "Look it up",
    line: "Few good searches, checked, with the link beside each claim",
    group: "everyday",
    picture: "web-research",
    sentence: "what does a new roof cost this year",
  },
  "make-it-3d": {
    name: "Make it 3D",
    line: "A piece you can turn or a small game, looked at and corrected before it says done",
    group: "everyday",
    picture: "make-it-3d",
    sentence: "two robot hands stacking blocks",
  },
  whiteboard: {
    name: "Whiteboard",
    line: "Boxes you can move, rename and color",
    group: "everyday",
    picture: "whiteboard",
    sentence: "draw me a plan of the house",
  },
  "shape-it": {
    name: "Shape it",
    line: "3D models you both change at the same time",
    group: "everyday",
    picture: "whiteboard",
    sentence: "make a hook for my keys to print",
  },
  // Each works with one of our connectors, and says what to add when it is not there.
  "make-a-picture": {
    name: "Make a picture",
    line: "Asks for the right shape and light, and looks before it says done",
    group: "everyday",
    picture: "make-a-picture",
    sentence: "a white ceramic owl for my shop page",
  },
  "read-a-picture": {
    name: "Read a picture",
    line: "Every word from a receipt, a scan or a sign, added up and checked",
    group: "everyday",
    picture: "read-a-picture",
    sentence: "what did i spend, here are my receipts",
  },
  "write-down-audio": {
    name: "Write it down",
    line: "A recording becomes text, with who does what by when",
    group: "everyday",
    picture: "write-down-audio",
    sentence: "write down this voice memo",
  },
  "pick-a-voice": {
    name: "Find a voice",
    line: "Three that fit, to hear before you choose",
    group: "everyday",
    picture: "pick-a-voice",
    sentence: "i need a calm voice for my phone line",
  },
  "answer-a-review": {
    name: "Answer a review",
    line: "Checks each comment in the code, fixes what is true, answers the rest",
    group: "everyday",
    picture: "answer-a-review",
    sentence: "go through the comments on my pull request",
  },
  "order-a-server": {
    name: "Find a server",
    line: "The smallest that fits, and what it costs each month",
    group: "everyday",
    picture: "order-a-server",
    sentence: "this should keep running when my laptop is off",
  },
  // Add-ons bring these along; they show once the person has the add-on.
  slides: {
    name: "Slides",
    line: "A talk on a few clean pages, shown with the arrow keys",
    group: "everyday",
    picture: "slides",
    sentence: "make slides for my talk on friday",
  },
  invoice: {
    name: "Invoice",
    line: "Adds up by itself, ready to print or send as a PDF",
    group: "everyday",
    picture: "invoice",
    sentence: "make an invoice for the kitchen job",
  },
  "price-list": {
    name: "Price list",
    line: "Your prices on one page to hang up or send",
    group: "everyday",
    picture: "price-list",
    sentence: "make a price list for my salon",
  },
  driverho: {
    name: "Use this computer",
    line: "Looks first, clicks second, and checks that it worked",
    group: "everyday",
    sentence: "fill in the form that is open on my screen",
  },
  "front-desk": {
    name: "Front desk",
    line: "Calls, customers and bookings, and no text goes out without your yes",
    group: "everyday",
    sentence: "who called today and what did they want",
  },
  // ShapeRho: things you print. Kept together, below what the add-ons bring.
  "shaperho-measured-part": {
    name: "Parts that fit",
    line: "Brackets, stands and hooks to the millimetre",
    group: "print",
    picture: "shaperho-measured-part",
    sentence: "make me a phone stand",
  },
  "shaperho-figure": {
    name: "Figures and pots",
    line: "Animals, characters and planters, from words or a photo",
    group: "print",
    picture: "shaperho-figure",
    sentence: "make a planter that looks like a fox",
  },
  "shaperho-personalise": {
    name: "Names and logos",
    line: "Sharp letters and a second color, spelled right",
    group: "print",
    picture: "shaperho-personalise",
    sentence: "make a name tag for maya",
  },
  "shaperho-surface": {
    name: "Stone, brick and grip",
    line: "A surface you can feel, not a picture of one",
    group: "print",
    picture: "shaperho-surface",
    sentence: "make my 3d print look like stone",
  },
  "shaperho-moving": {
    name: "Things that move",
    line: "Wiggly animals, hinges and clickers in one piece",
    group: "print",
    picture: "shaperho-moving",
    sentence: "i want a 3d printed snake that wiggles",
  },
  "shaperho-wires": {
    name: "Room for wires",
    line: "A way through for cables and lights, with solid walls round it",
    group: "print",
    picture: "shaperho-wires",
    sentence: "i need a hole for the wires in my 3d model",
  },
  "shaperho-strong": {
    name: "Will it hold",
    line: "Works out the load and puts plastic where it counts",
    group: "print",
    picture: "shaperho-strong",
    sentence: "will this 3d print hold 5 kg",
  },
  "shaperho-match-picture": {
    name: "Match my picture",
    line: "Compares side by side until the differences are gone",
    group: "print",
    picture: "shaperho-match-picture",
    sentence: "my 3d model does not look like the photo",
  },
  "shaperho-kit": {
    name: "Kits and big things",
    line: "Cuts to fit your printer and writes the steps",
    group: "print",
    picture: "shaperho-kit",
    sentence: "how do i put this 3d printed kit together",
  },
  "shaperho-faster": {
    name: "Print it faster",
    line: "Fewer hours and less plastic, same look",
    group: "print",
    picture: "shaperho-faster",
    sentence: "how do i make this 3d print faster",
  },
  "shaperho-print-ready": {
    name: "Ready to print",
    line: "Checks walls and supports, then gives you the file",
    group: "print",
    picture: "shaperho-print-ready",
    sentence: "will this 3d print come out right",
  },
}

/** Skills the engine carries for itself, not something to browse, and never the person's own. */
const HIDDEN = new Set(["openrho", "report", "codemode-agents", "browser", "background-design"])

export type Entry = Card & { readonly id: string; readonly skill: SkillInfo }

/** Every skill to show, ours first in our order, then the person's by name. */
export function entries(skills: readonly SkillInfo[]): readonly Entry[] {
  const order = Object.keys(OURS)
  const place = (id: string) => (id in OURS ? order.indexOf(id) : order.length)

  return skills
    .filter((skill) => !HIDDEN.has(skill.id))
    .map((skill) => {
      const card = Object.hasOwn(OURS, skill.id) ? OURS[skill.id] : undefined

      return {
        id: skill.id,
        skill,
        ...(card ?? { name: skill.name, line: skill.description ?? "", group: "yours" as const }),
      }
    })
    .toSorted((a, b) => place(a.id) - place(b.id) || a.name.localeCompare(b.name))
}

/** Our connectors and add-ons, and the skills each one works with. */
const WITH: Record<string, readonly string[]> = {
  search: ["web-research"],
  imagine: ["make-a-picture"],
  vision: ["read-a-picture"],
  voice: ["write-down-audio", "pick-a-voice"],
  reviews: ["answer-a-review"],
  design: ["slides", "invoice", "price-list"],
  driverho: ["driverho"],
  deskrho: ["front-desk"],
  // oxlint-disable-next-line anti-slop/no-shape-in-symbol-names -- the connector's own id
  shaperho: [
    "shaperho-measured-part",
    "shaperho-figure",
    "shaperho-personalise",
    "shaperho-surface",
    "shaperho-moving",
    "shaperho-wires",
    "shaperho-strong",
    "shaperho-match-picture",
    "shaperho-kit",
    "shaperho-faster",
    "shaperho-print-ready",
  ],
}

/** The plain names of the skills a connector or add-on works with, to show on its card. */
export const skillsWith = (id: string) =>
  Object.hasOwn(WITH, id) ? WITH[id]!.map((skill) => OURS[skill]!.name).join(", ") : undefined

/** Ours has a plain name; anything else keeps the name it came with. */
export const cardName = (id: string, fallback: string) => (Object.hasOwn(OURS, id) ? OURS[id]!.name : fallback)

export function matches(entry: Entry, query: string) {
  const wanted = query.trim().toLowerCase()

  const words = [
    entry.name,
    entry.line,
    entry.id,
    ...(entry.skill.signals?.triggers ?? []),
    ...(entry.skill.signals?.subjects ?? []),
  ]

  return !wanted || words.join(" ").toLowerCase().includes(wanted)
}

type Rule = { readonly action: string; readonly resource: string; readonly effect: string }

/** Off is a rule in the settings that denies this very skill. The last rule about it wins. */
export function isOff(id: string, rules: readonly Rule[]) {
  return (
    rules.findLast((rule) => rule.action === "skill" && (rule.resource === id || rule.resource === "*"))?.effect ===
    "deny"
  )
}

export type Used = { readonly id: string; readonly why: string }

/** Which skills the app chose for a message, and the words that chose them (core/plugin/skill-pick.ts). */
export function usedSkills(metadata: Record<string, unknown> | undefined): readonly Used[] {
  const chosen = metadata?.["openrho/skills"]

  if (typeof chosen !== "object" || chosen === null) return []

  return Object.entries(chosen).flatMap(([id, why]) => (typeof why === "string" ? [{ id, why }] : []))
}

/** Where one of the person's skills comes from. A project's own are named after its folder. */
export type From = { readonly kind: "yours" | "project" | "claude" | "github"; readonly folder?: string }

const PLACED = /^(.*)[\\/]\.(claude|agents|rho|openrho|opencode)[\\/](?:.*[\\/])?skills?[\\/]/

export function cameFrom(skill: SkillInfo, home: string): From {
  if (skill.own) return { kind: "yours" }

  if (skill.from) return { kind: /(?:^|\/\/|www\.)github\.com\//i.test(skill.from) ? "github" : "yours" }
  const placed = PLACED.exec(skill.path)

  if (!placed) return { kind: "yours" }
  const same = (path: string) => path.replaceAll("\\", "/").replace(/\/+$/, "").toLowerCase()

  if (same(placed[1]) !== same(home)) return { kind: "project", folder: placed[1] }

  return { kind: placed[2] === "claude" ? "claude" : "yours" }
}

export type Sort = "name" | "new" | "on"

export function sorted(list: readonly Entry[], by: Sort) {
  if (by === "new") return list.toSorted((a, b) => (b.skill.changed ?? 0) - (a.skill.changed ?? 0))

  return list.toSorted(
    (a, b) =>
      (by === "on" ? Number(b.skill.on !== false) - Number(a.skill.on !== false) : 0) || a.name.localeCompare(b.name),
  )
}
