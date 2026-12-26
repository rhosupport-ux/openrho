import { Schema } from "effect"
import { Computers } from "./state"

/**
 * The account's other computers, read from the local engine at `base`: `null` when signed out. A failed or malformed
 * answer rejects, so a caller never mistakes an outage for an account with no computers.
 */
export async function readComputers(base: string, signal?: AbortSignal): Promise<Computers | null> {
  const response = await fetch(`${base.replace(/\/+$/, "")}/api/experimental/rhobear/computers`, {
    signal,
    redirect: "error",
    headers: { Accept: "application/json" },
  })

  // Signed out is null with 200, as the contract says; any other non-OK answer is an error, never an empty list.
  if (!response.ok) throw new Error(`The computers list failed with ${response.status}`)

  const body: unknown = await response.json()

  if (body === null) return null

  return Schema.decodeUnknownPromise(Computers)(body)
}
