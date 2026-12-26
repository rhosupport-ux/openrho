import { describe, expect, test } from "bun:test"
import fs from "node:fs"
import path from "node:path"
import { SkillFile } from "@openrho/core/config/plugin/skill-file"
import { SkillPick } from "@openrho/core/skill/pick"
import cases from "./pick-cases.json"
import trades from "./pick-trades.json"
import blind from "./pick-trades-2.json"

const directory = path.resolve(import.meta.dir, "../../../../.openrho/skills")
const parsed = fs.readdirSync(directory).flatMap((id) => {
  const file = path.join(directory, id, "SKILL.md")
  const result = SkillFile.parse(directory, file, fs.readFileSync(file, "utf8"))
  return result._tag === "Parsed" ? [result.skill] : []
})
const skills = parsed.flatMap((skill) => (skill.signals ? [{ id: skill.id, signals: skill.signals }] : []))
const look = (ids: readonly string[]) => ids.find((id) => id.startsWith("background-"))?.slice("background-".length)

describe("choosing skills from what a person said", () => {
  test("22 looks, 3 styles, 2 parts, 9 crafts and one check, one kind and twenty jobs carry their own words", () => {
    const count = (category: string) => skills.filter((skill) => skill.signals.category === category).length
    expect(["look", "style", "part", "craft", "check", "kind", "job"].map(count)).toEqual([22, 3, 2, 9, 1, 1, 20])
  })

  for (const item of cases.cases)
    test(item.say.slice(0, 70), () => {
      const { ids } = SkillPick.pick(item.say, skills)
      if ("none" in item && item.none) return expect(ids).toEqual([])
      if (item.looks === null) expect(look(ids)).toBeDefined()
      else if (item.looks.length === 0) expect(look(ids)).toBeUndefined()
      else expect(item.looks as string[]).toContain(look(ids) ?? "none")
      if ("style" in item) expect(ids.filter((id) => id.startsWith("style-"))).toEqual([item.style!])
      if ("shows" in item) expect(ids.includes("show-the-thing")).toBe(item.shows!)
      for (const need of item.needs) expect(ids as string[]).toContain(need)
    })

  test("a set is one look, what every site needs, one craft and one check, whatever is said", () => {
    const everything = skills.flatMap((skill) => skill.signals.triggers).join(" ") + " website"
    const { ids } = SkillPick.pick(everything, skills, { site: true })
    expect(ids.filter((id) => id.startsWith("background-"))).toHaveLength(1)
    expect(ids.filter((id) => id.startsWith("style-"))).toHaveLength(1)
    expect(ids).toHaveLength(7)
  })

  test("the requests people really made stay under 1,220 words", () => {
    const words = (id: string) =>
      parsed
        .find((skill) => skill.id === id)!
        .content.trim()
        .split(/\s+/).length
    for (const item of cases.cases.filter((entry) => !("none" in entry))) {
      const { ids } = SkillPick.pick(item.say, skills)
      expect([item.say, ids.reduce((total, id) => total + words(id), 0) < 1220]).toEqual([item.say, true])
    }
  })

  test("a trade nobody tuned for: never a guessed background, and quiet when no page is meant", () => {
    const every = ["typography", "corners-spacing", "show-the-thing", "design-rules"]
    const right = (list: typeof trades.trades) =>
      list.map((trade) => ({ trade, ids: SkillPick.pick(trade.say, skills).ids as readonly string[] }))
    const basics = (list: typeof trades.trades) =>
      right(list).filter(({ ids }) => every.every((id) => ids.includes(id))).length
    const looks = (list: typeof trades.trades) =>
      right(list).filter(({ trade, ids }) => (trade.look.length ? trade.look.includes(look(ids) ?? "") : !look(ids)))
        .length
    // What it scored when the answers were compared (the second set before any tuning). It may only go up.
    expect(basics(trades.trades)).toBeGreaterThanOrEqual(39)
    expect(looks(trades.trades)).toBeGreaterThanOrEqual(35)
    expect(basics(blind.trades)).toBeGreaterThanOrEqual(16)
    expect(looks(blind.trades)).toBeGreaterThanOrEqual(19)
    for (const say of [...trades.not_a_site, ...blind.not_a_site])
      expect([say, SkillPick.pick(say, skills).ids]).toEqual([say, []])
  })

  test("a wedding is not a welding shop", () => {
    expect(look(SkillPick.pick("i make wedding cakes, website please", skills).ids)).toBeUndefined()
  })

  test("a direction they name limits the looks we guess, never one they ask for", () => {
    const guessed = SkillPick.pick("brutalist website for my flower shop", skills)
    expect(guessed.ids).toContain("style-raw")
    expect(look(guessed.ids)).toBeUndefined()
    const asked = SkillPick.pick("brutalist website with blue sky and soft clouds", skills)
    expect(asked.ids.slice(0, 2)).toEqual(["background-cloud-sky", "style-raw"])
  })

  test("every look belongs to exactly one direction, and a borrowed text keeps its licence", () => {
    for (const skill of skills.filter((item) => item.signals.category === "look"))
      expect(skill.signals.requires.filter((id) => id.startsWith("style-"))).toHaveLength(1)
    for (const id of ["style-raw", "style-quiet", "style-rich", "redesign"]) {
      expect(fs.readFileSync(path.join(directory, id, "LICENSE.txt"), "utf8")).toContain("Copyright (c) 2026 Leonxlnx")
    }
  })

  test("every look is one ready file around the same animation loop", () => {
    const read = (id: string, file: string) => fs.readFileSync(path.join(directory, id, file), "utf8")
    const loop = (text: string) =>
      text.slice(text.indexOf("function bgLife"), text.indexOf("\n}\n", text.indexOf("function bgLife")))
    for (const skill of skills.filter((item) => item.signals.category === "look")) {
      expect(loop(read(skill.id, "background.js"))).toBe(loop(read("background-design", "life.js")))
      expect(read(skill.id, "SKILL.md")).not.toContain("function ")
    }
  })

  test("the same words give the same skills, whatever order the files are found in", () => {
    for (const say of ["website for a yoga studio, calm", "i need a website", "make me something beautiful"]) {
      expect(SkillPick.pick(say, skills.toReversed())).toEqual(SkillPick.pick(say, skills))
    }
  })

  test("a word that is ruled out does not bring its skill", () => {
    const { ids } = SkillPick.pick("website for my roofing company, no clouds please", skills)
    expect(look(ids)).toBeUndefined()
    expect(ids as string[]).toEqual(["typography", "show-the-thing", "corners-spacing", "design-rules"])
  })

  test("everyday words that only look like a style are left alone", () => {
    for (const say of [
      "open chrome and check my email",
      "i felt sick yesterday, draft a text to my boss",
      "give me a recipe for hot sauce",
      "make something that renames all my photos by date",
      "make a heat map of the error counts in excel",
    ])
      expect([say, SkillPick.pick(say, skills).ids]).toEqual([say, []])
  })

  // The first three are the owner's own words from the trial of 24 December. A strong free model that had to choose by itself
  // left the skill unread in the shooter and drew a dark world of bare boxes.
  test("something in 3D to touch or play brings make-it-3d alone", () => {
    for (const say of [
      "a five storey pagoda that falls together floor by floor when I point at it",
      "a small world where I shoot scavengers among ruins, with reload and sound",
      "two robot hands stacking blocks",
      "make me a 3d scene of a lighthouse at night",
      "build a three.js engine that falls apart when i click it",
      "i want a little first person shooter",
      "a 3d printed robot hand",
      "two robot hands holding a letter",
    ])
      expect([say, SkillPick.pick(say, skills).ids]).toEqual([say, ["make-it-3d"]])
  })

  test("words about 3D that ask for something else stay without it", () => {
    for (const say of [
      "why does my robot arm shake", "a poem about two robot hands", "fix the crash in the shooter", "is there a good exploded view of a gearbox",
      "a script that sorts my 3d scenes by date", "find my 3d game folder", "a letter to my landlord, the ceiling falls apart",
      "website for a robot arm repair shop", "a picture of a robot hand", "a story about two robot hands", "a review of a 3d game",
      "a logo with a robot arm", "a t-shirt with a robot hand", "a tutorial about a 3d scene", "a screenshot of a 3d scene",
      "a summary of the shooter", "my 3d game crashes on start", "this 3d scene is too dark", "my robot hand is broken",
    ])
      expect([say, SkillPick.pick(say, skills).ids.includes("make-it-3d")]).toEqual([say, false])
  })

  // Slides and papers come with a package, so these stand in for its skills.
  describe("something other than a website", () => {
    const kind = (id: string, triggers: string[], requires: string[] = []) => ({
      id,
      signals: { category: "kind" as const, triggers, subjects: [], requires },
    })
    const deck = (id: string, subjects: string[], triggers: string[] = []) => ({
      id,
      signals: { category: "look" as const, triggers, subjects, requires: ["slides"] },
    })
    const added = [
      ...skills,
      kind("slides", ["slides", "slide deck", "presentation", "powerpoint", "pitch deck"], ["deck-plain"]),
      kind("invoice", ["invoice", "receipt"]),
      kind("price-list", ["price list"]),
      deck("deck-daisy", ["class", "kids"], ["flowers"]),
      deck("deck-plain", ["sales"]),
    ]
    const picked = (say: string) => SkillPick.pick(say, added).ids as readonly string[]

    for (const [say, ids] of [
      ["make slides for my bakery's loan meeting", ["slides", "deck-plain"]],
      ["i need a presentation about bees for my class", ["slides", "deck-daisy"]],
      ["powerpoint for monday, sales numbers", ["slides", "deck-plain"]],
      ["make me an invoice for a client", ["invoice"]],
      ["price list for my nail salon i can print", ["price-list"]],
      ["a pitch deck with flowers on it", ["slides", "deck-daisy"]],
      ["make slides about my website", ["slides", "deck-plain"]],
      ["presentation about our new app, for the class", ["slides", "deck-daisy"]],
      ["it's about bees. make slides for the kids", ["slides", "deck-daisy"]],
      ["i want to make an invoice", ["invoice"]],
    ] as const)
      test(say, () => expect(picked(say)).toEqual(ids))

    test("a website stays a website, and never wears a slide deck", () => {
      for (const say of [
        "make me a website for my bakery",
        "website for my nail salon with a price list",
        "a website for our sales class with flowers",
        "landing page for my invoice app",
        "make a website about slides",
      ])
        expect([say, picked(say)]).toEqual([say, SkillPick.pick(say, skills).ids])
    })

    test("quiet when it is only mentioned", () => {
      for (const say of [
        "email my slides to Tom",
        "how do i write an invoice",
        "the invoice total is wrong, fix the bug",
        "add an invoice screen to the app",
        "what should i say in my presentation",
        "read this invoice and tell me what i owe",
        "summarize the slides in this folder",
        "when is the presentation",
        "no slides, just tell me",
        "i want to talk about the slides",
        "we need to discuss the invoice before friday",
      ])
        expect([say, picked(say)]).toEqual([say, []])
    })
  })
})

describe("a connector's skill comes with the words that ask for its job", () => {
  const jobs: Record<string, string[]> = {
    "make-a-picture": [
      "make me a picture of a fox reading the newspaper",
      "can you draw me a dragon for my son's birthday card",
      "i need a book cover for my cookbook, make a book cover with lemons",
    ],
    whiteboard: [
      "draw me a plan of the house",
      "make a whiteboard of my week",
      "give me a whiteboard for the kitchen",
      "draw a flowchart of how an order goes",
      "can you draw me a floor plan with the kitchen on the left",
      "i need a mind map for my book",
    ],
    "shape-it": [
      "make this part thicker",
      "can you change the 3d model so the lid fits",
      "i want a 3d model to print, a hook for my keys",
    ],
    "read-a-picture": [
      "read this receipt and tell me what the tip was",
      "what does this letter say? i cant read the handwriting",
      "copy the text from these three scans",
      "read this photo of our whiteboard and type it out",
    ],
    "write-down-audio": [
      "transcribe this for me please",
      "heres the meeting recording, who promised what",
      "i need subtitles for my wedding video",
    ],
    "pick-a-voice": [
      "which voices do you have",
      "i want a calmer voice for the phone line",
      "find me a voice that sounds like a grandma",
    ],
    "answer-a-review": [
      "theres 4 review comments on my branch can you go through them",
      "apollo said line 40 is wrong, is it",
      "fix the comments on my pull request",
    ],
    "order-a-server": [
      "i need a server that stays on",
      "can this keep going while my computer is off",
      "do i need a bigger server",
    ],
    "web-research": [
      "look it up, dont guess",
      "whats the latest version of node",
      "search online for the bus times on christmas",
    ],
  }
  for (const [id, sentences] of Object.entries(jobs))
    for (const say of sentences)
      test(say, () => {
        expect(SkillPick.pick(say, skills).ids).toEqual([id])
        // The same words always give the same answer.
        expect(SkillPick.pick(say, skills)).toEqual(SkillPick.pick(say, skills.toReversed()))
      })

  for (const say of [
    "write a function that transcribes audio",
    "add a voice memo button to the app",
    "the server returns 500 when i save",
    "what is a picture frame made of",
    "what is excalidraw",
    "how do i use excalidraw",
    "what is a whiteboard",
    "tell me about excalidraw",
    "hello",
    "why is my test red",
    "what is the plan for tomorrow",
    "rename the voice variable",
    "dont make a picture, just tell me",
    "how much memory does this use",
    "change the model to opus",
    "change this model to a cheaper one",
  ])
    test(`nothing for: ${say}`, () => expect(SkillPick.pick(say, skills).ids).toEqual([]))

  test("a page being made keeps its own set: no job joins it", () => {
    const { ids } = SkillPick.pick("make me a website for my bakery, and make a picture of a croissant for it", skills)
    expect(ids as string[]).toContain("typography")
    expect(ids as string[]).not.toContain("make-a-picture")
  })

  test("a recording handed over says enough by itself; a photo does not", () => {
    expect(SkillPick.pick("what did they decide?", skills, { files: ["Tuesday.M4A"] }).ids).toEqual([
      "write-down-audio",
    ])
    expect(SkillPick.pick("what did they decide?", skills, { files: ["whiteboard.jpg"] }).ids).toEqual([])
    expect(SkillPick.pick("write a function that reads the length", skills, { files: ["a.mp3"] }).ids).toEqual([])
  })

  test("somebody else's skill that only brings words is a job, and one loose word is not enough to go by", () => {
    const read = (triggers: string) => {
      const file = path.join(directory, "park-map", "SKILL.md")
      const result = SkillFile.parse(
        directory,
        file,
        `---\nname: park-map\ndescription: x\ntriggers: ${triggers}\n---\nDraw it.\n`,
      )
      return result._tag === "Parsed" ? result.skill.signals : undefined
    }
    expect(read('["map of the park", "park"]')).toEqual({
      category: "job",
      triggers: ["map of the park"],
      subjects: [],
      requires: [],
    })
    expect(read('["park"]')).toBeUndefined()
  })
})
