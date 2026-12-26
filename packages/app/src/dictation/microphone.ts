/** Why no sound came: this computer has no microphone at all, or it did not let us use it. */
export type MicrophoneFailure = "microphone" | "noMicrophone"

/** The browser's own word for no such device. Anything else is about being allowed, or about another program. */
export function microphoneFailure(error: Error | undefined): MicrophoneFailure {
  const cause = error?.cause instanceof Error ? error.cause : error

  return cause?.name === "NotFoundError" ? "noMicrophone" : "microphone"
}

/** The sentence for it, as a key in en.ts; undefined when the reason is something else. */
export function microphoneWords(reason: string | undefined) {
  if (reason === "microphone") return "dictation.microphone"

  return reason === "noMicrophone" ? "dictation.noMicrophone" : undefined
}

/** The reason as the person reads it: our sentence for a microphone, or the words the ear gave. */
export function microphoneReason(
  reason: string | undefined,
  t: (key: NonNullable<ReturnType<typeof microphoneWords>>) => string,
) {
  const words = microphoneWords(reason)

  return words ? t(words) : reason
}
