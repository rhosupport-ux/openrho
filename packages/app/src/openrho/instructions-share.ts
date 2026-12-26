/** Characters in a token of ordinary English; a rough measure, which is why the sentence says "about". */
const PER_TOKEN = 4

/** From this share on a small model starts to lose the question under the instructions. */
const TOO_MUCH = 0.3

/** How much of what a model can hold the instruction files take, in whole percent; nothing while that is fine. */
export function instructionsShare(length: number | undefined, context: number | undefined) {
  if (!length || !context) return undefined
  const share = length / PER_TOKEN / context

  return share < TOO_MUCH ? undefined : Math.min(100, Math.round(share * 100))
}
