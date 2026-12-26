import { describe, expect, test } from "bun:test"
import fs from "node:fs"
import path from "node:path"
import { SkillFile } from "@openrho/core/config/plugin/skill-file"
import { SkillPick } from "@openrho/core/skill/pick"

const directory = path.resolve(import.meta.dir, "../../../../.openrho/skills")

const parsed = fs.readdirSync(directory).flatMap((id) => {
  const file = path.join(directory, id, "SKILL.md")
  const result = SkillFile.parse(directory, file, fs.readFileSync(file, "utf8"))
  return result._tag === "Parsed" ? [result.skill] : []
})

const skills = parsed.flatMap((skill) => (skill.signals ? [{ id: skill.id, signals: skill.signals }] : []))
const printing = parsed.filter((skill) => skill.id.startsWith("shaperho-"))
const base = "shaperho-print-ready"

const short = (ids: readonly string[]) => ids.map((id) => id.replace("shaperho-", ""))

// Written before the rule: what somebody with a printer says, and the one skill besides the last check that it needs.
const FIRST: readonly (readonly [string, string])[] = [
  ["make me a phone stand", "measured-part"],
  ["i need a shelf bracket that sticks out 15 cm", "measured-part"],
  ["3d print a dragon for my son", "figure"],
  ["make a planter that looks like a fox", "figure"],
  ["make a name tag for maya", "personalise"],
  ["can you 3d print keychains with my logo on them", "personalise"],
  ["i want a 3d printed snake that wiggles", "moving"],
  ["make my 3d print look like stone", "surface"],
  ["will this 3d print hold 5 kg", "strong"],
  ["how do i make this 3d print faster, it says 14 hours", "faster"],
  ["i need a hole for the wires in my 3d model", "wires"],
  ["how do i put this 3d printed kit together", "kit"],
  ["my 3d model does not look like the photo", "match-picture"],
  // A first request goes on with what the thing is for, what it has, or when it is wanted: the thing still names the job.
  ["make a phone case", "measured-part"],
  ["make a case for my phone", "measured-part"],
  ["make a box for my desk", "measured-part"],
  ["make a stand for my tablet", "measured-part"],
  ["make a holder for my headphones", "measured-part"],
  ["make a sign for my shop", "personalise"],
  ["make a box that holds pens", "measured-part"],
  ["make a box for the desk", "measured-part"],
  ["make a box with a hole", "measured-part"],
  ["make a box now", "measured-part"],
  ["make a raspberry pi case", "measured-part"],
  ["3d print a phone case", "measured-part"],
  // What it is for and where it goes are said with a thing, not only a place: "for a phone", "in the kitchen".
  ["make a holder for a phone", "measured-part"],
  ["make a case for a phone", "measured-part"],
  ["make a stand for a tablet", "measured-part"],
  ["make a box for the cat", "measured-part"],
  ["make a box in the kitchen", "measured-part"],
  ["make a box on my desk", "measured-part"],
  ["make a tray for keys", "measured-part"],
  // The card says "brackets, stands and hooks": the plain nouns work too.
  ["make a hook", "measured-part"],
  ["make a bulb holder", "measured-part"],
  // A picture frame is a frame, not a picture.
  ["make a picture frame", "measured-part"],
  ["make an image holder", "measured-part"],
  ["make a sticker holder", "measured-part"],
]

// Once the chat is about printing, plain words are enough.
const LATER: readonly (readonly [string, string])[] = [
  ["now put her name on it", "personalise"],
  ["it takes too many hours", "faster"],
  ["will it hold a heavy pot", "strong"],
  ["can the tail move", "moving"],
  ["i want bricks on the wall", "surface"],
  ["there has to be room for a cable", "wires"],
  ["it doesn't look like the picture i sent", "match-picture"],
  ["how does it go together", "kit"],
  // A number written against its unit is how most people write a measure.
  ["the slot is 2mm too narrow, open it up", "measured-part"],
  ["measured the gap again, it is 73mm, sorry", "measured-part"],
]

// Nothing here is about printing, whatever word it shares with it.
const NEVER = [
  "store the token in the keychain",
  "make it hold the lock a bit longer",
  "make me a website for my 3d printing shop",
  "add an stl viewer to my app",
  "write a hook that loads the user",
  "print the first ten lines",
  "make the query faster",
  "the name tag component is broken",
  "sort this vector with the stl",
  "load a 3d model in three.js",
  "find a phone stand on amazon",
  // Words that are a plastic or a print problem, and something else too.
  "the abs light is on in my car",
  "the asa firewall is down",
  "my tpu is slow",
  "the roof overhang is too big",
  "the slicer in the kitchen is broken",
  "there is a floating piece in my soup",
  "the stringing on my guitar is off",
  "the first layer of paint is peeling",
  "the nozzle on the garden hose leaks",
  "the infill in the wall is damp",
  "it takes too many hours",
  "how do i put this together",
  // A photo, a logo, a sketch: something to look at, not something to print.
  "print a photo",
  "print this photo",
  "print a picture",
  "print a label",
  "make a logo",
  "make a sketch",
  "make a drawing",
  "make a pattern",
  "make a character",
]

// The chat was about printing and the person went on to something else that shares a word with it.
const MOVED_ON = [
  "sorry different thing, the react hook for the form is stale",
  "the box model in css is adding 16px i didnt want",
  "scale this chart so the axis starts at zero",
  "the texture mapping on the photo shader is stretched",
  "we need a suggestion box page on the intranet",
  // Ordinary sentences that share a word with a part, but have nothing to do with printing.
  "move the file to my desktop",
  "click the button",
  "the battery is low",
  "my legs hurt",
  "what is the weight of this",
  "the cat is asleep",
  // A switch for a lamp or the television is not a change to a printed thing.
  "turn on the light",
  "turn off the tv",
]

describe("a job with tools of its own", () => {
  test("every ShapeRho skill can be chosen", () => {
    expect(printing).toHaveLength(11)
    for (const skill of printing) expect([skill.id, skill.signals?.category]).toEqual([skill.id, "job"])
    const chosen = new Set([...FIRST, ...LATER].map(([, id]) => id))
    expect([...chosen, "print-ready"].toSorted()).toEqual(short(printing.map((skill) => skill.id)).toSorted())
  })

  for (const [say, id] of FIRST)
    test(say, () => {
      const { ids, because } = SkillPick.pick(say, skills)
      expect(short(ids).slice(0, 2)).toEqual(["print-ready", id])
      expect(ids.length).toBeLessThan(4)
      for (const picked of ids) expect(because[picked]).toBeTruthy()
    })

  for (const [say, id] of LATER)
    test(`later: ${say}`, () => {
      expect(short(SkillPick.pick(say, skills, { had: new Set([base]) }).ids)[1]).toBe(id)
    })

  for (const say of NEVER)
    test(`never: ${say}`, () => {
      expect(SkillPick.pick(say, skills).ids.filter((id) => id.startsWith("shaperho-"))).toEqual([])
    })

  for (const say of MOVED_ON)
    test(`moved on: ${say}`, () => {
      expect(SkillPick.pick(say, skills, { had: new Set([base]) }).ids.filter((id) => id.startsWith("shaperho-"))).toEqual([])
    })

  test("a question about printing alone brings only the last check", () => {
    for (const say of ["will my stl print", "which filament is best outdoors", "my bambu stopped halfway"])
      expect(short(SkillPick.pick(say, skills).ids)).toEqual(["print-ready"])
  })

  test("a chat about printing can still be asked for a website", () => {
    const { ids } = SkillPick.pick("now make me a website that shows it", skills, { had: new Set([base]) })
    expect(ids).toContain("typography")
    expect(ids.some((id) => id.startsWith("shaperho-"))).toBe(false)
  })

  // What the second reader found: each line came out wrong once.
  // Slides and invoices come with the design add-on: the picker sees them like these.
  const kind = (id: string, trigger: string) => ({
    id: id as (typeof skills)[number]["id"],
    signals: { ...skills[0]!.signals, category: "kind" as const, triggers: [trigger], subjects: [], requires: [] },
  })
  const addons = [...skills, kind("slides", "slides"), kind("invoice", "invoice")]
  const hadPrint = { had: new Set([base]) }
  const found: readonly (readonly [string, readonly string[], Parameters<typeof SkillPick.pick>[2]?])[] = [
    ["make slides about my 3d print", ["slides"]],
    ["make an invoice for my 3d printed parts", ["invoice"]],
    ["make me a picture of a statue", ["make-a-picture"]],
    ["make a book cover with a statue on it", ["make-a-picture"]],
    ["draw me a cat", ["make-a-picture"], hadPrint],
    ["a 28mm spacer", ["print-ready", "measured-part"]],
    ["28mm spacer", ["print-ready", "measured-part"]],
    ["my phone stand is too big", ["print-ready", "measured-part"]],
    ["write a poem about a vase", []],
    ["the spacer between the cards is too big", []],
    ["my lamp needs a new filament bulb", []],
    ["make a phone stand for the page", []],
    ["make a phone stand app", []],
    ["3d print a box for my cat", ["print-ready", "measured-part"]],
    ["3d print a bracket for the light", ["print-ready", "measured-part"]],
    ["what time is it", [], hadPrint],
    ["the light is too bright", [], hadPrint],
    ["hold on a second", [], hadPrint],
    ["make a bracket", ["print-ready", "measured-part"]],
    ["make a hinge", ["print-ready", "moving"]],
    ["a vase", ["print-ready", "figure"]],
    ["stl", ["print-ready"]],
    ["make this printable", ["print-ready"], { files: ["phone-stand.stl"] }],
    ["add this to my app", [], { files: ["phone-stand.stl"] }],
    // The nouns the skills' own cards and descriptions use.
    ["make a figure", ["print-ready", "figure"]],
    ["make a stand", ["print-ready", "measured-part"]],
    ["make a box", ["print-ready", "measured-part"]],
    ["3d print boxes", ["print-ready", "measured-part"]],
    // Inches, the other measure the part skill knows.
    ["a 6 inch spacer", ["print-ready", "measured-part"]],
    ["a 6 inch phone stand", ["print-ready", "measured-part"]],
    // A printed holder for a bulb is a print; a lamp's filament and a C++ container are not.
    ["make a 3d printed bulb holder", ["print-ready", "measured-part"]],
    ["my lamp needs a new filament", []],
    ["the stl container is slow", []],
    // Software that only mentions something printable.
    ["write code for a phone stand", []],
    ["write a program for a phone stand", []],
    ["build a phone stand with code", []],
    // "about" before a number or a unit is a size.
    ["make a thing about 5 cm wide on my 3d printer", ["print-ready", "measured-part"]],
    ["print a fox about a foot tall on my bambu", ["print-ready", "figure"]],
    // Writing about printing is not printing.
    ["write a poem about a 3d printed vase", []],
    ["write a story about a 3d printer", []],
    // The thing's own head noun decides the part; a noun inside it adds none.
    ["3d print a picture frame", ["print-ready", "measured-part"]],
    ["3d print a test tube holder", ["print-ready", "measured-part"]],
    ["3d print a chess piece", ["print-ready", "figure"]],
    ["3d print a fidget toy", ["print-ready", "moving"]],
    ["3d print a toy box", ["print-ready", "measured-part"]],
    // A command about the thing is the base skill's work, not another part.
    ["scale it up", ["print-ready"], hadPrint],
    ["turn it on its side", ["print-ready"], hadPrint],
    ["move it to the left", ["print-ready"], hadPrint],
    ["spin it", ["print-ready"], hadPrint],
    ["it has a floating piece", ["print-ready"], hadPrint],
    ["make it fit the bed", ["print-ready"], hadPrint],
    // The plastic and the print problems a printer owner asks about.
    ["is pla food safe", ["print-ready"]],
    ["how strong is pla", ["print-ready", "strong"]],
    ["how do i print with petg", ["print-ready"]],
    ["my first layer is bad", ["print-ready"]],
    ["my print failed", ["print-ready"]],
    ["the print is stringing", ["print-ready"]],
    ["my nozzle is clogged", ["print-ready"]],
    // A lamp that is printed, and a holder for one.
    ["make an led lamp", ["print-ready", "wires"]],
    ["make a lamp holder", ["print-ready", "measured-part"]],
    // What the reader found: a noun inside the thing added a part, or a command took the thing's place.
    ["i need a picture frame", ["print-ready", "measured-part"]],
    ["3d printed picture frame", ["print-ready", "measured-part"]],
    ["a photo frame", ["print-ready", "measured-part"]],
    ["a fidget toy", ["print-ready", "moving"]],
    ["3d printed fidget toy", ["print-ready", "moving"]],
    ["will it hold a heavy pot", ["print-ready", "strong"], hadPrint],
    ["3d printed box, make it strong", ["print-ready", "measured-part", "strong"]],
    ["3d printed case, make it stronger", ["print-ready", "measured-part", "strong"]],
    // A job's words end where a printed thing begins: "a picture frame" is a frame.
    ["make a picture", ["make-a-picture"]],
    ["make a picture frame", ["print-ready", "measured-part"]],
    ["make a picture frame for my mum", ["print-ready", "measured-part"]],
    ["make me a picture frame", ["print-ready", "measured-part"]],
    ["make a picture holder", ["print-ready", "measured-part"]],
    ["make an image holder", ["print-ready", "measured-part"]],
    ["make a sticker holder", ["print-ready", "measured-part"]],
    // The thing goes on with what it is for, or where it goes.
    ["make a holder for a phone", ["print-ready", "measured-part"]],
    ["make a case for a phone", ["print-ready", "measured-part"]],
    ["make a stand for a tablet", ["print-ready", "measured-part"]],
    ["make a box for the cat", ["print-ready", "measured-part"]],
    ["make a box in the kitchen", ["print-ready", "measured-part"]],
    ["make a box on my desk", ["print-ready", "measured-part"]],
    ["make a tray for keys", ["print-ready", "measured-part"]],
    ["make a hook", ["print-ready", "measured-part"]],
    ["make a bulb holder", ["print-ready", "measured-part"]],
  ]
  for (const [say, want, options] of found)
    test(`found: ${say}`, () => {
      expect(short(SkillPick.pick(say, addons, options).ids).filter((id) => want.length || printing.some((skill) => skill.id === `shaperho-${id}`))).toEqual([...want])
    })

  // What the next reader found: each line came out wrong once.
  const reader: readonly (readonly [string, readonly string[], Parameters<typeof SkillPick.pick>[2]?])[] = [
    // A list, a note or a poem about a part is not the part.
    ["make a list of the boxes", []],
    ["make a note about the case", []],
    ["make a summary of the case", []],
    ["make a poem about a vase", []],
    ["make a drawing of a vase", []],
    ["make a decision about the frame", []],
    // "make a case for" is an argument, not a case.
    ["make a case for my promotion", []],
    ["make a case for a raise", []],
    ["make a case for the budget", []],
    ["make a case for the new system", []],
    ["make a case for the new policies", []],
    ["make a stand for what is right", []],
    // A word of code names code only with another word of its trade.
    ["3d print a replacement part for my blender", ["print-ready", "measured-part"]],
    ["make a holder for my library card", ["print-ready", "measured-part"]],
    ["make a game token holder", ["print-ready", "measured-part"]],
    ["3d print a component for my robot", ["print-ready"]],
    ["make a bracket for my blender", ["print-ready", "measured-part"]],
    // A part with a size, a feature clause or a plural.
    ["make a box that has a lid", ["print-ready", "measured-part", "moving"]],
    ["make a box with holes", ["print-ready", "measured-part"]],
    ["make a box 20 cm wide", ["print-ready", "measured-part"]],
    ["make a box that is 20 cm wide", ["print-ready", "measured-part"]],
    ["make two stands", ["print-ready", "measured-part"]],
    ["make a figure 10 cm tall", ["print-ready", "figure"]],
    ["a big phone stand", ["print-ready", "measured-part"]],
    // What it is for is not what it is.
    ["3d print a bowl for my cat", ["print-ready"]],
    ["3d print a bed for my dog", ["print-ready"]],
    ["3d print a part for my robot", ["print-ready"]],
    ["3d print a litter scoop for my cat", ["print-ready"]],
    // A picture of a frame is a picture.
    ["draw a picture frame", ["make-a-picture"]],
    // An ordinary light, cake, slicer or bulb is not a print.
    ["my abs light is on", []],
    ["the first layer of my cake", []],
    ["my slicer is broken", []],
    ["my light needs a new filament", []],
    // A later sentence about something else is not about the thing.
    ["the cat should be fed", [], hadPrint],
    ["my legs should stretch", [], hadPrint],
    ["the speaker should be louder", [], hadPrint],
    // A hole for a cable is a feature, wherever it is said.
    ["make a phone stand with a hole for a cable", ["print-ready", "measured-part", "wires"]],
  ]
  for (const [say, want, options] of reader)
    test(`reader: ${say}`, () => {
      expect(short(SkillPick.pick(say, addons, options).ids).filter((id) => want.length || printing.some((skill) => skill.id === `shaperho-${id}`))).toEqual([...want])
    })

  test("a picture frame with an stl attached is still a frame", () => {
    expect(short(SkillPick.pick("make a picture frame", addons, { files: ["frame.stl"] }).ids)).toEqual([
      "print-ready",
      "measured-part",
    ])
  })

  // Plain follow-ups in a chat about printing still bring their part.
  const followUps: readonly (readonly [string, string])[] = [
    ["add a lid", "moving"],
    ["add a hinge", "moving"],
    ["add a hole for a cable", "wires"],
    ["now add her name", "personalise"],
    ["put a logo on the front", "personalise"],
    ["give the surface a wood pattern", "surface"],
    ["use less plastic", "faster"],
    ["make the tail move", "moving"],
    ["make the walls stronger", "strong"],
    ["thicker walls so the hook does not break", "measured-part"],
    ["bigger letters please", "personalise"],
    ["the lid does not snap shut", "moving"],
    ["and a second one with initials", "personalise"],
  ]
  for (const [say, id] of followUps)
    test(`follow up: ${say}`, () => {
      expect(short(SkillPick.pick(say, addons, hadPrint).ids)[1]).toBe(id)
    })

  // A coding chat names the same things. None of these is a print.
  for (const say of [
    "make a hook that fetches users",
    "make a tool that renames files",
    "make an adapter class",
    "make a case for the new policy",
    "make a clip of the meeting",
    "make a tray icon",
    "make a figure of the sales data",
    "make a box around the text",
    "make a replacement for lodash",
  ])
    test(`not a print: ${say}`, () => {
      expect(SkillPick.pick(say, addons).ids.filter((id) => id.startsWith("shaperho-"))).toEqual([])
    })

  test("work on a computer after printing brings nothing", () => {
    for (const say of ["remove the sensor mock", "add a switch to the settings", "give me the file"])
      expect(SkillPick.pick(say, addons, hadPrint).ids.filter((id) => id.startsWith("shaperho-"))).toEqual([])
  })

  // The thing asked for keeps its own part, whatever else is said about it.
  const kept: readonly (readonly [string, readonly string[]])[] = [
    ["3d print a box with a picture of my cat", ["print-ready", "measured-part", "figure"]],
    ["3d print a box with my cat's name on it", ["print-ready", "measured-part", "personalise"]],
    // The second thing said is still heard, with "with" or without.
    ["3d print a box with a lid", ["print-ready", "measured-part", "moving"]],
    ["3d print a dragon and put my logo on it", ["print-ready", "figure", "personalise"]],
    ["3d print a box, make it strong", ["print-ready", "measured-part", "strong"]],
    ["3d print a qr code keychain", ["print-ready", "personalise"]],
    ["make a box with a lid", ["print-ready", "measured-part", "moving"]],
    ["3d print a box with a hinge and a name", ["print-ready", "measured-part", "moving"]],
    // A part named after "for" is still part of the request.
    ["3d print a phone stand for my desk with a cable channel", ["print-ready", "measured-part", "wires"]],
    ["3d print a planter for my desk with a name on it", ["print-ready", "figure", "personalise"]],
    ["3d print a box for my desk with a lid", ["print-ready", "measured-part", "moving"]],
  ]
  for (const [say, want] of kept)
    test(`kept: ${say}`, () => {
      expect(short(SkillPick.pick(say, addons).ids)).toEqual([...want])
    })

  test("what is read at once stays short", () => {
    for (const skill of printing) expect([skill.id, skill.content.split(/\s+/).length < 620]).toEqual([skill.id, true])
  })
})
