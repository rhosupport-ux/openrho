import { expect, test } from "bun:test"
import path from "node:path"
import { ConfigFound } from "@openrho/core/config/found"

const home = path.join(path.sep, "home", "sam")
const at = ConfigFound.places({
  config: path.join(home, ".config", "rho"),
  data: path.join(home, ".local", "share", "rho"),
})
const settings = path.join(home, ".config", "opencode", "opencode.json")
const names = [
  "openai",
  "kimi-code-direct",
  "zai-direct",
  "llmapi",
  "chutes",
  "hetzner",
  "deepinfra",
  "openrouter",
  "glimmer",
  "modal-glm",
  "opencode",
]
const files: Record<string, string> = {
  [settings]: JSON.stringify({
    $schema: "https://example.com/config.json",
    provider: Object.fromEntries(
      names.map((name, index) => [
        name,
        {
          npm: "@ai-sdk/openai-compatible",
          ...(index % 2 ? { name: `The ${name}` } : {}),
          options: { baseURL: `https://${name}.example/v1`, apiKey: `INVENTED-${index}` },
          models: { one: {}, two: {} },
        },
      ]),
    ),
  }),
  [at.keys]: JSON.stringify({
    groq: { type: "api", key: "INVENTED-GROQ" },
    openai: { type: "api", key: "INVENTED-OPENAI" },
    anthropic: { type: "oauth", refresh: "INVENTED-REFRESH", access: "INVENTED-ACCESS", expires: 1 },
  }),
}
const variables = ["CHUTES", "COHERE", "DEEPINFRA", "DEEPSEEK", "KIMI", "LLMAPI", "NVIDIA", "OPENROUTER", "POOLSIDE"]
const env = {
  ...Object.fromEntries(variables.map((name) => [`${name}_API_KEY`, "INVENTED-ENV"])),
  XIAOMI_API_KEY: "  ",
  PATH: "/usr/bin",
}
const text = (file: string) => files[file]

test("every provider OpenRho has and every key in the environment is found, by name and never with a key", () => {
  const found = ConfigFound.list(at, text, env)

  expect(found.filter((item) => item.from === "opencode").map((item) => item.id)).toEqual([...names, "groq"])
  expect(found.find((item) => item.id === "kimi-code-direct")).toEqual({
    id: "kimi-code-direct",
    name: "The kimi-code-direct",
    from: "opencode",
    path: settings,
    models: 2,
  })
  expect(found.filter((item) => item.from === "env").map((item) => item.env)).toEqual(
    variables.map((name) => `${name}_API_KEY`).toSorted(),
  )
  expect(JSON.stringify(found)).not.toContain("INVENTED")
})

test("one provider comes over as it is written, with its stored key beside it", () => {
  expect(ConfigFound.one(at, text, "llmapi")).toEqual({
    entry: {
      root: "provider",
      name: "llmapi",
      value: {
        npm: "@ai-sdk/openai-compatible",
        name: "The llmapi",
        options: { baseURL: "https://llmapi.example/v1", apiKey: "INVENTED-3" },
        models: { one: {}, two: {} },
      },
    },
  })
  expect(ConfigFound.one(at, text, "openai")).toMatchObject({ entry: { name: "openai" }, key: "INVENTED-OPENAI" })
  expect(ConfigFound.one(at, text, "groq")).toEqual({ key: "INVENTED-GROQ" })
  expect(ConfigFound.one(at, text, "anthropic")).toBeUndefined()
  expect(ConfigFound.one(at, text, "nobody")).toBeUndefined()
})

test("a key kept in a file of its own is still found from the copy", () => {
  const own = JSON.stringify({ provider: { a: { options: { apiKey: "{file:./keys/a}", baseURL: "{env:A_URL}" } } } })

  expect(ConfigFound.one(at, (file) => (file === settings ? own : undefined), "a")?.entry?.value).toEqual({
    options: { apiKey: `{file:${path.join(home, ".config", "opencode", "keys", "a")}}`, baseURL: "{env:A_URL}" },
  })
})

test("a broken file of another program hides nothing else", () => {
  const found = ConfigFound.list(at, (file) => (file === settings ? "{ not json" : text(file)), env)

  expect(found.map((item) => item.id)).toContain("groq")
  expect(found.length).toBe(2 + variables.length)
})
