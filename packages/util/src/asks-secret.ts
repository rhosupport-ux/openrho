const secret =
  "pass(?:word|phrase|code)s?|(?:api|secret|private|access|license|licence|ssh|encryption)[ -]?keys?|(?:access|api|auth|bearer|refresh|bot)[ -]?tokens?|client secrets?|credentials?|(?:recovery|backup|verification|one[ -]time|security|sms|2fa|login)[ -]?codes?|(?:recovery|seed) phrase|card number|cvc|cvv|iban"
// These words mean many things. "Your OpenAI key?" ends with it; "what colour should the key be" and "the key idea" go on.
const maybe =
  "(?<!\\b(?:primary|foreign|sort|cache|design|shortcut|arrow) )(?:keys?|tokens?|pin(?: code| number)?)(?=\\s*(?:$|[,:;)]|(?:for|from|here|so|to|in|now|and|or|of|with|please|below)\\b))"
const wants =
  "what(?:['\u2019]s| is| are)|enter|type|paste|give|send|provide|share|tell|supply|need|which is|(?:can|could|may) (?:i|we) (?:have|get|see|use|know)|do you have"
// A question about one, not for one.
const about = /^\s*(?:where|when|why|who|how|should|shall|do(?! you have)|does|did|is|are|was|were|will|would|if)\b/i
const asks = [
  new RegExp(`\\b(?:${wants})\\b.{0,80}?\\b(?:${secret}|${maybe})`, "i"),
  new RegExp(`\\b(?:what|which)\\b.{0,80}?\\b(?:${secret})\\b`, "i"),
]
const bare = new RegExp(`(?:\\byour\\b.{0,60}?|^\\W*(?:[\\w'-]+ ){0,3}?)\\b(?:${secret}|${maybe})(?![\\w-])`, "i")

/**
 * Whether a question wants something nobody may keep: a password, a key, a code. Such an answer belongs in the masked
 * card in its chat, never on a list that other devices read. "Where should the API key live?" is an ordinary question.
 * It goes by the words, and rather sends one too many to its chat than keeps one it should not.
 */
export const asksSecret = (words: string) =>
  words
    .split(/[.?!]+(?=\s|$)|\n/)
    .some((sentence) => asks.some((ask) => ask.test(sentence)) || (!about.test(sentence) && bare.test(sentence)))
