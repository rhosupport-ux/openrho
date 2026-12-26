import { describe, expect, test } from "bun:test"
import path from "node:path"
import catalog from "./errors.json"
import fixtures from "./provider-fixtures.json"
import { describeError, errorDetails } from "./errors"

const at = Date.parse("2026-12-23T10:42:00-07:00")

const timeZone = "America/Denver"

describe("plain-language error catalog", () => {
  test.each(fixtures.cases)("classifies $id", (item) => {
    const result = describeError(item.error, { provider: item.provider, at })

    expect(result.id).toBe(item.entry)
    expect(result.message).not.toBe(item.error.message)
    expect(result.message).not.toMatch(/!|Oops|please try again later/i)
    expect(result.action).toBeTruthy()
    expect(result.details).toContain(result.who)
  })

  test.each([
    ["rho_free_card", "free-chat-card"],
    ["rho_free_used-up", "free-chat-used-up"],
    ["rho_free_used-up-credit", "free-chat-credit"],
    ["rho_free_too-long", "free-chat-too-long"],
    ["rho_free_used-up-plan", "free-chat-plan"],
    ["rho_free_slow", "free-chat-slow"],
    ["rho_free_no-pictures", "free-chat-pictures"],
  ])("free chat's %s never offers to add credit", (code, id) => {
    const result = describeError(
      {
        type: "provider.rho-free-chat",
        message: "said",
        status: 402,
        response: { body: JSON.stringify({ error: { message: "said", code } }) },
      },
      { provider: "rhobear", at },
    )

    expect(result.id).toBe(id)
    expect(result.button).toBeUndefined()
  })

  // Credit never pays for a model that comes with a plan: none of the cloud's refusals may offer to sell some.
  test.each([
    ["plan_only", "plan-only"],
    ["plan_credits_used", "plan-credits"],
    ["plan_credits_low", "plan-credits"],
    ["plan_payment_due", "plan-unpaid"],
  ])("a plan model's %s offers the plans, never credit", (code, id) => {
    const result = describeError(
      {
        type: "provider.quota",
        message: "said",
        status: 402,
        response: { body: JSON.stringify({ error: { message: "said", type: "insufficient_quota", code } }) },
      },
      { provider: "rhobear", at },
    )

    expect(result.id).toBe(id)
    expect(result.button).toEqual({ label: "See plans", action: "see-plans" })
    expect(`${result.message} ${result.action}`.toLowerCase()).not.toMatch(/add credit|has no credit/)
  })

  test("OpenAI insufficient_quota is money, not speed", () => {
    const result = describeError(fixtures.cases[0].error, { provider: "openai", at, timeZone })

    expect(result.id).toBe("provider-quota")
    expect(result.message).toBe("OpenAI says this account has no credit.")
    expect(result.action).toContain("Add credit with OpenAI")
    expect(result.details).toBe("429 insufficient_quota, OpenAI, 10:42 AM")
  })

  test("a chat that was cut off asks to continue and is no error", () => {
    const result = describeError({ type: "session.cut-off", message: "This chat was cut off when OpenRho stopped." })

    expect(result).toMatchObject({ id: "cut-off", tone: "warning", retryLabel: "Continue", button: undefined })
    expect(result.message).toBe("Cut off when OpenRho stopped. Continue?")
  })

  test("a maker's retry-after becomes a specific wait", () => {
    const result = describeError(fixtures.cases[1].error, { provider: "deepinfra", at })

    expect(result.message).toBe("DeepInfra is receiving requests too quickly.")
    expect(result.action).toBe("Wait 8 seconds, then try again.")
  })

  test("an active retry says the attempt and has Stop", () => {
    const result = describeError(fixtures.cases[1].error, {
      provider: "deepinfra",
      at,
      retry: { attempt: 2, next: at + 8000 },
    })

    expect(result.message).toBe(
      "DeepInfra says it got too many requests. Your AI goes on in 8 seconds by itself (attempt 2).",
    )
    expect(result.canStop).toBe(true)
  })

  test("unknown errors quote the maker and offer Report", () => {
    const result = describeError(fixtures.cases[11].error, { provider: "deepinfra", at })

    expect(result.id).toBe("unknown")
    expect(result.message).toBe("Something unexpected happened.")
    expect(result.quote).toBe("Upstream frobnicator detached without a status.")
    expect(result.showReport).toBe(true)
  })

  describe("a model RHOBEAR cannot serve", () => {
    const failure = (other: unknown) => ({
      type: "provider.not-served",
      message: "We're getting GPT-6 Luna back.",
      status: 503,
      response: {
        body: JSON.stringify({
          error: "model_not_available",
          message: "We're getting GPT-6 Luna back.",
          model: "gpt-6-luna",
          try_model: other,
        }),
      },
    })

    const names: Record<string, string> = { "gpt-6-luna": "GPT-6 Luna", flash: "DeepSeek Flash" }

    const options = { provider: "rhobear", at, modelName: (id: string) => names[id] }

    test("names the way on, one tap away", () => {
      const result = describeError(failure({ id: "flash", name: "deepseek-v4" }), options)

      expect(result.message).toBe("We're getting GPT-6 Luna back. We've been told you want it.")
      expect(result.action).toBe("Nothing was charged. Go on with DeepSeek Flash until then.")
      expect(result.button).toEqual({ label: "Go on with DeepSeek Flash", action: "go-on" })
      expect(result.other).toBe("flash")
      expect(result.tone).toBe("warning")
    })

    test("a dearer one says its price before the tap", () => {
      const result = describeError(failure({ id: "flash", name: "x", price: "$1.00 in / $2.00 out" }), options)

      expect(result.action).toContain("It costs more: $1.00 in / $2.00 out.")
    })

    test("without another, or with one this person does not have, the list of models opens", () => {
      for (const other of [null, { id: "elsewhere", name: "Elsewhere" }]) {
        const result = describeError(failure(other), options)

        expect(result.button).toEqual({ label: "Choose another model", action: "choose-model" })
        expect(result.other).toBeUndefined()
      }
    })
  })

  test("plan limits include the reset time", () => {
    const result = describeError(
      {
        type: "provider.quota",
        message: "Weekly limit exhausted",
        status: 429,
        response: {
          body: JSON.stringify({
            error: { code: "plan_limit", message: "Weekly limit exhausted", resetsAt: "2026-12-24T18:30:00Z" },
          }),
        },
      },
      { provider: "kimi", at },
    )

    expect(result.id).toBe("provider-plan-limit")
    expect(result.action).toContain("Dec 24")
  })

  test("Copy Details never contains credentials or private addresses", () => {
    const details = errorDetails(
      {
        type: "provider.auth",
        message: "Rejected sk-live-secretvalue at https://127.0.0.1:11434/v1?key=privatevalue",
        status: 401,
        response: { body: '{"error":{"code":"invalid_api_key"}}' },
      },
      { provider: "openai", at },
    )

    expect(details).not.toContain("sk-live-secretvalue")
    expect(details).not.toContain("privatevalue")
    expect(details).not.toContain("127.0.0.1")
    expect(details).toContain("[hidden]")
    expect(details).toContain("[address removed]")
  })
})

describe("TaggedError coverage", () => {
  test("every TaggedError in core, ai and cli has a catalog entry", async () => {
    const roots = ["core", "ai", "cli"].map((name) => path.join(import.meta.dir, "../../../../", name, "src"))
    const missing = new Set<string>()

    for (const root of roots) {
      for await (const file of new Bun.Glob("**/*.ts").scan({ cwd: root, absolute: true })) {
        const source = await Bun.file(file).text()

        for (const found of source.matchAll(/TaggedError/g)) {
          const tail = source.slice(found.index, (found.index ?? 0) + 1000)
          const tag = /\(\s*["'`]([\w.-]+)["'`]\s*[,)]/.exec(tail)?.[1]

          if (tag && !(tag in catalog.tags)) missing.add(tag)
        }
      }
    }

    expect([...missing]).toEqual([])
  })

  test("every tag mapping and fixture points at a real entry", () => {
    const ids = new Set(catalog.entries.map((entry) => entry.id))

    expect(Object.values(catalog.tags).filter((id) => !ids.has(id))).toEqual([])
    expect(fixtures.cases.filter((item) => !ids.has(item.entry)).map((item) => item.id)).toEqual([])
  })
})
