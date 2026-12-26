import { describe, expect, test } from "bun:test"
import { MAX_INLINE_BYTES } from "@/composer/attachments/attachments"
import { filesFrom, firstPicture, pictureFile, pictureTroubleKey, pictureUrl, readPicture, seesPictures } from "./shown"

const bytes = (...parts: Array<string | number[]>): Uint8Array<ArrayBuffer> =>
  new Uint8Array(parts.flatMap((part) => (Array.isArray(part) ? part : Array.from(part, (letter) => letter.charCodeAt(0)))))

const png = () => bytes([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], [0, 0, 0, 13], "IHDR", [0, 0, 0, 1, 0, 0, 0, 1])

const jpeg = () => bytes([0xff, 0xd8, 0xff, 0xe0], [0, 16], "JFIF")

const gif = () => bytes("GIF89a", [1, 0, 1, 0, 0, 0, 0])

const webp = () => bytes("RIFF", [4, 0, 0, 0], "WEBPVP8 ")

const picture = (content: Uint8Array<ArrayBuffer>, name: string, type: string) => new File([content], name, { type })

describe("a picture the person gives a talk", () => {
  test("paste, drop and the button all give the same picture", async () => {
    const file = picture(png(), "screen.png", "image/png")
    const pasted = new DataTransfer()
    const dropped = new DataTransfer()
    pasted.items.add(file)
    dropped.items.add(file)

    const viaPaste = await readPicture(firstPicture(filesFrom(pasted))!)
    const viaDrop = await readPicture(firstPicture(filesFrom(dropped))!)
    const viaButton = await readPicture(file)

    expect(viaPaste).toEqual(viaDrop)
    expect(viaDrop).toEqual(viaButton)
    expect(viaPaste).toEqual({
      type: "picture",
      picture: { data: Buffer.from(png()).toString("base64"), mime: "image/png", name: "screen.png" },
    })
  })

  test.each([
    ["png", png, "image/png", "photo.png"],
    ["jpeg", jpeg, "image/jpeg", "photo.jpg"],
    ["gif", gif, "image/gif", "photo.gif"],
    ["webp", webp, "image/webp", "photo.webp"],
  ])("reads a %s by its own bytes, whatever its name says", async (_kind, content, mime, name) => {
    const read = await readPicture(picture(content(), "photo", "image/png"))

    if (read.type !== "picture") throw new Error("expected a picture")
    expect(String(read.picture.mime)).toBe(mime)
    expect(read.picture.name).toBe(name)
  })

  test("refuses a file that is not a picture", async () => {
    expect(await readPicture(picture(bytes("hello"), "notes.txt", "text/plain"))).toEqual({
      type: "trouble",
      trouble: "type",
    })
  })

  test("refuses a file that only says it is a picture", async () => {
    expect(await readPicture(picture(bytes("not a picture at all"), "screen.png", "image/png"))).toEqual({
      type: "trouble",
      trouble: "broken",
    })
  })

  test("refuses a picture over the composer's inline limit", async () => {
    const big = new File([new Uint8Array(MAX_INLINE_BYTES + 1)], "big.png", { type: "image/png" })

    expect(await readPicture(big)).toEqual({ type: "trouble", trouble: "large" })
  })

  test("picks the first picture out of several files, and says so when it cannot be used", () => {
    const notes = picture(bytes("hello"), "notes.txt", "text/plain")
    const photo = picture(png(), "photo.png", "image/png")

    expect(firstPicture([notes, photo])).toBe(photo)
    expect(firstPicture([notes])).toBe(notes)
    expect(firstPicture([])).toBeUndefined()
  })

  test("names the chat attachment and the small preview from the one picture", async () => {
    const read = await readPicture(picture(png(), "screen.png", "image/png"))

    expect(read.type).toBe("picture")

    if (read.type !== "picture") return

    expect(pictureUrl(read.picture)).toBe(`data:image/png;base64,${Buffer.from(png()).toString("base64")}`)
    expect(pictureFile(read.picture)).toEqual({ uri: pictureUrl(read.picture), name: "screen.png" })
  })

  test("maps each trouble to the English source key", () => {
    expect(pictureTroubleKey("type")).toBe("openrho.talk.picture.type")
    expect(pictureTroubleKey("broken")).toBe("openrho.talk.picture.broken")
    expect(pictureTroubleKey("large")).toBe("openrho.talk.picture.large")
  })
})

describe("whether a model reads pictures", () => {
  const catalog = [
    { providerID: "a", id: "sees", capabilities: { input: ["text", "image"] } },
    { providerID: "a", id: "blind", capabilities: { input: ["text"] } },
  ]

  test("reads the catalog's input kinds", () => {
    expect(seesPictures(catalog, { providerID: "a", id: "sees" })).toBe(true)
    expect(seesPictures(catalog, { providerID: "a", id: "blind" })).toBe(false)
  })

  test("gives a model the catalog does not know the benefit of the doubt", () => {
    expect(seesPictures(catalog, { providerID: "a", id: "gone" })).toBe(true)
    expect(seesPictures(undefined, { providerID: "a", id: "sees" })).toBe(true)
    expect(seesPictures(catalog, undefined)).toBe(true)
  })
})
