import { describe, expect, test } from "bun:test"
import {
  findPrivate,
  heldText,
  heldWhole,
  isTextAttachment,
  nameSaysKeys,
  rememberFile,
  rememberText,
  type PrivateKind,
} from "./private"

// A key built at run time from pieces, so no line of this file reads like a key.
const key = ["s", "k", "-", "proj", "-", "Zx9".repeat(20)].join("")

const kinds = (text: string) => findPrivate(text).map((hit) => hit.kind)

const only = (text: string) => {
  const hits = findPrivate(text)

  expect(hits).toHaveLength(1)

  return hits[0]!
}

describe("card numbers", () => {
  test.each([
    ["4111 1111 1111 1111", "visa with spaces"],
    ["4111-1111-1111-1111", "visa with hyphens"],
    ["4222 2222 2222 2", "visa of 13"],
    ["4111 1111 1111 1111 003", "visa of 19"],
    ["5500 0000 0000 0004", "mastercard"],
    ["2221 0000 0000 0009", "mastercard of the 2 series"],
    ["3782 822463 10005", "amex"],
    ["6011 1111 1111 1117", "discover"],
    ["6011 1111 1111 1111 003", "discover of 19"],
    ["3530 1113 3330 0000", "jcb"],
    ["3056 930902 5904", "diners"],
    ["6200 0000 0000 0000 000", "unionpay of 19"],
    ["6759 6498 2643 8453", "maestro"],
    ["5018 0000 0009", "maestro of 12"],
  ])("finds %s (%s)", (value) => {
    const hit = only(`my card is ${value}, thanks`)

    expect(hit.kind).toBe("card")
    expect(hit.value).toBe(value)
    expect(hit.ends).toBe(value.replace(/[ -]/g, "").slice(-4))
  })

  test.each([
    ["4111\u00a01111\u00a01111\u00a01111", "non-breaking spaces"],
    ["4111\t1111\t1111\t1111", "tabs"],
    ["4111\n1111\n1111\n1111", "line breaks"],
  ])("finds %s (%s)", (value) => {
    const hit = only(`my card is ${value}, thanks`)

    expect(hit.kind).toBe("card")
    expect(hit.ends).toBe("1111")
  })

  test.each([
    ["a number, expiry and code on one line", "4111 1111 1111 1111 12/27 123", "4111 1111 1111 1111"],
    ["a number, expiry and code on three lines", "4111 1111 1111 1111\n12/27\n123", "4111 1111 1111 1111"],
    ["an unspaced number, expiry and code", "4111111111111111 12/27 123", "4111111111111111"],
    ["a table row", "17\t4111111111111111\t12/27", "4111111111111111"],
    ["a numbered list", "1 4111 1111 1111 1111", "4111 1111 1111 1111"],
    ["a date before the number", "2026-12-25 4111 1111 1111 1111", "4111 1111 1111 1111"],
    ["a colon after the number", "4111 1111 1111 1111: exp 12/27", "4111 1111 1111 1111"],
  ])("finds a card in %s", (_name, text, value) => {
    const card = findPrivate(text).find((hit) => hit.kind === "card")

    expect(card?.value).toBe(value)
  })

  test.each([
    ["4111 1111 1111 1111 1227 123", "4111 1111 1111 1111", "a card, its expiry and its code"],
    ["4111 1111 1111 1111 0628", "4111 1111 1111 1111", "a card and its expiry"],
    ["3782 822463 10005 1234", "3782 822463 10005", "an Amex card and its code"],
  ])("finds the card in %s", (text, value) => {
    expect(findPrivate(text).map((hit) => [hit.kind, hit.value])).toEqual([["card", value]])
  })

  test("finds two numbers on two lines", () => {
    expect(findPrivate("4111 1111 1111 1111\n5555 5555 5555 4444").map((hit) => [hit.kind, hit.value])).toEqual([
      ["card", "4111 1111 1111 1111"],
      ["card", "5555 5555 5555 4444"],
    ])
  })

  test.each([
    ["4111 1111 1111 1112", "one digit off"],
    ["4111 1111 1111 111", "one digit short"],
    ["4111 1111 1111 1111 1111", "one digit long"],
    ["4111 1111 1111 1111 1234 5678", "a longer number in fours"],
    ["9411 1111 1111 1111", "no maker starts with 9"],
    ["4111  1111 1111 1111", "two spaces"],
    ["4111111111111111x", "a letter behind it"],
    ["x4111111111111111", "a letter in front"],
    ["12-4111 1111 1111 1111", "a longer number with a hyphen"],
  ])("does not find %s (%s)", (value) => {
    expect(kinds(value)).toEqual([])
  })

  test.each([
    ["ORDER 1234 5678 9012 3456", "an order number"],
    ["+1 (415) 555-2671", "a phone number"],
    ["1766538300000", "a timestamp in milliseconds"],
    ["2026-12-24T01:05:00Z", "a date and time"],
    ["550e8400-e29b-41d4-a716-446655440000", "a UUID"],
    ["9fceb02d0ae598e95dc970b74767f19372d61af8", "a commit hash"],
    ["order 5500000000000005", "an order that almost passes"],
  ])("does not find %s (%s)", (value) => {
    expect(kinds(value)).toEqual([])
  })
})

describe("a key in a file of many lines", () => {
  const password = "correcthorsebatterystaple"

  test.each([
    ["a comment above it", `# settings\nDB_PASSWORD=${password}\n`],
    ["another setting above it", `DB_HOST=db.example.net\nDB_PASSWORD=${password}\n`],
    ["Windows line ends", `# settings\r\nDB_PASSWORD=${password}\r\n`],
    ["a copied page's space above it", `my\u00a0settings\nDB_PASSWORD=${password}\n`],
  ])("is found with %s", (_name, text) => {
    const hits = findPrivate(text)

    expect(hits.map((hit) => hit.kind)).toEqual(["key"])
    expect(text.slice(hits[0]!.start, hits[0]!.end)).toBe(password)
  })
})

describe("a long text", () => {
  test.each([
    ["prose", "The quick brown fox id number of things. ".repeat(25_000)],
    ["digits", "1234 5678 9012 3456 ".repeat(50_000)],
    ["one word", "a".repeat(1_000_000)],
    ["a label and spaces", "passport" + " ".repeat(200_000)],
  ])(
    "reads %s in no time",
    (_name, text) => {
      const start = performance.now()

      findPrivate(text)

      expect(performance.now() - start).toBeLessThan(1_500)
    },
    30_000,
  )
})

describe("IBAN", () => {
  test.each([
    ["GB82 WEST 1234 5698 7654 32", "GB"],
    ["DE89 3704 0044 0532 0130 00", "DE"],
    ["FR14 2004 1010 0505 0001 3M02 606", "FR"],
    ["NL91ABNA0417164300", "NL without spaces"],
    ["BE68 5390 0754 7034", "BE"],
  ])("finds %s (%s)", (value) => {
    const hit = only(`account ${value} here`)

    expect(hit.kind).toBe("iban")
    expect(hit.value).toBe(value)
    expect(hit.ends).toBe(value.replace(/ /g, "").slice(-4).toUpperCase())
  })

  test.each([
    ["GB82 WEST 1234 5698 7654 31", "the check digits are wrong"],
    ["GB82 WEST 1234 5698 7654 3", "too short for GB"],
    ["GB82 WEST 1234 5698 7654 321", "too long for GB"],
    ["ZZ82 WEST 1234 5698 7654 32", "no such country"],
    ["GB8A WEST 1234 5698 7654 32", "no check digits"],
  ])("does not find %s (%s)", (value) => {
    expect(kinds(value)).toEqual([])
  })
})

describe("US Social Security number", () => {
  test.each(["123-45-6789", "123 45 6789"])("finds %s", (value) => {
    const hit = only(`ssn ${value} here`)

    expect(hit.kind).toBe("ssn")
    expect(hit.ends).toBe("6789")
  })

  test.each([
    ["123456789", "no separators"],
    ["123-456789", "one separator"],
    ["000-12-3456", "area 000"],
    ["666-12-3456", "area 666"],
    ["900-12-3456", "area 900"],
    ["123-00-4567", "group 00"],
    ["123-45-0000", "serial 0000"],
  ])("does not find %s (%s)", (value) => {
    expect(kinds(value)).toEqual([])
  })
})

describe("a number behind its label", () => {
  const labelled: (readonly [string, PrivateKind])[] = [
    ["passport number: AB1234567", "passport"],
    ["Passport No. X12345678", "passport"],
    ["driver's licence D1234567", "licence"],
    ["drivers license: NY123456789", "licence"],
    ["tax ID 12-3456789", "tax"],
    ["VAT number DE123456789", "tax"],
    ["National VAT: DE123456789", "tax"],
    ["ID number 123456789", "id"],
    ["National ID: AB-1234567", "id"],
    ["ID card: AB-1234567", "id"],
    ["identity card: AB-1234567", "id"],
    ["driver ID: 1234567", "id"],
    ["Driver licence: D1234567", "licence"],
    ["national ID: AB-1234567", "id"],
  ]

  test.each(labelled)("finds %s as %s", (text, kind) => {
    const hits = findPrivate(text)

    expect(hits.map((hit) => hit.kind)).toEqual([kind])
    expect(hits[0]!.ends).toBe(hits[0]!.value.slice(-4))
  })

  test.each([
    ["AB1234567", "no label"],
    ["the passport office is closed", "the label without a number"],
    ["passport number: unknown", "no digits"],
    ["passport number: XXXXXXXX", "a placeholder"],
    ["passport number: <yours>", "a placeholder in brackets"],
    ["an order, id 12345", "a label too far from the number"],
  ])("does not find %s (%s)", (text) => {
    expect(kinds(text)).toEqual([])
  })
})

describe("keys", () => {
  test("finds a key in a file's text", () => {
    const hit = only(`OPENAI_API_KEY=${key}`)

    expect(hit.kind).toBe("key")
    expect(hit.value).toBe(key)
  })
})

describe("file names", () => {
  test.each([
    ".env",
    ".env.local",
    ".env.production",
    "server.pem",
    "cert.p12",
    "vault.kdbx",
    "id_rsa",
    "id_ed25519",
    ".netrc",
    "credentials.json",
    "notes/keys.ppk",
    "my keys.ppk",
    "Acme Corp.p12",
    "backup (1).p12",
    "my cert.pem",
  ])("%s says it holds keys", (name) => expect(nameSaysKeys(name)).toBe(true))

  test.each([
    ".env.example",
    ".env.sample",
    ".env.template",
    "id_rsa.pub",
    "notes.txt",
    "photo.png",
    "app.ts",
    "README.md",
  ])("%s does not", (name) => expect(nameSaysKeys(name)).toBe(false))

  test.each([
    ["notes.txt", "text/plain"],
    ["app.ts", "text/plain"],
    ["config.json", "text/plain"],
    ["README.md", "text/plain"],
  ])("%s is a text file", (name, mime) => expect(isTextAttachment(name, mime)).toBe(true))

  test.each([
    ["photo.png", "image/png"],
    ["paper.pdf", "application/pdf"],
    ["archive.zip", "application/zip"],
  ])("%s is not looked into", (name, mime) => expect(isTextAttachment(name, mime)).toBe(false))
})

describe("the text the composer holds", () => {
  test("keeps the first megabyte of an attached text file", () => {
    rememberText("/a/long.txt", "x".repeat(1_100_000))

    expect(heldText("/a/long.txt")?.length).toBe(1_000_000)
  })

  test("has nothing for a file nobody held", () => {
    expect(heldText("/a/never-attached.txt")).toBeUndefined()
  })
})

describe("a label that is one ordinary word", () => {
  test("asks when a person's word stands beside it on the line", () => {
    expect(findPrivate("driver's licence: D1234567").map((hit) => hit.kind)).toEqual(["licence"])
    expect(findPrivate("card id: 12345678").map((hit) => hit.kind)).toEqual(["id"])
    expect(findPrivate("identity ID: 12345678").map((hit) => hit.kind)).toEqual(["id"])
  })

  test.each([
    ["a log", "request id: 1000001\nrequest id: 1000002"],
    ["YAML", "- id: 12345\n  name: shop"],
    ["code", "{id:12345678,name:1},{id:12345679}"],
    ["an issue", "see id #1234567"],
    ["a word on the line above", "the driver\nid: 12345678"],
    ["a licence", "licence: 20261225"],
    ["a tax rate", "vat: 1234567"],
  ])("says nothing about %s", (_name, text) => {
    expect(findPrivate(text)).toEqual([])
  })

  test("says nothing about a software licence or a short name", () => {
    for (const text of ["license: Apache-2.0", "License: GPL-3.0-only", "id: user-1234", "vat: 21-percent"])
      expect(findPrivate(text)).toEqual([])
  })
})

describe("a label the way people write it", () => {
  const licences = [
    "Driver's license number: D1234567",
    "Driver\u2019s license number: D1234567",
    "driver's licence no. D1234567",
    "drivers license # D1234567",
    "driving licence number: D1234567",
    "my driver's license is D1234567",
    "my driver's license number is D1234567",
  ]

  for (const text of licences)
    test(text, () => {
      expect(findPrivate(text).map((hit) => [hit.kind, hit.value])).toEqual([["licence", "D1234567"]])
    })

  test("a sentence with a passport, a tax or an ID number", () => {
    expect(findPrivate("my passport is X1234567").map((hit) => hit.value)).toEqual(["X1234567"])
    expect(findPrivate("passport number is X1234567").map((hit) => hit.value)).toEqual(["X1234567"])
    expect(findPrivate("my tax ID is 12-3456789").map((hit) => hit.value)).toEqual(["12-3456789"])
    expect(findPrivate("my national ID is 12345678").map((hit) => hit.value)).toEqual(["12345678"])
  })

  test("words about a document are not its number", () => {
    expect(findPrivate("my passport is valid until May, the driver's license is old")).toEqual([])
    expect(findPrivate("the license is MIT and the id is 1000001")).toEqual([])
  })
})

describe("the text of an attached file", () => {
  const card = "paid with 4111 1111 1111 1111"

  const utf16 = (text: string, big: boolean, mark = true) => {
    const units = [...(mark ? [0xfeff] : []), ...Array.from(text, (letter) => letter.charCodeAt(0))]

    return new Uint8Array(units.flatMap((unit) => (big ? [unit >> 8, unit & 255] : [unit & 255, unit >> 8])))
  }

  test("a file saved as Unicode by Notepad or PowerShell is read as its words", async () => {
    await rememberFile("/a/le.txt", new File([utf16(card, false)], "le.txt"))
    await rememberFile("/a/be.txt", new File([utf16(card, true)], "be.txt"))

    expect(heldText("/a/le.txt")).toBe(card)
    expect(heldText("/a/be.txt")).toBe(card)
    expect(heldWhole("/a/le.txt")).toBe(true)
  })

  test("a text nobody can read as words is not said to be read whole", async () => {
    await rememberFile("/a/bare.txt", new File([utf16(card, false, false)], "bare.txt"))

    expect(heldWhole("/a/bare.txt")).toBe(false)
  })

  test("a file that could not be read is not a clean one, also when it was read before", async () => {
    await rememberFile("/a/gone.txt", new File(["hello"], "gone.txt"))
    expect(heldWhole("/a/gone.txt")).toBe(true)

    const gone = new File(["hello"], "gone.txt")
    gone.slice = () => {
      throw new Error("the file is gone")
    }

    await rememberFile("/a/gone.txt", gone)

    expect(heldText("/a/gone.txt")).toBeUndefined()
    expect(heldWhole("/a/gone.txt")).toBeUndefined()
  })
})
