import { describe, expect, test } from "bun:test"
import { keywordLines, keywordsText, parseTokens, type Keyword } from "../src/keywords"

const tokens = parseTokens(
  ["<blk> 0", "▁HE 49", "Y 17", "▁ 20", "R 24", "HO 470", "ROW 353", "▁RO 208", "E 10", "", "not a line"].join("\n"),
)

const HEY_ROW: Keyword = { display: "HEY_ROW", tokens: ["▁HE", "Y", "▁", "ROW"] }

describe("the words that wake the ear", () => {
  test("a keyword is the model's tokens and one word to call it by", () => {
    expect(keywordLines(tokens, [HEY_ROW])).toEqual(["▁HE Y ▁ ROW @HEY_ROW"])
    expect(keywordsText(tokens, [HEY_ROW])).toBe("▁HE Y ▁ ROW @HEY_ROW\n")
  })

  test("every way it sounds is its own keyword, and a display name is one word", () => {
    expect(
      keywordLines(tokens, [
        { display: "HEY_RHO", tokens: ["▁HE", "Y", "▁", "R", "HO"] },
        { display: "HEY_ROW", tokens: ["▁HE", "Y", "▁", "ROW"] },
        { display: "HEY_ROE", tokens: ["▁HE", "Y", "▁RO", "E"] },
      ]),
    ).toEqual(["▁HE Y ▁ R HO @HEY_RHO", "▁HE Y ▁ ROW @HEY_ROW", "▁HE Y ▁RO E @HEY_ROE"])
  })

  test("a token the model does not have is refused, and so is a name with a space", () => {
    expect(() => keywordLines(tokens, [{ display: "HEY_RHO", tokens: ["▁HE", "Y", "▁", "RHO"] }])).toThrow(
      "does not have: RHO",
    )
    expect(() => keywordLines(tokens, [{ display: "HEY RHO", tokens: ["▁HE", "Y"] }])).toThrow("no spaces")
    expect(() => keywordLines(tokens, [])).toThrow("at least one keyword")
  })

  test("the token list keeps only real rows", () => {
    expect(tokens.get("▁HE")).toBe(49)
    expect(tokens.get("ROW")).toBe(353)
    expect(tokens.size).toBe(9)
  })
})
