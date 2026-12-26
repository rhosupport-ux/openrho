/** The phones and browsers paired with the local server; `older` stands for all that paired before each had its own. */
export type PairedDevices = {
  readonly devices: readonly {
    readonly id: string
    readonly name: string
    readonly time: { readonly paired: number; readonly used?: number }
  }[]
  readonly older?: { readonly used?: number }
}

export type DevicesClient = {
  paired(options: { signal: AbortSignal }): Promise<PairedDevices>
  unpair(input: { deviceID: string }, options: { signal: AbortSignal }): Promise<void>
}

/** The ID that removes everything `older` stands for. */
export const OLDER = "older"

/** "3 minutes ago", or the date once it is over a week. */
export function timeText(time: number, now: number, locale: string) {
  const minutes = Math.max(0, Math.floor((now - time) / 60_000))
  const relative = new Intl.RelativeTimeFormat(locale, { numeric: "auto" })

  if (minutes < 60) return relative.format(-minutes, "minute")

  if (minutes < 24 * 60) return relative.format(-Math.floor(minutes / 60), "hour")

  if (minutes < 7 * 24 * 60) return relative.format(-Math.floor(minutes / (24 * 60)), "day")

  return new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(time)
}

/**
 * Takes one device off the server. With `password`, every other one goes too before the password changes: removing them
 * by name is what stops their notifications. Running it again after a failure goes on where it stopped.
 */
export async function removeDevice(input: {
  readonly client: DevicesClient
  readonly deviceID: string
  /** Gives the server a new password; absent to keep it. */
  readonly password?: () => Promise<void>
  readonly signal: AbortSignal
}) {
  const options = { signal: input.signal }

  await input.client.unpair({ deviceID: input.deviceID }, options)

  if (!input.password) return

  const { devices } = await input.client.paired(options)

  for (const deviceID of [...devices.map((device) => device.id), OLDER])
    await input.client.unpair({ deviceID }, options)

  await input.password()
}
