/**
 * Our own tools, used from the app's Tools page and not from a chat: one press is one call. The call goes to the
 * cloud's door for a signed-in app (`/v1/engine-mcp`), which checks, charges and refuses as it does for a chat. The
 * session stays in core; the app only sees the answer.
 */
import { CloudRefusal } from "./account"
import { cloudBase, type Fetch } from "./device"

/** Everything the Tools page may ask for. A name that is not here never leaves this computer. */
export const TOOLS = [
  "image.generate",
  "image.edit",
  "web.search",
  "sight.describe",
  "sight.read",
  "speech.transcribe",
  "voices.list",
  "voices.sample",
  "shaperho.make",
] as const

/** Reads a list and costs nothing, so it takes no press id: the cloud refuses a field it does not know. */
const LISTS: readonly string[] = ["voices.list"]

export type ToolName = (typeof TOOLS)[number]

export type ToolCall = {
  tool: ToolName
  /** The press this call belongs to: sent again with the same id, it is neither done nor charged twice. */
  operation: string
  input: Record<string, unknown>
  /** The account the person pressed as, by the email they see. */
  email?: string
}

/** What came back: the tool's own answer, or why it refused, with the cloud's code for it. */
export type ToolAnswer = { ok: true; result: Record<string, unknown> } | { ok: false; code: string; message: string }

/** JSON-RPC's own codes for a call that was never carried out: not readable, not a request, no such method, wrong input. */
const TURNED_DOWN = [-32700, -32600, -32601, -32602]

/** The cloud lets a tool run for minutes; a make answers "still working" long before this. */
const WAIT = 180_000

const record = (value: unknown): Record<string, unknown> | undefined =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined

/** The cloud writes a refusal as `code: words`. */
function refusal(text: string): ToolAnswer {
  const found = /^([a-z][a-z0-9_]{1,63}): ([\s\S]+)$/.exec(text)

  return { ok: false, code: found?.[1] ?? "tool_failed", message: (found?.[2] ?? text).slice(0, 600) }
}

/** The sign-in changed between the press and the call. A check on a long make can end here too, so it says only that. */
export const otherAccount: ToolAnswer = {
  ok: false,
  code: "other_account",
  message: "Another account is signed in now, so this was not sent.",
}

/** One of our tools as the cloud lists it for this account: whether it works now, and what one use costs in dollars. */
export type ToolState = { tool: ToolName; ready: boolean; price?: number }

async function door(cloud: string, session: string, method: string, params: unknown, send: Fetch, wait: number) {
  const response = await send(`${cloudBase(cloud)}/v1/engine-mcp`, {
    method: "POST",
    headers: { authorization: `Bearer ${session}`, "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    redirect: "error",
    signal: AbortSignal.timeout(wait),
  })
  const answer = record(await response.json().catch(() => undefined))

  if (!response.ok)
    throw new CloudRefusal(response.status, typeof answer?.error === "string" ? answer.error : undefined)

  return answer
}

/** Our tools as they stand for this account. One the cloud does not list is not ready, and a price it does not say is left out. */
export async function toolStates(cloud: string, session: string, send: Fetch = fetch): Promise<ToolState[]> {
  const answer = await door(cloud, session, "tools/list", {}, send, 20_000)
  const listed = record(answer?.result)?.tools

  if (!Array.isArray(listed)) throw new Error("Invalid tool list response")

  const rows = listed.map(record)

  return TOOLS.map((tool) => {
    const meta = record(record(rows.find((row) => row?.name === tool)?._meta)?.rhobear)
    const price = meta?.price_usd

    return {
      tool,
      ready: meta?.available === true,
      ...(typeof price === "number" && Number.isFinite(price) && price >= 0 ? { price } : {}),
    }
  })
}

export async function callTool(
  cloud: string,
  session: string,
  call: ToolCall,
  send: Fetch = fetch,
): Promise<ToolAnswer> {
  if (!TOOLS.includes(call.tool)) throw new Error("unknown_tool")

  const answer = await door(
    cloud,
    session,
    "tools/call",
    {
      name: call.tool,
      arguments: LISTS.includes(call.tool) ? call.input : { ...call.input, operation_id: call.operation },
    },
    send,
    WAIT,
  )

  const broken = record(answer?.error)

  // Turned down before any tool ran. Any other error is no answer: nobody knows whether the tool ran.
  if (broken && TURNED_DOWN.includes(Number(broken.code))) return refusal(String(broken.message ?? ""))

  if (broken) throw new Error("no_tool_answer")

  const result = record(answer?.result)
  const content = Array.isArray(result?.content) ? result.content.map(record) : []

  if (result?.isError === true) return refusal(String(content.find((part) => part?.type === "text")?.text ?? ""))

  const structured = record(result?.structuredContent)

  if (!structured) throw new Error("Invalid tool response")

  return { ok: true, result: structured }
}
