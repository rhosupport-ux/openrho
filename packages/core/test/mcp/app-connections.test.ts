import { expect, test } from "bun:test"
import { AppConnections } from "@openrho/core/mcp/app-connections"
import { Mcp } from "@openrho/core/mcp/index"
import { Effect } from "effect"

const link = "https://connect.composio.dev/link/lk_1"

const answer = (results: object) => ({ successful: true, data: { message: "ok", results } })

test("reads each app's state and link, as an object or as text", () => {
  const value = answer({
    gmail: { toolkit: "gmail", status: "active" },
    slack: { toolkit: "slack", status: "initiated", redirect_url: link },
    github: { toolkit: "github", status: "failed" },
  })

  const read = [
    { app: "gmail", status: "active" },
    { app: "slack", status: "initiated", url: link },
    { app: "github", status: "failed" },
  ] as const

  expect(AppConnections.read(value, ["gmail", "slack", "github"])).toEqual([...read])
  expect(AppConnections.read(JSON.stringify(value), ["gmail", "slack", "github"])).toEqual([...read])
})

test("a link anywhere but the connector's own page is not handed on, and that app counts as failed", () => {
  for (const redirect_url of [
    "https://connect.composio.dev.evil.example/link/1",
    "http://connect.composio.dev/link/1",
    "https://user:pass@connect.composio.dev/link/1",
    "javascript:alert(1)",
    undefined,
  ])
    expect(
      AppConnections.read(answer({ slack: { toolkit: "slack", status: "initiated", redirect_url } }), ["slack"]),
    ).toEqual([{ app: "slack", status: "failed" }])
})

test("only the apps asked for are answered, and an app it says nothing about failed", () => {
  const value = answer({
    gmail: { toolkit: "gmail", status: "active" },
    notion: { toolkit: "notion", status: "active" },
  })

  expect(AppConnections.read(value, ["gmail", "drive"])).toEqual([
    { app: "gmail", status: "active" },
    { app: "drive", status: "failed" },
  ])
  // Unknown words are never taken for connected.
  expect(AppConnections.read(answer({ gmail: { status: "ACTIVE-ish" } }), ["gmail"])).toEqual([
    { app: "gmail", status: "failed" },
  ])
  expect(AppConnections.read("not json", ["gmail"])).toBeUndefined()
  expect(AppConnections.read({ successful: false, error: "no" }, ["gmail"])).toBeUndefined()
})

test("what can send, change or delete in a person's apps asks every time", () => {
  const composio = "https://connect.composio.dev/mcp"
  const zapier = "https://mcp.zapier.com/api/v1/connect"
  const asks = (url: string | undefined, name: string, annotations?: Record<string, unknown>) =>
    AppConnections.asksEveryTime({ url, name, annotations }) !== undefined

  // One Composio call runs up to 50 actions, reading and sending mixed, so its own word is not enough.
  expect(asks(composio, "COMPOSIO_MULTI_EXECUTE_TOOL")).toBe(true)
  expect(asks(composio, "COMPOSIO_MULTI_EXECUTE_TOOL", { readOnlyHint: true })).toBe(true)
  expect(asks(composio, "COMPOSIO_REMOTE_BASH_TOOL")).toBe(true)
  expect(asks(composio, "COMPOSIO_SOMETHING_NEW")).toBe(true)
  // Looking in Composio's own catalogue touches nothing of the person's.
  expect(asks(composio, "COMPOSIO_SEARCH_TOOLS")).toBe(false)
  expect(asks(composio, "COMPOSIO_GET_TOOL_SCHEMAS")).toBe(false)
  // Zapier gives each action its own tool, which says whether it only reads.
  expect(asks(zapier, "gmail_send_email")).toBe(true)
  expect(asks(zapier, "gmail_find_email", { readOnlyHint: true })).toBe(false)
  expect(asks("https://example.com/mcp", "send")).toBe(false)
  expect(asks(undefined, "send")).toBe(false)
  // A trailing dot is the same host to DNS; the URL parser keeps it, so it must not lose the every-time ask.
  expect(asks("https://connect.composio.dev./mcp", "COMPOSIO_MULTI_EXECUTE_TOOL")).toBe(true)
  expect(asks("https://connect.composio.dev%2e/mcp", "COMPOSIO_MULTI_EXECUTE_TOOL")).toBe(true)
  expect(asks("https://mcp.zapier.com./api/v1/connect", "gmail_send_email")).toBe(true)
  expect(asks("https://connect.composio.dev./mcp", "COMPOSIO_SEARCH_TOOLS")).toBe(false)
})

test("looking tells connected from not, and leaves out what the search does not speak of", () => {
  const value = {
    successful: true,
    data: {
      toolkit_connection_statuses: [
        { toolkit: "gmail", has_active_connection: true, description: "", status_message: "" },
        { toolkit: "slack", has_active_connection: false },
        { toolkit: "outlook", has_active_connection: true },
      ],
    },
  }
  const rows = [
    { app: "gmail", status: "active" },
    { app: "slack", status: "none" },
  ] as const

  expect(AppConnections.readLook(value, ["gmail", "slack", "notion"])).toEqual([...rows])
  expect(AppConnections.readLook(JSON.stringify(value), ["gmail", "slack", "notion"])).toEqual([...rows])
  expect(AppConnections.readLook({ data: {} }, ["gmail"])).toBeUndefined()
})

test("only start reaches the tool that begins a connection", async () => {
  const called: { name: string; args?: Record<string, unknown> }[] = []
  const answer = {
    data: { results: {}, toolkit_connection_statuses: [{ toolkit: "gmail", has_active_connection: false }] },
  }
  // SAFETY: both calls use nothing of the service but callTool.
  const service = {
    callTool: (input: { name: string; args?: Record<string, unknown> }) => {
      called.push({ name: input.name, args: input.args })
      return Effect.succeed({ isError: false, content: [], blocks: [], structured: answer })
    },
  } as unknown as Mcp.Interface
  const run = <A, E>(effect: Effect.Effect<A, E, Mcp.Service>) =>
    Effect.runPromise(effect.pipe(Effect.provideService(Mcp.Service, service)))

  expect(await run(AppConnections.look("composio", ["gmail"]))).toEqual([{ app: "gmail", status: "none" }])
  await run(AppConnections.start("composio", ["gmail"]))
  expect(called.map((item) => item.name)).toEqual(["COMPOSIO_SEARCH_TOOLS", "COMPOSIO_MANAGE_CONNECTIONS"])
  expect(called[1]?.args).toEqual({ toolkits: ["gmail"] })
})

test("an answer that says it failed is not read, even when it carries data", () => {
  const failed = { successful: false, error: "rate limited" }

  expect(
    AppConnections.read({ ...failed, data: { results: { gmail: { toolkit: "gmail", status: "active" } } } }, ["gmail"]),
  ).toBeUndefined()
  expect(
    AppConnections.readLook(
      { ...failed, data: { toolkit_connection_statuses: [{ toolkit: "gmail", has_active_connection: true }] } },
      ["gmail"],
    ),
  ).toBeUndefined()
})

test("a start answer that says none is not a refusal", () => {
  expect(AppConnections.read(answer({ gmail: { toolkit: "gmail", status: "none" } }), ["gmail"])).toEqual([
    { app: "gmail", status: "none" },
  ])
})
