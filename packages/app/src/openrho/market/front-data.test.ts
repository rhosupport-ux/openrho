import { expect, test } from "bun:test"
import { families } from "@/marketplace/plugins-model"
import { dict } from "@/runtime/i18n/en"
import type { PricedModel } from "../model-prices"
import { frontCards } from "./front-data"

// SAFETY: this translator accepts exactly the keys and interpolation parameters frontCards reads.
const t = ((key: string, params: Record<string, string | number> = {}) =>
  dict[key as keyof typeof dict].replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(params[name]))) as Parameters<
  typeof frontCards
>[0]["t"]

const model = (id: string, unitPrice: number | null, unit: string | null, name = id): PricedModel => ({
  id,
  name,
  maker: id.startsWith("deepseek") ? "DeepSeek" : id === "image-default" ? "Black Forest Labs" : "RHOBEAR",
  inputPerM: id.startsWith("deepseek") ? 1.56 : null,
  outputPerM: id.startsWith("deepseek") ? 3.12 : null,
  unitPrice,
  unit,
  context: id.startsWith("deepseek") ? 1_048_576 : null,
})

const models = [
  model("image-default", 0.026, "request (3 images)", "FLUX.2 Klein 4B"),
  model("rhobear-tts-standard", 10, "1M characters", "Standard voice"),
  model("forge.make", 0.59, "model", "ShapeRho (MCP)"),
  model("deepseek-ai/DeepSeek-V4-Pro", null, "1M tokens", "DeepSeek V4 Pro"),
]

const server = {
  id: "nl-2",
  provider: "hetzner",
  model: "CX22",
  city: "Amsterdam",
  country: "Netherlands",
  countryCode: "NL",
  arch: "x86",
  vcpu: 2,
  memoryGb: 4,
  storageGb: 40,
  transfer: { allowanceTb: 20 },
  priceMonthly: 8.99,
  inStock: true,
  orderable: true,
}

test("the front leads with our eleven products and never invents a missing live price", () => {
  const cards = frontCards({ t })
  const ours = cards.filter((card) => card.kind === "ours")

  expect(ours.map((card) => card.name)).toEqual([
    "Imagine",
    "Voice",
    "Search",
    "ShapeRho 3D",
    "Vision",
    "Servers",
    "DriveRho",
    "DeskRho",
    "Reviews",
    "GoRho",
    "DemoRho",
  ])
  expect(ours.map((card) => card.price)).toEqual([
    undefined,
    "Uses credit, by the minute",
    "$1 for 1,000 searches",
    undefined,
    "$1 for 1,000 pictures",
    undefined,
    "Free. Pro: $20 once, or $5 a month",
    "$29 a month",
    "$19 a month",
    // The two that open their page on our site say their price there.
    undefined,
    undefined,
  ])
  expect(cards.some((card) => card.kind === "model" || card.kind === "server")).toBe(false)
  expect(cards[0].name).toBe("Imagine")
  expect(cards[1].kind).toBe("connector")
})

test("Search it all finds a bundled connector that has no card of its own", () => {
  const cards = frontCards({ t, query: "notion" })

  expect(cards.find((card) => card.name === "Notion")?.action.thing).toEqual({ kind: "catalog", id: "notion" })
})

test("Search it all finds a product by a word on its own page", () => {
  const imagine = families.find((item) => item.id === "imagine")!

  expect(imagine.line.toLowerCase()).toContain("shoot")
  expect(frontCards({ t, query: "shoot" }).map((card) => card.name)).toContain("Imagine")
})

test("Search it all still finds a card by what it is, when its line says what it does for you", () => {
  const found = (query: string) => frontCards({ t, query }).map((card) => card.name)

  expect(found("cloud computer")).toContain("Servers")
  expect(found("photo")).toContain("Vision")
  expect(found("picture")).toContain("Vision")
})

test("Search it all finds an app by a word on its own page", () => {
  // The card says "GitHub"; "repos" is only on its own page.
  expect(frontCards({ t, query: "repos" }).map((card) => card.name)).toContain("GitHub")
})

test("a search finds a thing once, not beside the card it already has", () => {
  const cards = frontCards({ t, query: "imagine" })

  expect(cards.filter((card) => card.name === "Imagine")).toHaveLength(1)
})

test("live product, model and server prices come from the current lists", () => {
  const cards = frontCards({ t, models, servers: [server] })
  const price = (id: string) => cards.find((card) => card.id === id)?.price

  expect(price("own-imagine")).toBe("$0.026 for 3 pictures")
  expect(price("own-voice")).toBe("Uses credit, by the minute")
  expect(price("own-shaperho")).toBe("$0.59 a model")
  expect(price("own-servers")).toBe("From $8.99 a month")
  expect(price("model-deepseek-ai/DeepSeek-V4-Pro")).toBe("$1.56 in, $3.12 out")
  expect(price("server-nl-2")).toBe("$8.99 a month")
})

test("the Voice card says what its page says: the add-on writes down, it does not read aloud", () => {
  const voice = families.find((item) => item.id === "voice")!

  expect(frontCards({ t }).find((card) => card.id === "own-voice")?.detail).toBe(voice.line)
})

test("Figma is not offered while its side refuses our app", () => {
  const cards = frontCards({ t, models })

  expect(cards.some((card) => card.name === "Figma")).toBe(false)
})

test("Search it all finds our apps by the words a person has for them", () => {
  const found = (query: string) => frontCards({ t, query }).map((card) => card.name)

  expect(found("3D")).toContain("ShapeRho 3D")
  expect(found("Forge")).toContain("ShapeRho 3D")
  expect(found("game")).toContain("GoRho")
  expect(found("phone")).toContain("DeskRho")
  expect(found("Capturd")).toContain("DemoRho")
  expect(found("computer")).toContain("DriveRho")
  expect(found("pull request")).toContain("Reviews")
})
