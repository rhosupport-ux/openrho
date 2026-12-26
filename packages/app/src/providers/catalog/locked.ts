import type { IntegrationInfo } from "@openrho/client"

/** A provider that stands in its place but cannot be connected yet; the server says so (a person's Claude plan). */
export const locked = (row: Pick<IntegrationInfo, "metadata"> | undefined) => !!row?.metadata?.locked
