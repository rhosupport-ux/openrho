/**
 * Speech made faster or slower at the same pitch, piece by piece as it arrives: short overlapping slices are laid closer
 * together (or further apart), each one shifted a few milliseconds to where its wave fits the one before (WSOLA).
 */
export function createStretch(rate: number, sampleRate: number) {
  const hop = Math.round(sampleRate * 0.015)
  const slice = hop * 2
  const seek = Math.round(sampleRate * 0.008)
  const fade = Float32Array.from({ length: hop }, (_, index) => 0.5 - 0.5 * Math.cos((Math.PI * (index + 0.5)) / hop))

  let input = new Float32Array(0)
  // Where the next slice is taken, and where the last one was: its second half is what the next must continue.
  let at = 0
  let before: number | undefined

  const fits = (from: number) => {
    if (before === undefined) return from
    let best = from
    let most = Number.NEGATIVE_INFINITY

    // Every third sample tells enough, at a third of the work.
    for (let start = Math.max(0, from - seek); start <= from + seek; start += 2) {
      let sum = 0

      for (let index = 0; index < hop; index += 3) sum += input[start + index]! * input[before + hop + index]!

      if (sum > most) {
        most = sum
        best = start
      }
    }

    return best
  }

  const run = () => {
    const out: Float32Array[] = []

    while (Math.round(at) + seek + slice <= input.length) {
      const start = fits(Math.round(at))
      const piece = new Float32Array(hop)

      for (let index = 0; index < hop; index++) {
        const old = before === undefined ? 0 : input[before + hop + index]! * (1 - fade[index]!)
        piece[index] = before === undefined ? input[start + index]! : old + input[start + index]! * fade[index]!
      }

      out.push(piece)
      before = start
      at += hop * rate
    }

    const spent = Math.max(0, Math.min(before ?? 0, Math.round(at) - seek))

    if (spent) {
      input = input.slice(spent)
      at -= spent
      before = before === undefined ? undefined : before - spent
    }

    return joined(out)
  }

  return {
    push(samples: Float32Array) {
      input = joined([input, samples])

      return run()
    },
    /** What was still held back, once nothing more comes. */
    end() {
      input = joined([input, new Float32Array(seek + slice)])

      return run()
    },
  }
}

function joined(parts: readonly Float32Array[]) {
  const all = new Float32Array(parts.reduce((sum, part) => sum + part.length, 0))
  let at = 0

  for (const part of parts) {
    all.set(part, at)
    at += part.length
  }

  return all
}
