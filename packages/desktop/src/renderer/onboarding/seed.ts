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
