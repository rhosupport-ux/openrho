import { describe, expect, test } from "bun:test"
import {
  agentStatus,
  firstCall,
  keyDetail,
  keyName,
  machineStatus,
  mcpBucket,
  mcpProducts,
  mcpStatus,
  money,
  remoteStatus,
  serverStatus,
  shortDate,
  usagePercent,
} from "./panel-model"

describe("panel display", () => {
  test("money preserves small model prices and rejects invalid amounts", () => {
    expect(money(18.42)).toBe("$18.42")
    expect(money(0)).toBe("$0.00")
    expect(money(0.0072, 6)).toBe("$0.0072")
    expect(money(NaN)).toBeUndefined()
    expect(money(-1)).toBeUndefined()
  })
  test("machine status does not mistake an unchecked machine for connected", () => {
    expect(machineStatus(undefined).key).toBe("openrho.status.checking")
    expect(machineStatus({ type: "healthy" })).toEqual({ key: "openrho.status.connected", tone: "green" })
    expect(machineStatus({ type: "unreachable" }).key).toBe("openrho.status.offline")
    expect(machineStatus({ type: "unauthorized" }).key).toBe("openrho.status.signIn")
  })
  test("agent status puts the connection first, then what needs the person", () => {
    expect(agentStatus({ type: "unreachable" }, ["working"]).key).toBe("openrho.status.offline")
    expect(agentStatus({ type: "healthy" }, ["working", "approval"]).key).toBe("openrho.status.needsYou")
    expect(agentStatus({ type: "healthy" }, ["working", "working"])).toEqual({
      key: "openrho.status.working",
      params: { count: 2 },
      tone: "green",
    })
    expect(agentStatus({ type: "healthy" }, ["ready"]).key).toBe("openrho.status.idle")
  })
  test("MCP status and bounded usage", () => {
    expect(mcpStatus("connected").key).toBe("openrho.status.connected")
    expect(mcpStatus("disabled").key).toBe("openrho.status.notConnected")
    expect(mcpStatus("failed").tone).toBe("red")
    expect(usagePercent(412, 1000)).toBeCloseTo(41.2)
    expect(usagePercent(1200, 1000)).toBe(100)
    expect(usagePercent(-1, 1000)).toBe(0)
    expect(usagePercent(1, 0)).toBe(0)
  })
})

describe("account rows", () => {
  const now = Date.parse("2026-12-11T10:00:00.000Z")
  test("a key says when it was made and when it was last used", () => {
    const used = keyDetail(
      { createdAt: "2026-12-08T10:00:00.000Z", lastUsedAt: "2026-12-11T09:58:00.000Z" },
      now,
      "en-US",
    )

    expect(used).toEqual({
      key: "openrho.keys.used",
      params: {
        made: "Dec 8",
        used: new Intl.RelativeTimeFormat("en-US", { numeric: "auto" }).format(-2, "minute"),
      },
    })
    expect(keyDetail({ createdAt: "2026-12-10T10:00:00.000Z" }, now, "en-US")).toEqual({
      key: "openrho.keys.never",
      params: { made: "Dec 10" },
    })
    expect(
      keyDetail({ createdAt: "2026-12-10T10:00:00.000Z", lastUsedAt: "2026-12-09T10:00:00.000Z" }, now, "en-US").params
        .used,
    ).toBe(new Intl.RelativeTimeFormat("en-US", { numeric: "auto" }).format(-2, "day"))
  })
  test("each MCP tool says whether it uses credit or the pack", () => {
    expect(mcpBucket("credits")).toBe("openrho.mcp.credit")
    expect(mcpBucket("pack")).toBe("openrho.mcp.pack")
  })
  test("a rented server's state; one the app does not know is not shown as on", () => {
    expect(serverStatus("ready")).toEqual({ key: "openrho.status.on", tone: "green" })
    expect(serverStatus("active")).toEqual({ key: "openrho.status.on", tone: "green" })
    expect(serverStatus("provisioning")).toEqual({ key: "openrho.status.settingUp", tone: "amber" })
    expect(serverStatus("failed")).toEqual({ key: "openrho.status.failed", tone: "red" })
    expect(serverStatus("stopped")).toEqual({ key: "openrho.status.off", tone: "neutral" })
  })
  test("MCP calls are grouped by product and by what pays for them, busiest first", () => {
    expect(
      mcpProducts([
        { tool: "forge.render", bucket: "pack", calls: 15 },
        { tool: "imagine.generate", bucket: "credits", calls: 30 },
        { tool: "forge.job", bucket: "credits", calls: 1 },
        { tool: "forge.part_add", bucket: "pack", calls: 8 },
      ]),
    ).toEqual([
      { product: "imagine", tools: 1, calls: 30, bucket: "credits" },
      { product: "forge", tools: 2, calls: 23, bucket: "pack" },
      { product: "forge", tools: 1, calls: 1, bucket: "credits" },
    ])
  })
  // The cloud names its Imagine tools imagine_* (cloud/src/plans/mcp-store.mjs CREDIT_PREFIXES), the rest product.tool.
  test("an imagine_* tool counts under Imagine", () => {
    expect(
      mcpProducts([
        { tool: "imagine_generate", bucket: "credits", calls: 200 },
        { tool: "imagine_edit", bucket: "credits", calls: 50 },
      ]),
    ).toEqual([{ product: "imagine", tools: 2, calls: 250, bucket: "credits" }])
  })
})

describe("cloud dates that don't parse", () => {
  const now = Date.parse("2026-12-11T10:00:00.000Z")
  test("shortDate is undefined for them, never a throw", () => {
    expect(shortDate("2026-12-10T10:00:00.000Z", "en-US")).toBe("Dec 10")
    // In the viewer's own time zone, whichever the runner has.
    const at = "2026-12-10T10:30:00.000Z"
    const local = { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" } as const
    expect(shortDate(at, "en-US", true)).toBe(new Intl.DateTimeFormat("en-US", local).format(Date.parse(at)))

    for (const at of ["not-a-date", "", undefined]) expect(shortDate(at, "en-US")).toBeUndefined()
  })
  test("a key with a bad made or last-used date still has a row", () => {
    expect(keyDetail({ createdAt: "not-a-date" }, now, "en-US")).toEqual({
      key: "openrho.keys.never",
      params: { made: "—" },
    })
    expect(keyDetail({ createdAt: "2026-12-10T10:00:00.000Z", lastUsedAt: "unknown" }, now, "en-US")).toEqual({
      key: "openrho.keys.never",
      params: { made: "Dec 10" },
    })
  })
})

describe("remote control", () => {
  test("says whether the phone can reach this computer right now", () => {
    const machine = { id: "m-1", name: "Studio PC" }
    expect(remoteStatus({ enabled: true, removed: false, machine, online: true })).toEqual({
      key: "openrho.status.reachable",
      tone: "green",
    })
    expect(remoteStatus({ enabled: true, removed: false, machine, online: false })).toEqual({
      key: "openrho.status.offline",
      tone: "neutral",
    })
    expect(remoteStatus({ enabled: true, removed: false, machine: null, online: null })).toEqual({
      key: "openrho.status.checking",
      tone: "amber",
    })
    expect(remoteStatus({ enabled: true, removed: false, machine, online: null })).toEqual({
      key: "openrho.status.checking",
      tone: "amber",
    })
    expect(remoteStatus({ enabled: false, removed: false, machine, online: false })).toEqual({
      key: "openrho.status.off",
      tone: "neutral",
    })
    expect(remoteStatus({ enabled: false, removed: true, machine: null, online: null })).toEqual({
      key: "openrho.status.removed",
      tone: "amber",
    })
  })
})

test("a key a sign-in made has a name a person can read; their own names stay", () => {
  expect(keyName("rho-7cd41b53-58fe-4c1a-9b2e-0123456789ab")).toEqual({ key: "openrho.keys.signIn" })
  expect(keyName("rho-usage-test")).toEqual({ text: "rho-usage-test" })
  expect(keyName("My shop")).toEqual({ text: "My shop" })
  expect(keyName("")).toEqual({ key: "openrho.keys.untitled" })
})

test("the first call names the key instead of showing it", () => {
  const text = firstCall("https://api.example.com/v1", "maker/model")
  expect(text).toStartWith("curl https://api.example.com/v1/chat/completions \\\n")
  expect(text).toContain('"model": "maker/model"')
  expect(text).toContain("Bearer $RHOBEAR_API_KEY")
  expect(firstCall("https://api.example.com/v1")).toContain("MODEL_ID")
})
