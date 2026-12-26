/**
 * Pictures from Imagine for the app's own use (an agent's picture). One order is one price for the pictures it draws,
 * paid from the account's credit; asking again with the same order number never pays twice. The account session core
 * holds goes with the order only, and only our own cloud's picture links are read.
 */
import { CloudRefusal } from "./account"
import { cloudBase, type Fetch } from "./device"

/** Drawing can take minutes when the card has to wake. */
const DRAW = 180_000
const LINK = "/v1/images/"
const KINDS = new Set(["image/png", "image/jpeg", "image/webp"])
const MOST = 12_000_000

export async function drawPictures(
  cloud: string,
  session: string,
  order: { readonly prompt: string; readonly operation: string },
  send: Fetch = fetch,
): Promise<{ pictures: string[] }> {
  const response = await send(`${cloudBase(cloud)}/v1/images`, {
    method: "POST",
    headers: { authorization: `Bearer ${session}`, "content-type": "application/json" },
    body: JSON.stringify({ operationId: order.operation, prompt: order.prompt }),
    redirect: "error",
    signal: AbortSignal.timeout(DRAW),
  })
  const answer = (await response.json().catch(() => undefined)) as
    | { error?: unknown; images?: readonly { url?: unknown }[] }
    | undefined

  if (!response.ok) {
    if (typeof answer?.error === "string") throw new Error(answer.error)
    throw new CloudRefusal(response.status)
  }

  const links = (answer?.images ?? []).flatMap((image) =>
    typeof image.url === "string" && image.url.startsWith(LINK) ? [image.url] : [],
  )

  if (links.length === 0) throw new Error("no_picture")

  return {
    pictures: await Promise.all(
      links.map(async (link) => {
        const found = await send(`${cloudBase(cloud)}${link}`, { redirect: "error", signal: AbortSignal.timeout(DRAW) })
        const kind = found.headers.get("content-type")?.split(";")[0] ?? ""
        const bytes = found.ok && KINDS.has(kind) ? await found.arrayBuffer() : undefined

        if (!bytes || bytes.byteLength > MOST) throw new Error("no_picture")

        return `data:${kind};base64,${Buffer.from(bytes).toString("base64")}`
      }),
    ),
  }
}
