/** Asks again until there is an answer: started with the computer, the orb can be up before any engine is. */
export async function until<T>(ask: () => Promise<T | undefined>, every: number): Promise<T> {
  for (;;) {
    const answer = await ask().catch((error: unknown) => void console.error("engine", error))
    if (answer !== undefined) return answer
    await new Promise((next) => setTimeout(next, every))
  }
}
