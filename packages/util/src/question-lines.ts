/** The questions a person wrote or pasted: one line is one, without the mark a list puts in front of it. */
export const questionLines = (text: string) =>
  text
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*(?:(?:[-*•–]|\d{1,3}[.)])\s+)?(?:\[[ xX]?\]\s+)?/, "").trim())
    .filter(Boolean)
