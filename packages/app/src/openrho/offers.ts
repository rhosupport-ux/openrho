import { Option } from "effect"
import { createResource } from "solid-js"
import { usePlatform } from "@/runtime/platform/platform"
import { canBuy, catalogOffers, decodeCatalog } from "@/servers/marketplace/catalog"
import { SERVERS_URL } from "./model"

/** Every server that can be ordered this minute, cheapest first; prices are never written down here. */
export function useOffers() {
  const platform = usePlatform()

  return createResource(async () => {
    const response = await (platform.fetch ?? fetch)(new URL("/v1/servers/catalog", SERVERS_URL), {
      credentials: "omit",
      signal: AbortSignal.timeout(15_000),
    })

    const catalog = response.ok ? Option.getOrUndefined(decodeCatalog(await response.json())) : undefined

    if (!catalog) throw new Error("The list of servers could not be read")

    return catalogOffers(catalog)
      .filter(canBuy)
      .toSorted((a, b) => a.priceMonthly - b.priceMonthly)
  })
}
