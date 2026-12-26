import { describe, expect, test } from "bun:test"
import { CloudRefusal } from "@openrho/core/rho/account"
import { callTool, TOOLS, toolStates, type ToolCall } from "@openrho/core/rho/tools"

const CLOUD = "https://api.rhobear.ai"

function cloud(status: number, body: unknown) {
  const seen: { url: string; init: RequestInit }[] = []
  const send = async (url: string | URL | Request, init?: RequestInit) => {
    seen.push({ url: String(url), init: init ?? {} })
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })
  }

  return { seen, send: send as typeof fetch }
}

const search: ToolCall = { tool: "web.search", operation: "press-1", input: { query: "bears" } }

describe("a tool used from the Tools page", () => {
  test("is one call to the app's door, with the session and the press's own id", async () => {
    const results = [{ title: "Bears", url: "https://example.com", description: "" }]
    const door = cloud(200, { result: { content: [], structuredContent: { results } } })

    expect(await callTool(CLOUD, "secret", search, door.send)).toEqual({ ok: true, result: { results } })
    expect(door.seen).toHaveLength(1)
    expect(door.seen[0].url).toBe(`${CLOUD}/v1/engine-mcp`)
    expect(new Headers(door.seen[0].init.headers).get("authorization")).toBe("Bearer secret")
    expect(door.seen[0].init.redirect).toBe("error")
    expect(JSON.parse(String(door.seen[0].init.body))).toMatchObject({
      method: "tools/call",
      params: { name: "web.search", arguments: { query: "bears", operation_id: "press-1" } },
    })
  })

  test("cannot replace the press's id from its input", async () => {
    const door = cloud(200, { result: { structuredContent: {} } })
    await callTool(CLOUD, "s", { ...search, input: { query: "x", operation_id: "other" } }, door.send)

    expect(JSON.parse(String(door.seen[0].init.body)).params.arguments.operation_id).toBe("press-1")
  })

  test("asks for the list of voices without a press's id, which the cloud would refuse", async () => {
    const door = cloud(200, { result: { structuredContent: { voices: [] } } })
    await callTool(CLOUD, "s", { tool: "voices.list", operation: "press-1", input: {} }, door.send)

    expect(JSON.parse(String(door.seen[0].init.body)).params.arguments).toEqual({})
  })

  test("sends nothing for a tool that is not on the list", async () => {
    const door = cloud(200, {})
    const wrong = { ...search, tool: "servers.order" } as unknown as ToolCall

    expect(callTool(CLOUD, "s", wrong, door.send)).rejects.toThrow("unknown_tool")
    expect(door.seen).toHaveLength(0)
  })

  test("says why the cloud refused, with its code", async () => {
    const text = "allowance_exhausted: Your credit cannot pay for this result."
    const door = cloud(200, { result: { isError: true, content: [{ type: "text", text }] } })

    expect(await callTool(CLOUD, "s", search, door.send)).toEqual({
      ok: false,
      code: "allowance_exhausted",
      message: "Your credit cannot pay for this result.",
    })
  })

  test("is never sent a second time by itself", async () => {
    const door = cloud(502, { error: "bad_gateway" })

    expect(callTool(CLOUD, "s", search, door.send)).rejects.toBeInstanceOf(CloudRefusal)
    await Bun.sleep(5)
    expect(door.seen).toHaveLength(1)
  })

  test("a door that broke down is no answer, not a refusal: the tool may have run", async () => {
    const door = cloud(200, { error: { code: -32603, message: "Internal error" } })

    expect(callTool(CLOUD, "s", search, door.send)).rejects.toThrow("no_tool_answer")
  })

  test("a call the door turned down before any tool ran is a refusal, not a lost answer", async () => {
    const door = cloud(200, { error: { code: -32602, message: "Unknown tool: web.search" } })

    expect(await callTool(CLOUD, "s", search, door.send)).toEqual({
      ok: false,
      code: "tool_failed",
      message: "Unknown tool: web.search",
    })
  })

  test("does not take an answer without a result for one", async () => {
    expect(callTool(CLOUD, "s", search, cloud(200, { result: { content: [] } }).send)).rejects.toThrow(
      "Invalid tool response",
    )
  })
})

describe("the tools as they stand for the account", () => {
  const row = (name: string, rhobear: unknown) => ({ name, _meta: { rhobear } })

  test("say ready and the price only where the cloud does", async () => {
    const tools = [
      row("web.search", { available: true, price_usd: 0.01 }),
      row("image.generate", { available: false, price_usd: 0.03 }),
      row("sight.read", { available: true }),
      row("servers.order", { available: true, price_usd: 20 }),
    ]
    const states = await toolStates(CLOUD, "s", cloud(200, { result: { tools } }).send)

    expect(states.map((state) => state.tool)).toEqual([...TOOLS])
    expect(states.find((state) => state.tool === "web.search")).toEqual({
      tool: "web.search",
      ready: true,
      price: 0.01,
    })
    expect(states.find((state) => state.tool === "image.generate")?.ready).toBe(false)
    expect(states.find((state) => state.tool === "sight.read")).toEqual({ tool: "sight.read", ready: true })
    expect(states.find((state) => state.tool === "shaperho.make")).toEqual({ tool: "shaperho.make", ready: false })
  })
})
