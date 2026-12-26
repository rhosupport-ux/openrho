const EVERY_MS = 3_000

const FOR_MS = 30 * 60_000

/**
 * Waits for a payment made outside the app: asks what the account holds until it is more than it was, and answers with
 * it. A read that fails is asked again; after half an hour, or when another payment takes over, it gives up.
 */
export async function watchPayment(input: {
  read: () => Promise<number>
  before: number
  signal?: AbortSignal
}) {
  const end = Date.now() + FOR_MS

  while (!input.signal?.aborted && Date.now() < end) {
    await new Promise((done) => setTimeout(done, EVERY_MS))
    const value = await input.read().catch(() => undefined)

    if (value !== undefined && value > input.before) return value
  }

  return undefined
}
