/**
 * The desktop's door to the account's other computers (cloud/API.md "Your computers, no pairing"). The phone reaches a
 * computer through the cloud with the account session; the desktop does the same from core, so the window never holds
 * the session or a cloud address. These are the parts that can be read without a network: the address, what may go
 * through, which headers travel each way, and the provider rows a computer's models make.
 */
import { Provider } from "@openrho/schema/provider"
import { shown } from "./account"
import { cloudBase, type Fetch } from "./device"
import { remoteRouteAllowed } from "./remote-routes"

const MACHINE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** The cloud names a computer with a UUID; anything else is not one this door may reach. */
export const computerID = (value: unknown): value is string => typeof value === "string" && MACHINE_ID.test(value)

/** Where one request to another computer goes: the cloud's machine route for that computer and path. */
export function computerAddress(cloud: string, id: string, path: string) {
  return `${cloudBase(cloud)}/v1/machines/${id}/c${path}`
}

/** The door's shape: which computer, and the path after `/c` with its query, as the window sent it. */
export function computerPath(url: string) {
  // The server hands a path, and a test or another runtime may hand the whole address: both parse against the same base.
  const parsed = new URL(url, "http://door.invalid")
  const match = /^\/api\/experimental\/rhobear\/computers\/([^/]+)\/c(\/.*)?$/i.exec(parsed.pathname)
  if (!match) return
  // A caller may sign in here with this computer's password in the address. It is for this computer alone.
  if (parsed.searchParams.has("auth_token")) parsed.searchParams.delete("auth_token")
  return { id: match[1], pathname: match[2] ?? "", search: parsed.search }
}

/** Whether a request may go to that computer: a UUID, and a method and raw path the relay's list allows. */
export function computerAllowed(method: string, id: string, pathname: string) {
  return computerID(id) && remoteRouteAllowed(method, pathname)
}

/** What a computer's answer may depend on. The window's own Authorization and cookies are never here. */
const FORWARDED = [
  "content-type",
  "accept",
  "accept-language",
  "last-event-id",
  "if-none-match",
  "x-request-id",
  "range",
  "if-modified-since",
  "x-opencode-capabilities",
]

/** What comes back from a computer's answer; never set-cookie or anything else the cloud adds. */
const RETURNED = [
  "content-type",
  "content-length",
  "content-range",
  "accept-ranges",
  "etag",
  "last-modified",
  "cache-control",
]

/** The request headers a computer may read, and nothing of the window's own credentials. */
export function computerHeaders(from: Headers) {
  const headers = new Headers()
  for (const name of FORWARDED) {
    const value = from.get(name)
    if (value !== null) headers.set(name, value)
  }
  return headers
}

/** The answer as the window may see it: the named headers only, and a body it can read as it comes. */
export function computerAnswer(response: Response) {
  const headers = new Headers()
  for (const name of RETURNED) {
    const value = response.headers.get(name)
    if (value !== null) headers.set(name, value)
  }
  // fetch decodes a compressed body but may leave the compressed length behind; a body cut to that length would be
  // wrong, so the length is left out when the answer was encoded.
  if (response.headers.has("content-encoding")) headers.delete("content-length")
  const body = response.status === 204 || response.status === 205 || response.status === 304 ? null : response.body
  return new Response(body, { status: response.status, statusText: response.statusText, headers })
}

export type ComputerCall = {
  id: string
  method: string
  /** The path after `/c`, with its query. */
  path: string
  headers: Headers
  body?: ReadableStream<Uint8Array> | null
  signal: AbortSignal
}

/**
 * One request to another computer, with the account session on it. No total time limit: an answer that has begun may
 * stream for as long as the window keeps it. A redirect is refused rather than followed.
 */
export async function computerCall(cloud: string, session: string, call: ComputerCall, send: Fetch = fetch) {
  const headers = computerHeaders(call.headers)
  headers.set("authorization", `Bearer ${session}`)
  const body = call.method === "GET" || call.method === "HEAD" ? undefined : (call.body ?? undefined)
  const response = await send(computerAddress(cloud, call.id, call.path), {
    method: call.method,
    headers,
    // Node sends a stream only when told that nothing is read before it is out; Bun does not ask.
    ...(body ? { body, duplex: "half" as const } : {}),
    redirect: "error",
    signal: call.signal,
  })
  return computerAnswer(response)
}

export type ComputerMakers = { location: { directory: string }; data: Provider.Info[] }

/**
 * The providers a computer's models make, in the shape `/api/provider` answers with: one row per providerID, the
 * account's own computer provider named RHOBEAR, and every other by the name this engine knows or its id. Nothing
 * else is filled in: no key, address or setting is invented.
 */
export function computerMakers(models: unknown, known: (providerID: string) => string | undefined): ComputerMakers {
  const answer = models && typeof models === "object" ? (models as Record<string, unknown>) : {}
  const location =
    answer.location && typeof answer.location === "object" ? (answer.location as Record<string, unknown>) : {}
  const directory = location.directory
  if (typeof directory !== "string" || !directory || !Array.isArray(answer.data))
    throw new Error("Invalid models answer")
  const ids = new Set(
    answer.data.flatMap((model) => {
      const id = model && typeof model === "object" ? (model as Record<string, unknown>).providerID : undefined
      return shown(id) ? [id] : []
    }),
  )
  return {
    location: { directory },
    data: [...ids].map((id) => {
      // The account's provider plugin registers itself as "rhobear"; no provider uses another id.
      const name = id === "rhobear" ? "RHOBEAR" : known(id) || id
      return { ...Provider.Info.empty(Provider.ID.make(id)), name }
    }),
  }
}
