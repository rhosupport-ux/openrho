import { Service, type Endpoint } from "@opencode/client/effect/service"
import type { HarnessScan, ImportReport } from "./shared"

/**
 * The harness endpoints of the server the CLI is talking to, raw-fetch style like
 * `session import`: the scan and import read this machine's other harnesses, so they
 * are the server's own home, never the CLI's.
 */
const requestError = async (response: Response) => {
  const body: unknown = await response.json().catch(() => undefined)
  const message =
    typeof body === "object" && body !== null && "message" in body && typeof body.message === "string"
      ? body.message
      : response.statusText || "Unknown server error"
  return new Error(`Harness request failed: ${response.status} ${message}`)
}

export const harnessAPI = (endpoint: Endpoint) => {
  const base = new URL(endpoint.url)
  const call = async <T>(path: string, init?: RequestInit): Promise<T> => {
    const response = await fetch(new URL(path, base), {
      ...init,
      headers: { ...Service.headers(endpoint), ...(init?.headers ?? {}) },
    })
    if (!response.ok) throw await requestError(response)
    return (await response.json()) as T
  }
  return {
    scan: () => call<{ data: HarnessScan }>("/api/experimental/harness/sessions").then((response) => response.data),
    import_: (body: { ids?: readonly string[] }) =>
      call<{ data: ImportReport }>("/api/experimental/harness/sessions/import", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      }).then((response) => response.data),
    settle: async (outcome: "imported" | "dismissed") => {
      const response = await fetch(new URL("/api/experimental/harness/offer", base), {
        method: "POST",
        headers: { ...Service.headers(endpoint), "content-type": "application/json" },
        body: JSON.stringify({ outcome }),
      })
      if (!response.ok) throw await requestError(response)
    },
  }
}

export type HarnessAPI = ReturnType<typeof harnessAPI>
