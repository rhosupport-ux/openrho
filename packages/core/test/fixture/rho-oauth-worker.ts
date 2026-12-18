import { appendFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { Effect } from "effect"
import { makeRhoOAuth } from "../../src/rho/oauth"
import { rhoFileVault } from "./rho-file-vault"

const input = JSON.parse(process.argv[2]!) as { home: string; token: string; keyID: string }
const calls = join(input.home, "oauth-worker-calls.log")
const send = async (request: string | URL | Request, init?: RequestInit) => {
  const url = String(request)
  await appendFile(calls, `${init?.method ?? "GET"} ${new URL(url).pathname}\n`)
  if (url.endsWith("/v1/auth/device/start")) {
    return Response.json({ code: "ABCD-2345", poll: "synthetic_poll_handle_12345", expiresAt: "2030-01-01T00:01:00Z" })
  }
  if (url.endsWith("/v1/auth/device/poll")) {
    await writeFile(join(input.home, "oauth-worker-approved"), "approved")
    return Response.json({ status: "approved", token: input.token })
  }
  if (url.endsWith("/v1/inference/keys") && init?.method === "POST") {
    await writeFile(join(input.home, "oauth-worker-minted"), input.keyID)
    return Response.json({ id: input.keyID, token: `${input.keyID}-secret`, baseUrl: "https://proxy.example.test/v1" })
  }
  if (url.endsWith("/v1/inference/keys")) return Response.json({ keys: [] })
  if (url.endsWith("/v1/auth/devices")) return Response.json({ devices: [{ id: "worker-device", current: true }] })
  if (url.endsWith("/v1/auth/devices/worker-device")) return Response.json({ ok: true })
  throw new Error(`Unexpected request: ${init?.method ?? "GET"} ${url}`)
}

try {
  const oauth = makeRhoOAuth({ home: input.home, vault: rhoFileVault(join(input.home, "vault")), send, label: "Studio" })
  const attempt = await Effect.runPromise(Effect.scoped(oauth.authorize({ cloud: "https://example.test", email: "person@example.test" })))
  if (attempt.mode !== "auto") throw new Error("Expected automatic OAuth")
  const credential = await Effect.runPromise(attempt.callback)
  await writeFile(join(input.home, "oauth-worker-result.json"), JSON.stringify(credential))
} catch (error) {
  await writeFile(join(input.home, "oauth-worker-error.json"), error instanceof Error ? error.message : String(error))
  process.exit(1)
}
