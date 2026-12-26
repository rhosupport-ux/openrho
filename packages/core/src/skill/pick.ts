export * as SkillPick from "./pick.js"

import type { Skill } from "@openrho/schema/skill"

// Chooses skills from what the person said, before the model starts. Plain rules: the same words always give the same
// skills. Which look or craft fits is written in that skill's own header, so a new skill brings its own. A subject no
// look knows gets no look: a wrong one (water for a chimney sweep) is worse than none.

export type Candidate = { readonly id: string; readonly signals: Skill.Signals }

/** `site`: the caller already knows this is a page being designed, such as a design connector. */
export type Options = {
  readonly site?: boolean
  readonly crafts?: number
  /** The names of what the person handed over with their words. */
  readonly files?: readonly string[]
  /** What this chat was already given. */
  readonly had?: ReadonlySet<string>
}

export type Picked = {
  /** Look first, if one fits, then its style, what every site needs, what the look needs, other crafts, and the check. */
  readonly ids: readonly string[]
  /** Why each was chosen: the words that matched, or "for the look", "every page". */
  readonly because: Readonly<Record<string, string>>
}

const nothing: Picked = { ids: [], because: {} }

// A page someone visits. It gets a look even when none is named.
const SITE = words(
  "website",
  "web site",
  "site",
  "landing page",
  "home page",
  "homepage",
  "web page",
  "portfolio",
  "make a page",
  "page for",
)
const OPEN = words(
  "make me something",
  "make something",
  "make her something",
  "make him something",
  "make it look like",
  "make it feel like",
)
const PAGE = words("page")
// Part of an app. It gets a look only when one is named.
const SCREEN = words(
  "page",
  "screen",
  "background",
  "look",
  "looks",
  "vibe",
  "style",
  "title",
  "headline",
  "font",
  "button",
  "card",
  "corner",
  "modal",
  "drawer",
  "menu",
  "dashboard",
  "form",
  "checkout",
  "cart",
  "settings",
  "layout",
  "spacing",
  "shadow",
  "colour",
  "color",
  "palette",
  "dark mode",
  "animation",
  "empty state",
  "inbox",
  "loading",
  "app",
  "shop",
  "store",
  "make it",
  "give me",
)
// Work on code, servers or text that only mentions a page.
const NOT_DESIGN = words(
  "script",
  "scrape",
  "function",
  "sql",
  "query",
  "unit test",
  "test",
  "server",
  "deploy",
  "logs",
  "disk",
  "branch",
  "repo",
  "npm",
  "api",
  "database",
  "docker",
  "git",
  "summarize",
  "summarise",
  "explain this",
  "explain the",
  "explain how",
  "translate this",
  "translate the",
  "translate it",
  "div",
  "region",
  "email my",
  "retry",
  "rename",
  "renames",
  "convert",
  "files",
  "spreadsheet",
  "macro",
  "error",
  "bug",
)
// Some people never say "website": "i'm a midwife. i want them to breathe out when it loads". They say what they do,
// and then who should see it or what they wish for.
const SELF = new Set(["i", "im", "ive", "we", "were", "weve", "my", "our"])
const WISH = words(
  "want",
  "need",
  "help",
  "fix that",
  "should feel",
  "should know",
  "find us",
  "find me",
  "make it",
  "make them",
)
const PUBLIC = words(
  "people",
  "girls",
  "guys",
  "everybody",
  "everyone",
  "nobody",
  "customers",
  "clients",
  "guests",
  "brides",
  "tourists",
  "families",
  "parents",
  "moms",
  "students",
  "orders",
  "bookings",
  "calls",
  "call me",
  "call us",
  "phone to ring",
  "find us",
  "find me",
  "tickets",
  "on the internet",
  "online",
)
// Asking for an answer, or for something else to be made.
const OTHER = words(
  "how do i",
  "how much",
  "how many hours",
  "what do i",
  "what should i",
  "what is",
  "what now",
  "why",
  "should i",
  "write",
  "letter",
  "email",
  "reply",
  "list",
  "plan",
  "schedule",
  "quiz",
  "poem",
  "song",
  "name for",
  "help me name",
  "invoice",
  "agenda",
  "recipe",
  "paragraph",
  "problems",
  "video",
  "forms",
)

// Slides, an invoice: asked for by name, to be made. "find my invoice" and "an invoice screen for the app" are not that.
const MAKE = new Set([
  "make",
  "create",
  "build",
  "design",
  "draft",
  "write",
  "prepare",
  "need",
  "want",
  "give",
  "do",
  "help",
  "turn",
  "put",
])
const HANDLE = new Set(["find", "send", "read", "open", "pay", "fix", "delete", "move", "print", "check", "review"])
// "two robot hands stacking blocks": some only name the thing, with no verb that asks for it.
const NAMES = new Set(["a", "an", "one", "two", "three", "four", "five", "some"])
// Something made about a thing, not the thing: "a picture of a robot hand" is not a robot hand.
const MADE = words(
  "picture", "image", "photo", "photograph", "drawing", "painting", "illustration", "sketch",
  "story", "poem", "song", "review", "logo", "poster", "t-shirt", "shirt", "mug", "tutorial", "guide",
  "summary", "screenshot", "video", "letter", "email", "reply", "article", "essay", "report", "recipe",
  "plan", "list", "quiz", "agenda", "paragraph", "schedule", "name",
)
const QUESTION = new Set(["how", "what", "why", "when", "where", "who", "which", "should", "is", "are", "did", "does"])
const IN_APP = words("app", "screen", "page", "form", "button", "component", "modal", "settings", "checkout", "feature")

// Work on a program that does the job, not the job: "a function that transcribes audio".
const PROGRAM = words(
  "function",
  "script",
  "api",
  "endpoint",
  "component",
  "class",
  "module",
  "library",
  "sql",
  "database",
  "docker",
  "unit test",
  "implement",
  "refactor",
  "feature",
  "app",
  "bot",
  "plugin",
  "website",
  "site",
  "page",
  "button",
)

// Words for work that only handles such a thing: code, a chart, an argument. A word that is also a thing to print is
// not here: it names code only beside another word of that trade, in CODE_NEAR below.
const CODE = words(
  "npm", "repo", "function", "api", "my app", "an app", "password", "vector", "three js", "threejs", "webgl", "unity",
  "unreal", "godot", "query", "script", "react", "css", "shader", "chart", "intranet", "write code", "write the code",
  "write some code", "with code", "my code", "source code", "program", "programming", "software", "stl container",
  "stl map", "compile the stl", "box plot",
)
// A word that is both a thing to print and a thing in a program: "a holder for my library card" is a print, "an npm
// library" is code. It names code only when a word of that trade is said too.
const CODE_NEAR: Readonly<Record<string, readonly Phrase[]>> = {
  component: words("react", "vue", "angular", "svelte", "ui", "web", "css", "class", "module", "js", "ts", "code"),
  viewer: words("stl viewer", "3d viewer", "app", "web", "browser", "image", "photo", "pdf", "model viewer"),
  library: words("npm", "code", "js", "javascript", "python", "react", "package", "import", "install", "node"),
  token: words("api", "access", "auth", "login", "bearer", "jwt", "oauth", "session"),
  blender: words(
    "in blender", "with blender", "using blender", "python", "script", "file", "project", "scene", "render", "animation",
    "3d model", "unity", "godot", "unreal", "three js",
  ),
}

/** What every website needs, whatever it is about. */
const EVERY_SITE = ["typography", "show-the-thing", "corners-spacing"]

export function pick(text: string, skills: readonly Candidate[], options: Options = {}): Picked {
  const page = designed(text, skills, options)
  if (page.ids.length > 0 || options.site) return page
  // What they named (slides, a picture) comes first: work such as 3D printing is often only its subject.
  const named = job(text, skills, options.files ?? [])
  return named.ids.length > 0 ? named : family(read(text), skills, options)
}

/** A job with tools of its own, such as 3D printing, is a family: the job itself and the parts that require it. */
function inFamily(skill: Candidate, skills: readonly Candidate[]) {
  return (
    skill.signals.category === "job" &&
    (skill.signals.requires.length > 0 ||
      skills.some((item) => item.signals.category === "job" && item.signals.requires.includes(skill.id)))
  )
}

/** The one job they asked for by its own words, or by what they handed over: a recording says enough by itself. */
function job(text: string, skills: readonly Candidate[], files: readonly string[]): Picked {
  const jobs = skills.filter((skill) => skill.signals.category === "job" && !inFamily(skill, skills))
  const said = read(text)
  if (jobs.length === 0 || hits(said, PROGRAM, exact).length > 0) return nothing
  // "make a picture frame" asks for a frame, not a picture: a job's words end where a printed thing begins.
  const best = rank(
    said,
    jobs.map((skill) => ({
      ...skill,
      signals: {
        ...skill.signals,
        triggers: skill.signals.triggers.filter((trigger) => !namesPart(said, split(trigger))),
      },
    })),
  ).find((entry) => entry.named.length > 0)
  if (best) return { ids: [best.skill.id], because: { [best.skill.id]: quote(best.why) } }

  for (const file of files) {
    const ending = /\.[a-z0-9]+$/i.exec(file)?.[0].toLowerCase()
    const reads = ending && jobs.find((skill) => skill.signals.subjects.includes(ending))
    if (reads) return { ids: [reads.id], because: { [reads.id]: ending } }
  }
  return nothing
}

/**
 * Work with tools of its own, such as 3D printing: asked about as often as asked for, so the verb does not matter for the
 * job the others belong to. Theirs count when the thing is asked for, and their plain words ("hold", "name") only once
 * the chat is about that job. A file of the job's own kind, such as an STL, says enough by itself.
 */
function family(words: Said, skills: readonly Candidate[], options: Options): Picked {
  const had = options.had ?? new Set<string>()
  // "28mm" is one word to read; the unit in it counts as said too, in one spelling.
  const said = words.flatMap((entry) => {
    const measure = /^(\d+)(mm|cm|in|inch|inches|ft|feet|foot)$/.exec(entry.word)
    if (!measure) return [entry]
    const unit = measure[2]!.startsWith("in") ? "inch" : measure[2]!.startsWith("f") ? "ft" : measure[2]!
    return [{ ...entry, word: measure[1]! }, { ...entry, word: unit }]
  })
  const all = skills.filter((skill) => inFamily(skill, skills))
  // A lamp or a bulb is a print only when the message says it is printed; a page or an app never is.
  const elsewhere =
    hits(said, NOT_A_THING).length > 0 || (hits(said, ELSEWHERE).length > 0 && hits(said, PRINTED).length === 0)
  if (all.length === 0 || elsewhere || [SITE, CODE].some((list) => hits(said, list).length > 0) || codeNear(said))
    return nothing
  const named = new Map(
    all.map((skill) => {
      const found = hits(said, skill.signals.triggers.map(split))
      const asked =
        skill.signals.requires.length === 0
          ? found.filter((phrase) => !aboutOnly(said, phrase))
          : found.filter((phrase) => made(said, phrase))
      return [skill.id, asked]
    }),
  )
  const handed = (options.files ?? []).map((file) => /\.[a-z0-9]+$/i.exec(file)?.[0].toLowerCase() ?? "")
  const file = (skill: Candidate) => handed.find((ending) => skill.signals.subjects.includes(ending))
  // "make a box": the thing itself names the job, even when it is only a part's plain word.
  const lead = leadPart(said, all)
  const base = all.find(
    (skill) =>
      skill.signals.requires.length === 0 &&
      (file(skill) !== undefined ||
        [skill, ...all.filter((item) => item.signals.requires.includes(skill.id))].some(
          (item) => had.has(item.id) || named.get(item.id)!.length > 0 || item.id === lead?.id,
        )),
  )
  if (!base) return nothing
  // "the abs light", "a roof overhang": a trigger that is an ordinary word names the job only when nothing says it is
  // about something else.
  const plain = named.get(base.id)!
  const onlyPlain = plain.length > 0 && plain.every((phrase) => PLAIN.has(phrase.join(" ")))
  if (onlyPlain && hits(said, OTHER_SENSE).length > 0) return nothing
  if (onlyPlain && plain.every((phrase) => NEEDS_PRINT.has(phrase.join(" "))) && hits(said, PRINTING).length === 0)
    return nothing
  const namedBase =
    named.get(base.id)!.length > 0 ||
    file(base) !== undefined ||
    (lead !== undefined && lead.signals.requires.includes(base.id))
  const namedPart = all.some((item) => item.signals.requires.length > 0 && named.get(item.id)!.length > 0)
  // A job carried from an earlier message counts only while this one is still about the thing.
  if (!namedBase && !namedPart && !aboutTheThing(said)) return nothing
  const parts = all.filter((skill) => skill.signals.requires.includes(base.id))
  // "scale it up", "turn it on its side": a command about the thing itself is work the base skill already covers, so it
  // adds no part of its own.
  const command = !namedBase && !namedPart && operation(said)
  const best = command ? [] : pair(said, parts)
  if (best.length === 0 && !namedBase && !command) return nothing
  return {
    ids: [base.id, ...best.map((entry) => entry.skill.id)],
    because: Object.fromEntries([
      [base.id, quote(named.get(base.id)!) || file(base) || "for the job"],
      ...best.map((entry) => [entry.skill.id, quote(entry.why)] as const),
    ]),
  }
}

/** "a holder for my library card" is a print; "an npm library" is code. */
function codeNear(said: Said) {
  return Object.entries(CODE_NEAR).some(
    ([noun, trade]) => hits(said, [split(noun)]).length > 0 && hits(said, trade).length > 0,
  )
}

/**
 * Two parts at most. The thing itself comes first: the part whose word ends it, so "a test tube holder" is a holder and
 * "a toy box" is a box. A second part counts only when a trigger names it or when it is said outside the thing itself,
 * after "with", "that" or a new clause: a noun inside the thing names no part of its own.
 */
function pair(said: Said, parts: readonly Candidate[]) {
  const last = (why: readonly Phrase[]) => Math.max(...why.map((phrase) => said.findLastIndex((_, at) => starts(said, phrase, at))))
  const ranked = rank(said, parts).toSorted((a, b) => b.score - a.score || last(b.why) - last(a.why))
  const stop = said.findIndex((entry) => entry.word === "with" || entry.word === "for" || entry.word === "that")
  const thing = objectPhrase(said)
  const from = thing?.at ?? 0
  const to = thing?.end ?? 0
  const ends = (entry: { readonly why: readonly Phrase[] }) =>
    to > from && entry.why.some((phrase) => phrase.length <= to - from && starts(said, phrase, to - phrase.length))
  // "a bowl for my cat": what follows "for" is what the thing is for, not what to print. Only a message that names
  // no thing at all ("there has to be room for a cable") reads the word after "for" as the part.
  const head =
    rank(stop < 0 ? said : said.slice(0, stop), parts).toSorted((a, b) => Number(ends(b)) - Number(ends(a)))[0] ??
    (stop < 0 || thing === undefined ? rank(said, parts)[0] : undefined)
  if (!head) return []
  // "a box for my cat": what it is for adds no part. A trigger still does, and so does a "with" or "that" after it.
  const purpose = said.findIndex((entry) => entry.word === "for")
  // Only a trigger names a second part before "for": a noun inside the thing itself names none.
  const inside =
    purpose > 0
      ? rank(said.slice(0, purpose), parts)
          .filter((entry) => entry.named.length > 0)
          .map((entry) => entry.skill.id)
      : []
  // "a phone stand with a hole for a cable": the feature comes before what it is for, and the cable is still a feature.
  const feature = said.findIndex((entry, at) => at > from && (entry.word === "with" || entry.word === "that"))
  const described = feature < 0 ? [] : rank(said.slice(feature + 1), parts).map((entry) => entry.skill.id)
  // A noun inside the thing names no part of its own: outside is after the thing, or after a new clause when no make
  // or print verb named one ("3d printed dragon and a name").
  const clause = said.findIndex(
    (entry) => entry.word === "and" || entry.word === "then" || entry.word === "also" || entry.word === "plus",
  )
  // "make a figure 10 cm tall": the size right after the thing describes it, and names no second part.
  const after = /^\d+$/.test(said[to]?.word ?? "") && MEASURE.has(said[to + 1]?.word ?? "") ? to + 2 : to
  const outside = (entry: { readonly why: readonly Phrase[] }) =>
    (to > from || clause >= 0) &&
    entry.why.some((phrase) => said.some((_, at) => at >= Math.max(after, clause + 1) && starts(said, phrase, at)))
  const second = ranked.find(
    (entry) =>
      entry.skill.id !== head.skill.id &&
      (entry.named.length > 0 || [...inside, ...described].includes(entry.skill.id) || (purpose < 0 && outside(entry))),
  )
  return second ? [head, second] : [head]
}

/**
 * The words that name the thing itself after "make" or "print": "make me a phone case" is "phone case", and "make a box
 * with a lid" is "box". Everything from the first word that starts something else on is not the thing.
 */
function objectPhrase(said: Said) {
  const verb = said.findIndex((entry) => !entry.denied && (entry.word === "make" || entry.word === "print"))
  if (verb < 0) return
  // "3d printed box, make it strong": the command names no new thing, so the thing is the one named before it.
  if (commandAt(said, verb)) {
    const head = said.slice(0, verb).findLastIndex((entry) => !entry.denied && isThing(entry.word))
    return head < 0 ? undefined : { at: head, end: head + 1 }
  }
  const at = said.findIndex(
    (entry, index) =>
      index > verb &&
      !entry.denied &&
      !BEFORE_A_THING.has(entry.word) &&
      !OBJECT.has(entry.word) &&
      !MAKE.has(entry.word) &&
      !HANDLE.has(entry.word) &&
      !COUNT.has(entry.word) &&
      !/^\d+$/.test(entry.word),
  )
  if (at < 0) return
  // "make a box 20 cm wide": the size says what the thing is like, not what it is.
  const end = said.findIndex(
    (entry, index) => index > at && (AFTER_THING.has(entry.word) || /^\d+$/.test(entry.word)),
  )
  return { at, end: end < 0 ? said.length : end }
}

/** "make it strong", "make them fit": a command about the thing, not a request for a new one. */
function commandAt(said: Said, verb: number) {
  const next = said[verb + 1]?.word ?? ""
  return (next === "it" || next === "them") && !DETERMINER.has(said[verb + 2]?.word ?? "")
}

/**
 * The thing itself after a make or print verb, when the message ends there or goes on with what it is for or has:
 * "make a box", "make a phone case", "make a box for my desk", "make a box with a hole". "make a hook that fetches
 * users" is about something else, and a photo or a logo is not a thing to print: only a printed thing names the job.
 */
function leadPart(said: Said, skills: readonly Candidate[]) {
  const thing = objectPhrase(said)
  if (!thing || !mayFollow(said, thing.end)) return
  const head = said[thing.end - 1]!.word
  if (!isThing(head)) return
  return skills
    .filter((skill) => skill.signals.requires.length > 0)
    .find((skill) =>
      skill.signals.subjects.some((subject) => {
        const phrase = split(subject)
        return phrase.length === 1 && same(head, phrase[0]!)
      }),
    )
}

/** "a box" and "two boxes" are the same thing to print. */
function isThing(word: string) {
  return THING.has(word) || [...THING].some((thing) => same(word, thing))
}

/** "make a picture frame": the words of a job end where the name of a printed part begins. */
function namesPart(said: Said, phrase: Phrase) {
  return said.some((entry, at) => {
    if (entry.denied || !starts(said, phrase, at)) return false
    if (!PART_NAME.has(said[at + phrase.length]?.word ?? "")) return false
    // "make a picture frame" asks for a frame; "draw a picture frame" asks for a picture of one.
    return said.slice(0, at + phrase.length).some((word) => word.word === "make" || word.word === "print")
  })
}

/**
 * What may come after the thing itself: nothing, a word that only says when it is wanted ("now", "please"), what it
 * is for, or what it has.
 */
function mayFollow(said: Said, end: number) {
  if (end >= said.length) return true
  const next = said[end]!.word
  const after = said[end + 1]?.word ?? ""
  if (TRAILING.has(next)) return said.slice(end).every((entry) => TRAILING.has(entry.word))
  // "make a box, make it strong": the second make is a command about the box.
  if (next === "make" && (after === "it" || after === "them")) return true
  if (next === "for") return forThing(said, end + 1)
  if (next === "in" || next === "on") return DETERMINER.has(after) && PLACE.has(said[end + 2]?.word ?? "")
  // "make a box that holds pens", "make a box that has a lid", "make a box that is 20 cm wide".
  if (next === "that") return HOLDS.has(after) || CLAUSE.has(after)
  // "make a box with holes": what the thing has, said with a noun of any kind.
  if (next === "with") return after !== ""
  // "make a box 20 cm wide": a size after the thing still names the thing.
  if (/^\d+$/.test(next)) return MEASURE.has(after)
  // "make a box about 20 cm wide": a size, not a topic.
  if (next === "about") return SIZE.test(after) || (BETWEEN.has(after) && SIZE.test(said[end + 2]?.word ?? ""))
  return false
}

/** "for a phone", "for the cat", "for keys": a thing. "for my promotion" and "for the new policy" are plans. */
function forThing(said: Said, at: number) {
  const start = DETERMINER.has(said[at]?.word ?? "") ? at + 1 : at
  const word = said[start]?.word ?? ""
  const noun = ADJECTIVE.has(word) ? (said[start + 1]?.word ?? "") : word
  return noun !== "" && !PRONOUN.has(noun) && !ABSTRACT.has(singular(noun))
}

/** A word after "about", when the message asks for something else, is what that is about, not what it asks to make. */
function aboutOnly(said: Said, phrase: Phrase) {
  // "about 15 cm" and "about a foot" are sizes, not topics.
  const about = said.findIndex(
    (entry, at) =>
      entry.word === "about" &&
      !SIZE.test(said[at + 1]?.word ?? "") &&
      !(BETWEEN.has(said[at + 1]?.word ?? "") && SIZE.test(said[at + 2]?.word ?? "")),
  )
  if (about < 0) return false
  if (!said.slice(0, about).some((entry) => MAKE.has(entry.word) || HANDLE.has(entry.word))) return false
  return !said.some((entry, start) => start < about && !entry.denied && starts(said, phrase, start))
}

/**
 * A later message is still about the thing when it says "it", opens with a change ("add a lid"), asks for a size or a
 * fix, or wishes something of the thing and not of a person. Work on a screen or a file never is.
 */
function aboutTheThing(said: Said) {
  if (hits(said, COMPUTER, exact).length > 0) return false
  if (hits(said, ABOUT_IT, exact).length > 0) return true
  const opening = said.findIndex((entry) => !OPENING.has(entry.word))
  // "give me the file" is asking a person.
  if (CHANGE.has(said[opening]?.word ?? "") && !["me", "us"].includes(said[opening + 1]?.word ?? "")) return true
  return said.some((entry, at) => {
    if (entry.denied) return false
    const wish = [...ASK, ...MODAL].find((phrase) => starts(said, phrase, at, exact))
    if (wish === undefined) return false
    // "the cat should be fed": a cat, someone's legs or a speaker is not the printed thing, whatever a part is called.
    return !PEOPLE.has(said[at + wish.length]?.word ?? "") && !ORDINARY.has(singular(said[at - 1]?.word ?? ""))
  })
}

/** "scale it up", "turn it on its side", "make it fit the bed": a command about the thing, not a new part. */
function operation(said: Said) {
  return said.some((entry, at) => !entry.denied && TURN.has(entry.word) && ["it", "the"].includes(said[at + 1]?.word ?? ""))
}

/** "make me a phone stand", "print a planter", or just "a phone stand". */
function made(said: Said, phrase: Phrase) {
  const lead = said.findIndex(
    (entry) =>
      !BEFORE_A_THING.has(entry.word) && !ADJECTIVE.has(entry.word) && !COUNT.has(entry.word) && !/^\d+$/.test(entry.word),
  )
  const exists = said.slice(0, lead).some((entry) => entry.word === "the")
  return said.some((entry, at) => {
    if (entry.denied || !starts(said, phrase, at)) return false
    const before = said.slice(0, at).map((item) => (item.word === "print" ? "make" : item.word))
    // "a poem about a vase", "a drawing of a vase": the thing is only what it is about.
    if (before.includes("about") || before.includes("of")) return false
    return (at === lead && !exists) || asks(before.slice(-8))
  })
}

function designed(text: string, skills: readonly Candidate[], options: Options): Picked {
  const said = read(text)
  if (!options.site && hits(said, NOT_DESIGN, exact).length > 0) return nothing
  const kinds = skills.filter((skill) => skill.signals.category === "kind")
  const kind = options.site ? undefined : wanted(said, kinds)
  if (kind) return alone(said, kind, skills)
  const asked = options.site || hits(said, SITE).length > 0 || hits(said, OPEN).length > 0 || introduces(said, skills)
  if (!asked && hits(said, SCREEN).length === 0) return nothing

  const because: Record<string, string> = {}
  const ranked = (category: Skill.Signals["category"]) =>
    rank(
      said,
      skills.filter(
        (skill) =>
          skill.signals.category === category && !kinds.some((item) => skill.signals.requires.includes(item.id)),
      ),
    )

  const style = ranked("style").find((entry) => entry.named.length > 0)
  const fits = (skill: Candidate) => !style || skill.signals.requires.includes(style.skill.id)
  // A look they asked for by name stays, whatever direction they also named: both are their words. A look we only
  // guess from the subject has to fit the direction.
  const look = ranked("look").find((entry) => entry.named.length > 0 || (asked && fits(entry.skill)))
  // "comic book store, give me those comic dots": a look asked for by name, for a page or for something sold.
  const site = asked || (look !== undefined && (hits(said, PAGE).length > 0 || ranked("part").length > 0))
  const crafts = ranked("craft").filter((entry) => entry.named.length > 0)
  // In an app a wrong skill costs more reading than none, so nothing is guessed there.
  if (!site && !look && crafts.length === 0) return nothing

  const ids: string[] = []
  const add = (id: string, why: string) => {
    if (ids.includes(id) || !skills.some((skill) => skill.id === id)) return
    ids.push(id)
    because[id] = why
  }
  if (look) add(look.skill.id, quote(look.why))
  // One direction: the one they named, or the one the look sits best in.
  const isStyle = (id: string) => skills.some((skill) => skill.id === id && skill.signals.category === "style")
  if (site && style) add(style.skill.id, quote(style.why))
  else for (const id of (look?.skill.signals.requires ?? []).filter(isStyle).slice(0, 1)) add(id, "for the look")
  const base = ids.length
  if (site) for (const id of EVERY_SITE) add(id, "every page")
  // One more on a site, three in an app: what the look cannot do without comes before what was only mentioned.
  const limit = base + (options.crafts ?? (site ? EVERY_SITE.length + 1 : 3))
  for (const id of look?.skill.signals.requires ?? []) if (ids.length < limit && !isStyle(id)) add(id, "for the look")
  // Something the page has to contain, such as a picture of what is sold.
  if (site) for (const entry of ranked("part")) if (ids.length < limit) add(entry.skill.id, quote(entry.why))
  for (const entry of crafts) if (ids.length < limit) add(entry.skill.id, quote(entry.why))
  for (const skill of skills.filter((item) => item.signals.category === "check").slice(0, 1))
    add(skill.id, "every page")
  return { ids, because }
}

/** The kind they asked to have made, unless a website or a part of an app is what they are after. */
function wanted(said: Said, kinds: readonly Candidate[]) {
  if (QUESTION.has(said[0]?.word ?? "")) return
  const lead = said.findIndex((entry) => !BETWEEN.has(entry.word))
  const bare = NAMES.has(said[0]?.word ?? "")
  return rank(said, kinds).find(({ named }) =>
    named.some((phrase) =>
      said.some((entry, at) => {
        if (entry.denied || !starts(said, phrase, at)) return false
        // "slides about my website": what follows "about" is only their subject.
        const about = said.findIndex((item, index) => index > at && item.word === "about")
        const rest = about < 0 ? said : said.slice(0, about)
        if (hits(rest, SITE).length > 0 || hits(rest, IN_APP).length > 0) return false
        // A bare naming is the thing itself only when nothing made about it comes first: "a picture of a robot hand".
        const before = said.slice(0, at)
        return at === lead || (bare && hits(before, OTHER, exact).length === 0 && hits(before, MADE, exact).length === 0) || asks(said.slice(Math.max(0, at - 8), at).map((item) => item.word))
      }),
    ),
  )?.skill
}

/** The last verb before the thing asks to have it made. "i want to talk about" asks for something else. */
function asks(before: readonly string[]) {
  const verb = before.findLastIndex((word) => MAKE.has(word) || HANDLE.has(word))
  if (!MAKE.has(before[verb] ?? "")) return false
  return before[verb + 1] !== "to" || MAKE.has(before[verb + 2] ?? "")
}

/** A kind brings its own rules, so nothing written for websites joins it: only the one look that fits it best. */
function alone(said: Said, kind: Candidate, skills: readonly Candidate[]): Picked {
  const made = skills.filter((skill) => skill.signals.category === "look" && skill.signals.requires.includes(kind.id))
  const best = rank(said, made)[0]
  const look = best?.skill ?? kind.signals.requires.flatMap((id) => made.find((skill) => skill.id === id) ?? [])[0]
  if (!look) return { ids: [kind.id], because: { [kind.id]: "asked for" } }
  return {
    ids: [kind.id, look.id],
    because: { [kind.id]: "asked for", [look.id]: best ? quote(best.why) : "fits most" },
  }
}

/** The skills whose words were said, best first. */
function rank(said: Said, skills: readonly Candidate[]) {
  return (
    skills
      .map((skill) => {
        const named = hits(said, skill.signals.triggers.map(split))
        const about = hits(said, skill.signals.subjects.map(split))
        return { skill, named, score: weigh(named) * 3 + weigh(about), why: [...named, ...about] }
      })
      .filter((entry) => entry.score > 0)
      // Ties go by id, never by the order the files were found in.
      .sort((a, b) => b.score - a.score || (a.skill.id < b.skill.id ? -1 : 1))
  )
}

function quote(why: readonly Phrase[]) {
  return why.map((phrase) => phrase.join(" ")).join(", ")
}

/** Says what they do, and then a wish, or a trade that has something to show. */
function introduces(said: Said, skills: readonly Candidate[]) {
  if (hits(said, OTHER, exact).length > 0 || !SELF.has(said[0]?.word ?? "")) return false
  const trade = skills.some(
    (skill) => skill.signals.category === "part" && hits(said, skill.signals.triggers.map(split)).length > 0,
  )
  return trade || (hits(said, PUBLIC).length > 0 && hits(said, WISH).length > 0)
}

type Phrase = readonly string[]
type Said = readonly { readonly word: string; readonly denied: boolean }[]

const DENY = new Set(["no", "not", "without", "never", "nor", "nothing", "dont", "hate"])
// "not too shiny" rules shiny out; "not wanna scroll down" says nothing about scrolling.
const BETWEEN = new Set(["a", "an", "any", "the", "that", "too", "so", "more", "all"])

// Words with a part's name in them that are about something else: a screen's layout.
const NOT_A_THING = words("app", "page")
// A lamp or a bulb is about a room unless the message says it is printed or names a part to print: "a 3d printed
// bulb holder", "an led lamp", "a lamp holder".
const ELSEWHERE = words("bulb", "lamp", "light bulb", "filament bulb")
const PRINTED = words(
  "3d", "print", "printed", "printing", "printer", "stl", "3mf", "bambu", "slicer", "shaperho", "led", "lamp holder",
  "bulb holder",
)

// Triggers that are also ordinary words: a car's abs light, a roof overhang, the slicer in a kitchen. They name the job
// only when nothing in the message says they are about something else.
const PLAIN = new Set([
  "abs", "asa", "tpu", "overhang", "slicer", "floating piece", "stringing", "first layer", "nozzle", "infill",
  "filament",
])
// What puts one of those in another place: "the abs light is on in my car", "the first layer of my cake".
const OTHER_SENSE = words(
  "car", "firewall", "roof", "kitchen", "soup", "guitar", "paint", "hose", "wall", "slow", "slower", "light", "cake",
  "oven", "baking",
)
// A slicer is in a kitchen or on a screen as often as in a printer: it names the job only beside a printing word.
const NEEDS_PRINT = new Set(["slicer"])
// A printing word: what makes a slicer, a filament or an abs the printer's.
const PRINTING = words(
  "3d", "print", "printed", "printing", "printer", "stl", "3mf", "bambu", "shaperho", "filament", "pla", "petg",
  "nozzle", "layer", "bed", "model",
)

// What may stand before a thing named on its own: "a 28mm spacer", "my phone stand". Not "the": that one exists.
const BEFORE_A_THING = new Set([
  ...BETWEEN,
  "my", "this", "your", "our", "his", "her", "their", "new", "mm", "cm", "inch", "inches", "in", "ft", "feet", "foot",
])
// Between a make or print verb and the thing: "make me a box".
const OBJECT = new Set(["me", "us", "him", "them", "one", "some", "another"])
// "make two stands": a count before the thing is not the thing.
const COUNT = new Set(["one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"])

// What a later message about the thing sounds like, and what work on a computer sounds like.
const ABOUT_IT = words(
  "it", "its", "they", "them", "second one", "another one", "bigger", "smaller", "thicker", "thinner", "stronger",
  "taller", "shorter", "wider", "longer", "does not", "doesnt",
)
const CHANGE = new Set(["add", "put", "give", "make", "use", "remove", "change", "cut", "turn"])
const OPENING = new Set(["now", "and", "also", "then", "please", "ok", "okay", "so", "oh"])
const ASK = words("want", "wants", "need", "needs", "should", "must", "has to", "have to")
const MODAL = words("can", "could", "will", "would")
const PEOPLE = new Set(["you", "me", "us", "him", "her", "them", "u", "i", "we"])
// A cat, someone's legs, a speaker: not the printed thing, even when a part has the same name.
const ORDINARY = new Set(["cat", "dog", "leg", "arm", "hand", "head", "foot", "speaker", "tv", "television"])
const COMPUTER = [...IN_APP, ...words("file", "files", "folder", "desktop", "mock", "test", "server")]
const SIZE = /^(\d+(mm|cm|in|ft)?|one|two|three|four|five|six|ten|half|foot|inch|meter|metre|size)$/
// A unit after a number: "make a box 20 cm wide", "a figure 10 cm tall".
const MEASURE = new Set(["mm", "cm", "inch", "inches", "in", "ft", "feet", "foot", "meter", "metre"])
// What a thing that is described does: "make a box that has a lid", "a box that is 20 cm wide".
const CLAUSE = new Set(["is", "are", "has", "have"])

// What may end the thing itself: a purpose ("for my desk"), a feature ("with a hole", "that holds pens"), what it is
// about ("of the boxes", "a poem about a vase"), another clause ("and put ...", "make it strong"), or a word that only
// says when it is wanted ("now", "please").
const AFTER_THING = new Set([
  "with", "for", "in", "on", "that", "and", "then", "also", "plus", "so", "or", "of", "about", "please", "now", "today",
  "first", "quickly", "asap", "thanks", ...MAKE, ...HANDLE, ...CHANGE,
])
const TRAILING = new Set(["please", "now", "today", "first", "quickly", "asap", "thanks"])
const OURS = new Set(["my", "our", "your", "his", "her", "their"])
// The places a thing is made for: "make a box for the desk" is a box; "make a case for the new policy" is not.
const PLACE = new Set([
  "desk", "wall", "kitchen", "shelf", "table", "door", "bed", "car", "bike", "garden", "office", "garage",
  "workshop", "fridge", "cupboard", "bathroom", "shed", "floor", "counter", "bench", "nightstand",
])
// What a thing made to hold something does: "make a box that holds pens" is still a box.
const HOLDS = new Set([
  "holds", "hold", "fits", "fit", "stores", "store", "carries", "carry", "keeps", "keep", "sits", "sit",
  "stands", "stand", "hangs", "hang", "opens", "open", "closes", "close",
])
const DETERMINER = new Set([...BETWEEN, ...OURS])
// "for what is right": a pronoun is not a thing to print.
const PRONOUN = new Set([
  "what", "who", "whom", "which", "that", "it", "this", "these", "those", "them", "us", "me", "him", "you", "i", "we",
  "they", "he", "she",
])
// A word between "the" and a noun: "for the new policy" is still a policy.
const ADJECTIVE = new Set([
  "new", "old", "same", "other", "next", "last", "first", "second", "third", "current", "whole", "entire", "big",
  "small", "little", "large", "long", "short", "good", "bad", "best", "worst", "main", "only", "own", "real", "full",
  "empty",
])
// What is not a thing to print: "make a case for the new policy" is about a policy, not a case.
const ABSTRACT = new Set([
  "policy", "plan", "meeting", "project", "client", "customer", "team", "company", "business", "idea", "price", "sale",
  "data", "user", "class", "code", "test", "release", "launch", "email", "message", "story", "article", "report",
  "page", "app", "website", "site", "screen", "logo", "video", "song", "document", "text", "word", "name", "time",
  "money", "cost", "problem", "issue", "bug", "error", "reason", "change", "update", "review", "account", "order",
  "payment", "invoice", "ticket", "booking", "schedule", "task", "list", "note", "question", "answer", "example",
  "version", "rule", "law", "news", "argument", "point", "claim", "decision", "choice", "proposal", "request",
  "statement", "promotion", "raise", "budget", "system", "approach", "strategy", "process", "option", "solution",
  "hiring", "role", "candidate", "deal", "contract", "agreement", "investment", "salary", "rent",
])
// The parts a printed thing is named by: "make a picture frame" is a frame, so a job's words end before one.
const PART_NAME = new Set([
  "box", "boxes", "case", "holder", "stand", "tray", "adapter", "mount", "bracket", "clamp", "enclosure", "hanger",
  "drawer", "frame", "spacer", "clip", "organizer", "divider", "hook",
])
// The things a person prints, said on their own: "make a box", "make a phone case". A photo, a logo or a name is not
// one of them: those only count once the chat is about printing.
const THING = new Set([
  ...PART_NAME, "lid", "hinge", "gear", "joint", "planter", "vase", "pot", "figurine", "statue", "keychain", "sign",
  "figure", "kit",
])
// A command about the thing itself, not a new part: "scale it up", "turn it on its side", "make it fit the bed".
const TURN = new Set(["scale", "turn", "move", "spin", "rotate", "flip", "lay", "fit"])

/** Lower case, no accents or apostrophes, and a mark on the word a "no" rules out. */
function read(text: string): Said {
  const list = split(text)
  return list.map((word, index) => ({
    word,
    denied: DENY.has(list[index - 1] ?? "") || (BETWEEN.has(list[index - 1] ?? "") && DENY.has(list[index - 2] ?? "")),
  }))
}

function split(text: string): Phrase {
  return (
    text
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[\u0300-\u036f'’]/g, "")
      .match(/[\p{L}\p{N}]+/gu) ?? []
  )
}

function words(...phrases: string[]): readonly Phrase[] {
  return phrases.map(split)
}

/** The phrases that were said, each once, skipping the ones the person ruled out ("no neon"). */
function hits(said: Said, phrases: readonly Phrase[], match = same): readonly Phrase[] {
  return phrases.filter(
    (phrase) => phrase.length > 0 && said.some((entry, start) => !entry.denied && starts(said, phrase, start, match)),
  )
}

function starts(said: Said, phrase: Phrase, start: number, match = same) {
  return phrase.every((word, offset) => start + offset < said.length && match(said[start + offset]!.word, word))
}

/** No slips allowed: "concerts" is not a slip of "convert". */
function exact(said: string, wanted: string) {
  return singular(said) === singular(wanted)
}

/** A longer phrase says more than a single word. */
function weigh(phrases: readonly Phrase[]) {
  return phrases.reduce((total, phrase) => total + phrase.length, 0)
}

/** The same word, allowing for a plural and, in longer words, one slip of the finger. */
function same(said: string, wanted: string) {
  if (said === wanted) return true
  const a = singular(said)
  const b = singular(wanted)
  if (a === b) return true
  if (a[0] !== b[0]) return false
  // In a word of six or seven letters a wrong letter is usually another word: "wedding" is not "welding".
  const shortest = Math.min(a.length, b.length)
  return shortest >= 8 ? oneSlip(a, b) : shortest >= 6 && undouble(a) === undouble(b)
}

/** "pallette" and "palette". */
function undouble(word: string) {
  return word.replace(/(.)\1/g, "$1")
}

function singular(word: string) {
  // "policies" is "policy", but "cookies" is "cookie".
  if (word.length > 4 && word.endsWith("ies") && !/[aeiou]ies$/.test(word)) return word.slice(0, -3) + "y"
  // "businesses" is "business".
  if (word.length > 5 && word.endsWith("sses")) return word.slice(0, -2)
  return word.length > 3 && word.endsWith("s") && !word.endsWith("ss") ? word.slice(0, -1) : word
}

/** One letter added, missing, wrong, or two swapped. */
function oneSlip(a: string, b: string) {
  if (Math.abs(a.length - b.length) > 1) return false
  let start = 0
  while (start < a.length && a[start] === b[start]) start++
  let end = 0
  while (end < Math.min(a.length, b.length) - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++
  const left = a.slice(start, a.length - end)
  const right = b.slice(start, b.length - end)
  if (left.length <= 1 && right.length <= 1) return true
  return left.length === 2 && right.length === 2 && left[0] === right[1] && left[1] === right[0]
}
