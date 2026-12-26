import { afterEach, describe, expect, setSystemTime, test } from "bun:test"
import { ProviderBalance } from "@openrho/core/provider-balance"

const SECRET = "synthetic-secret-never-return-it"
const connection = "credential:cred_synthetic"
const month = new Date().toISOString().slice(0, 7).replace("-", ".")
const input = (provider: string) => ({ provider, connection, key: SECRET })

const answers = {
  openrouter: {
    data: { usage_monthly: 3.1, limit_remaining: 12.4 },
  },
  deepseek: {
    is_available: true,
    balance_infos: [{ currency: "USD", total_balance: "12.40", granted_balance: "2.40", topped_up_balance: "10.00" }],
  },
  moonshot: {
    code: 0,
    status: true,
    data: { available_balance: 12.4, voucher_balance: 2.4, cash_balance: 10 },
  },
  moonshotai: {
    code: 0,
    status: true,
    data: { available_balance: 12.4, voucher_balance: 2.4, cash_balance: 10 },
  },
  deepinfra: {
    initial_month: "2026.01",
    months: [{ period: month, total_cost: 310, interval: { fr: 0, to: 1 }, items: [] }],
  },
} as const

const readable = Object.keys(answers)
const untold = ["mistral", "groq", "openai", "anthropic", "google", "xai", "zai", "zai-coding-plan", "togetherai"]

async function fakeServer(
  answer: (request: Request) => Response | Promise<Response>,
  run: (send: typeof fetch, requests: readonly Request[]) => Promise<void>,
) {
  const requests: Request[] = []
  const server = Bun.serve({ port: 0, idleTimeout: 20, fetch: answer })
  // Send the fixed production URL to the local fake server without changing the request's credentials or options.
  const send = Object.assign(
    async (input: Request | string | URL, init?: RequestInit) => {
      const request = input instanceof Request ? new Request(input, init) : new Request(input.toString(), init)
      requests.push(request)
      const target = new URL(request.url)
      target.protocol = "http:"
      target.host = `${server.hostname}:${server.port}`
      return fetch(new Request(target.toString(), request))
    },
    { preconnect: fetch.preconnect },
  )

  try {
    await run(send, requests)
  } finally {
    server.stop(true)
  }
}

function safe(reading: unknown) {
  expect(JSON.stringify(reading)).not.toContain(SECRET)
}

describe("provider balance reader", () => {
  test("an account in yuan is told in yuan, not as one that does not say", async () => {
    await fakeServer(
      () => Response.json({ is_available: true, balance_infos: [{ currency: "CNY", total_balance: "88.00" }] }),
      async (send) => {
        expect(await ProviderBalance.read(input("deepseek"), send)).toMatchObject({
          state: "ready",
          left: 88,
          currency: "CNY",
        })
      },
    )
  })

  test.each([SECRET, "usd", "USDT", ""])("a currency that is no currency (%s) is not passed on", async (currency) => {
    await fakeServer(
      () => Response.json({ is_available: true, balance_infos: [{ currency, total_balance: "88.00" }] }),
      async (send) => {
        const reading = await ProviderBalance.read(input("deepseek"), send)
        expect(reading).toMatchObject({ state: "not told" })
        expect(reading.currency).toBeUndefined()
        safe(reading)
      },
    )
  })

  test("no amount stands beside an account that can't pay, and a debt is not less than nothing", async () => {
    await fakeServer(
      () => Response.json({ is_available: false, balance_infos: [{ currency: "USD", total_balance: "12.40" }] }),
      async (send) => {
        const reading = await ProviderBalance.read(input("deepseek"), send)
        expect(reading).toMatchObject({ state: "no credit" })
        expect(reading.left).toBeUndefined()
      },
    )
    await fakeServer(
      () => Response.json({ data: { available_balance: -5 } }),
      async (send) =>
        expect(await ProviderBalance.read(input("moonshot"), send)).toMatchObject({ state: "no credit", left: 0 }),
    )
    // OpenRouter's key without a limit and without a use: it names no amount at all.
    await fakeServer(
      () => Response.json({ data: { limit_remaining: null } }),
      async (send) =>
        expect(await ProviderBalance.read(input("openrouter"), send)).toMatchObject({ state: "not told" }),
    )
  })

  test.each(readable)("%s reads only its own documented address and returns numbers", async (provider) => {
    await fakeServer(
      () => Response.json(answers[provider as keyof typeof answers]),
      async (send, requests) => {
        const reading = await ProviderBalance.read(input(provider), send)

        expect(reading).toMatchObject({ provider, connection, state: "ready" })
        expect(reading.at).toBeNumber()
        expect(requests).toHaveLength(1)
        expect(requests[0]?.headers.get("authorization")).toBe(`Bearer ${SECRET}`)
        expect(requests[0]?.redirect).toBe("manual")
        expect(requests[0]?.method).toBe("GET")
        safe(reading)

        if (provider === "openrouter") {
          expect(requests[0]?.url).toBe("https://openrouter.ai/api/v1/key")
          expect(reading).toMatchObject({ left: 12.4, spent: 3.1, period: "month", kind: "key limit" })
        }
        if (provider === "deepseek") {
          expect(requests[0]?.url).toBe("https://api.deepseek.com/user/balance")
          expect(reading).toMatchObject({ left: 12.4, kind: "account" })
        }
        if (provider === "moonshot" || provider === "moonshotai") {
          expect(requests[0]?.url).toBe("https://api.moonshot.ai/v1/users/me/balance")
          expect(reading).toMatchObject({ left: 12.4, kind: "account" })
        }
        if (provider === "deepinfra") {
          expect(new URL(requests[0]!.url).origin).toBe("https://api.deepinfra.com")
          expect(new URL(requests[0]!.url).pathname).toBe("/payment/usage")
          expect(new URL(requests[0]!.url).searchParams.get("from")).toMatch(/^\d{4}\.\d{2}$/)
          expect(reading).toMatchObject({ spent: 3.1, period: "month", kind: "account" })
          expect(reading.left).toBeUndefined()
        }
      },
    )
  })

  test.each(untold)("%s says so without sending the key anywhere", async (provider) => {
    await fakeServer(
      () => Response.json({}),
      async (send, requests) => {
        const reading = await ProviderBalance.read(input(provider), send)

        expect(reading).toMatchObject({ provider, connection, state: "not told" })
        expect(reading.left).toBeUndefined()
        expect(reading.spent).toBeUndefined()
        expect(requests).toHaveLength(0)
        safe(reading)
      },
    )
  })

  test.each(readable)("%s maps 401, 402, 403 and 404 without exposing the key", async (provider) => {
    for (const [status, state] of [
      [401, "refused"],
      [402, "no credit"],
      [403, "not told"],
      [404, "not told"],
    ] as const) {
      await fakeServer(
        () => new Response(JSON.stringify({ error: `the provider saw ${SECRET}` }), { status }),
        async (send) => {
          const reading = await ProviderBalance.read(input(provider), send)

          expect(reading.state).toBe(state)
          expect(reading.left).toBeUndefined()
          expect(reading.spent).toBeUndefined()
          safe(reading)
        },
      )
    }
  })

  test.each(readable)("%s treats broken JSON as not told", async (provider) => {
    await fakeServer(
      () => new Response(`not json; never quote ${SECRET}`, { headers: { "content-type": "application/json" } }),
      async (send) => {
        const reading = await ProviderBalance.read(input(provider), send)

        expect(reading.state).toBe("not told")
        safe(reading)
      },
    )
  })

  test.each(readable)("%s never follows a redirect with the key", async (provider) => {
    let redirected = 0
    await fakeServer(
      (request) => {
        if (new URL(request.url).pathname === "/elsewhere") {
          redirected++
          return Response.json(answers[provider as keyof typeof answers])
        }
        return new Response(undefined, { status: 302, headers: { location: "/elsewhere" } })
      },
      async (send) => {
        const reading = await ProviderBalance.read(input(provider), send)

        expect(reading.state).toBe("not told")
        expect(redirected).toBe(0)
        safe(reading)
      },
    )
  })

  test.each(readable)("%s discards a network error even when it quotes the key", async (provider) => {
    const send = Object.assign(
      async () => {
        throw new Error(`offline while sending ${SECRET}`)
      },
      { preconnect: fetch.preconnect },
    )

    const reading = await ProviderBalance.read(input(provider), send)

    expect(reading.state).toBe("offline")
    safe(reading)
  })

  test("every readable provider ends a silent read as offline after 15 seconds", async () => {
    await fakeServer(
      (_request) => new Promise<Response>(() => {}),
      async (send) => {
        const readings = await Promise.all(readable.map((provider) => ProviderBalance.read(input(provider), send)))

        expect(readings.map((reading) => reading.state)).toEqual(readable.map(() => "offline"))
        readings.forEach(safe)
      },
    )
  }, 25_000)

  test("a key for the person's own address never goes to the maker", async () => {
    await fakeServer(
      () => Response.json(answers.deepseek),
      async (send, requests) => {
        for (const address of ["https://gateway.example/v1", "https://api.deepseek.com.example", "not an address"])
          expect(await ProviderBalance.read({ ...input("deepseek"), address }, send)).toMatchObject({
            state: "not told",
          })
        expect(requests).toHaveLength(0)
        expect(
          await ProviderBalance.read({ ...input("deepseek"), address: "https://api.deepseek.com/v1" }, send),
        ).toMatchObject({ state: "ready" })
      },
    )
  })

  test("a new key is read at once; the old one's answer is never shown for it", async () => {
    await fakeServer(
      (request) =>
        request.headers.get("authorization") === "Bearer new"
          ? Response.json(answers.deepseek)
          : new Response(undefined, { status: 401 }),
      async (send) => {
        const read = ProviderBalance.createReader(send)
        expect(await read(input("deepseek"))).toMatchObject({ state: "refused" })
        expect(await read({ ...input("deepseek"), key: "new" })).toMatchObject({ state: "ready" })
      },
    )
  })

  test("an out-of-credit DeepSeek account is out of credit whatever its balance rows say", async () => {
    for (const balance_infos of [
      [{ currency: "USD", total_balance: "-5.00" }],
      [],
      [{ currency: "USD", total_balance: "" }],
    ])
      await fakeServer(
        () => Response.json({ is_available: false, balance_infos }),
        async (send) => {
          const reading = await ProviderBalance.read(input("deepseek"), send)
          expect(reading).toMatchObject({ state: "no credit", kind: "account" })
          expect(reading.left).toBeUndefined()
        },
      )
  })

  test("an empty or non-decimal DeepSeek balance is not an amount", async () => {
    for (const total_balance of ["", "   ", "0x10", "1,234.00"])
      await fakeServer(
        () => Response.json({ is_available: true, balance_infos: [{ currency: "USD", total_balance }] }),
        async (send) => {
          const reading = await ProviderBalance.read(input("deepseek"), send)
          expect(reading).toMatchObject({ state: "not told" })
          expect(reading.left).toBeUndefined()
        },
      )
  })

  test("a DeepSeek account in debt has nothing left", async () => {
    await fakeServer(
      () => Response.json({ is_available: true, balance_infos: [{ currency: "USD", total_balance: "-5.00" }] }),
      async (send) => {
        const reading = await ProviderBalance.read(input("deepseek"), send)
        expect(reading).toMatchObject({ state: "no credit", kind: "account" })
        expect(reading.left).toBeUndefined()
      },
    )
  })

  test("an OpenRouter key limit already past zero is used up, not ready", async () => {
    await fakeServer(
      () => Response.json({ data: { usage_monthly: 3.1, limit_remaining: -0.5 } }),
      async (send) => {
        const reading = await ProviderBalance.read(input("openrouter"), send)
        expect(reading).toMatchObject({ state: "no credit", kind: "key limit", left: 0 })
      },
    )
  })

  test("one read per provider in five minutes; Check again forces a settled read", async () => {
    const first = new Date("2026-12-24T12:00:00Z")
    setSystemTime(first)
    await fakeServer(
      () => Response.json(answers.openrouter),
      async (send, requests) => {
        const read = ProviderBalance.createReader(send)
        const one = read(input("openrouter"))
        const two = read(input("openrouter"))

        expect(one).toBe(two)
        expect(await one).toMatchObject({ state: "ready" })
        setSystemTime(first.getTime() + 4 * 60_000)
        await read(input("openrouter"))
        expect(requests).toHaveLength(1)

        setSystemTime(first.getTime() + 5 * 60_000 + 1)
        await read(input("openrouter"))
        expect(requests).toHaveLength(2)

        await read(input("openrouter"), true)
        expect(requests).toHaveLength(3)
      },
    )
  })
})

afterEach(() => setSystemTime())
