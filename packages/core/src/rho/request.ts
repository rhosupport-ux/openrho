import { cloudBase } from "./device"
import { VAULT_MARKER } from "./oauth"

/** Replace the local marker only when the request is going to the key's configured endpoint. */
export function authorizeInferenceRequest(request: Request, key: { baseUrl: string; token: string }): Request {
  const base = new URL(cloudBase(key.baseUrl))
  const target = new URL(request.url)
  const root = base.pathname.replace(/\/+$/, "")
  if (target.origin !== base.origin || !(target.pathname === root || target.pathname.startsWith(`${root}/`))) {
    throw new Error("The inference request does not match the stored endpoint")
  }
  if (request.headers.get("authorization") !== `Bearer ${VAULT_MARKER}`) throw new Error("The inference request is not using the account credential")
  const headers = new Headers(request.headers)
  headers.set("authorization", `Bearer ${key.token}`)
  return new Request(request, { headers, redirect: "error" })
}
