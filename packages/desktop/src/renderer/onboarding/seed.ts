/**
 * Adds the first project and reads its lists ahead of the first chat. The lists only save the chat a moment: it loads
 * them again by itself, with retries, so an engine that is restarting just then must not end the start.
 */
export async function seedProject<Added>(input: {
  readonly add: () => Promise<Added>
  readonly lists: ReadonlyArray<() => Promise<void>>
}) {
  await Promise.all([input.add(), ...input.lists.map((read) => read().catch(() => undefined))])
}

/**
 * The first folder decides whether the app opens on a chat, and first launch adds it only once. An engine that is being
 * replaced just then (a slow computer) is asked again until it answers; any other failure is `add`'s to report.
 */
export async function addFirstFolder<Added>(input: {
  readonly register: () => Promise<Added>
  readonly add: () => Promise<Added>
  readonly retryable: (error: Error) => boolean
  readonly wait: () => Promise<void>
}): Promise<Added> {
  for (;;) {
    try {
      return await input.register()
    } catch (error) {
      if (!(error instanceof Error) || !input.retryable(error)) return input.add()
      await input.wait()
    }
  }
}
