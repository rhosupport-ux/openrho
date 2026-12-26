import { TreeSitterClient } from "@opentui/core"
import { describe, expect, test } from "bun:test"
import { tmpdir } from "../fixture/fixture"
import parsers from "../../src/parsers-config"
import { filetype } from "../../src/util/filetype"

describe("util.filetype", () => {
  test("maps filenames to presentation languages", () => {
    expect(filetype("component.tsx")).toBe("typescript")
    expect(filetype("script.js")).toBe("typescript")
    expect(filetype("main.py")).toBe("python")
    expect(filetype("README.unknown")).toBeUndefined()
  })

  test("maps shell filenames to the registered bash parser", () => {
    const languages = ["script.sh", "script.bash", "script.zsh", "script.ksh"].map(filetype)
    expect(languages).toEqual(["bash", "bash", "bash", "bash"])
    expect(parsers.parsers.some((parser) => languages.every((language) => language === parser.filetype))).toBe(true)
  })

  test.each([
    ["vue", "<template><p>{{ a }}</p></template>"],
    ["clojure", "(defn twice [x] (* 2 x))"],
  ])("%s is coloured from files the app carries, nothing fetched", async (language, code) => {
    const parser = parsers.parsers.find((item) => item.filetype === language)!

    for (const source of [parser.wasm, ...parser.queries.highlights]) expect(await Bun.file(source).exists()).toBe(true)
    await using data = await tmpdir()
    const client = new TreeSitterClient({ dataPath: data.path })
    client.addFiletypeParser(parser)
    const result = await client.highlightOnce(code, language)
    await client.destroy()

    expect(result.error).toBeUndefined()
    expect(result.highlights?.length).toBeGreaterThan(0)
  })

  test("uses none for missing filenames", () => {
    expect(filetype()).toBe("none")
    expect(filetype("")).toBe("none")
  })
})
