/** What the model feedback list takes in one note. */
export const NOTE_LIMIT = 2000

/** The words that go with Send. The answer's text is there only when the person ticked it. */
export function noteText(input: { reason: string; answer?: string }) {
  return [input.reason.trim(), input.answer ? `The answer:\n${input.answer}` : undefined].filter(Boolean).join("\n\n")
}
