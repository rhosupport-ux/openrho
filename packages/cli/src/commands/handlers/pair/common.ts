import type { ServerPairedOutput } from "@openrho/client/promise"
import { OpenRho } from "@openrho/client/promise"
import { Service } from "@openrho/client/effect/service"
import { PAIRED_OLDER_ID } from "@openrho/protocol/groups/server"
import { Effect } from "effect"
import { ServiceConfig } from "../../../services/service-config"

export const pairClient = Effect.fn("cli.pair.client")(function* () {
  if ((yield* ServiceConfig.read()).disabled === true)
    return yield* Effect.fail(
      new Error("Pairing requires the background service; run `rho service unset disabled` first"),
    )
  const endpoint = yield* Service.ensure(yield* ServiceConfig.options())
  return OpenRho.make({ baseUrl: endpoint.url, headers: Service.headers(endpoint) })
})

const time = (value: number) => new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" }).format(value)
const used = (value: number | undefined) => (value === undefined ? "not used yet" : `last used ${time(value)}`)

/** One line for each device, as columns: its name, when it paired, when it was last used, and the ID `remove` takes. */
export function formatPaired(paired: ServerPairedOutput) {
  const rows = [
    ...paired.devices.map((device) => [
      device.name,
      `paired ${time(device.time.paired)}`,
      used(device.time.used),
      device.id,
    ]),
    ...(paired.older ? [["Older phones, together", "", used(paired.older.used), PAIRED_OLDER_ID]] : []),
  ]
  if (rows.length === 0) return "No device is paired."
  const width = (column: number) => Math.max(...rows.map((row) => row[column].length))
  return rows
    .map((row) =>
      row
        .map((cell, index) => cell.padEnd(width(index)))
        .join("  ")
        .trimEnd(),
    )
    .join("\n")
}

/** The device `rho pair remove` was given, by ID or by a name only one device has. */
export function findPaired(paired: ServerPairedOutput, wanted: string) {
  if (wanted === PAIRED_OLDER_ID && paired.older) return { id: PAIRED_OLDER_ID, name: "the older phones" }
  const byID = paired.devices.find((device) => device.id === wanted)
  if (byID) return byID
  const named = paired.devices.filter((device) => device.name.toLowerCase() === wanted.toLowerCase())
  if (named.length === 1) return named[0]
  if (named.length > 1)
    return new Error(`${named.length} devices are called ${wanted}. Use the ID that \`rho pair list\` shows.`)
  return new Error(`No paired device is called ${wanted}. \`rho pair list\` shows them.`)
}
