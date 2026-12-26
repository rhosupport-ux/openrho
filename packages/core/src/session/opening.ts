import { TextBoundary } from "@openrho/util/text-boundary"
import { Option, Schema } from "effect"

const MAX_OPENING = 48

/** The first words of a chat: what it is called for as long as no model has named it. */
export const opening = (text: string) => {
  // Of a file's path only its name says something; an address on the web stays whole.
  const line = text
    .replace(/(?<![\w:/\\.])(?:[A-Za-z]:|~)?[\\/](?:[^\\/\s]+[\\/])+(?=[^\\/\s])/g, "")
    .replace(/\s+/g, " ")
    .trim()
  if (line.length <= MAX_OPENING) return line
  const cut = TextBoundary.head(line, MAX_OPENING)
  const words = cut.slice(0, cut.lastIndexOf(" "))

  return `${(words || cut).replace(/[\s.,;:!?-]+$/, "")}…`
}

const Presentation = Schema.Struct({
  displayText: Schema.String,
  attachments: Schema.optional(Schema.Array(Schema.Struct({ name: Schema.String }))),
})
const decodePresentation = Schema.decodeUnknownOption(Presentation)

/**
 * What the person wrote themselves. The app adds lines to a message for the model, one for each file that goes along,
 * and keeps the person's own words beside them. A message that is only files is told by their names.
 */
export const ownWords = (message: { readonly text: string; readonly metadata?: unknown }) => {
  const shown = Option.getOrUndefined(decodePresentation(message.metadata))
  if (!shown) return message.text
  if (shown.displayText.trim()) return shown.displayText

  return shown.attachments?.map((file) => file.name).join(", ") || message.text
}

const GREETINGS =
  "hi+|hey+|hello+|hiya|howdy|yo|sup|whats up|what is up|how are you|how is it going|hows it going|good (?:morning|afternoon|evening|day)|are you there|you there|anyone there|test|testing|ping|hallo|hi zusammen|moin|servus|gruss gott|grüß gott|guten (?:tag|morgen|abend)|wie gehts|hola|buenas|buenos d[ií]as|buenas (?:tardes|noches)|bonjour|bonsoir|salut|coucou|ciao|buongiorno|buonasera|ol[aá]|oi|bom dia|boa (?:tarde|noite)|hej|hei|namaste|привет|здравствуйте|добрый день|你好|您好|嗨|こんにちは|おはよう|안녕|안녕하세요|مرحبا|السلام عليكم"
const TO_WHOM = "there|rho|openrho|again|everyone|all|friend|buddy|claude|agent"
const SMALL_TALK = new RegExp(`^(?:(?:${GREETINGS}|${TO_WHOM})(?: |$))+$`, "u")

/** A message that only says hello: no name for a chat can be made from it. */
export const isSmallTalk = (text: string) =>
  text.length <= 80 &&
  SMALL_TALK.test(
    text
      .toLowerCase()
      .replace(/['’`]/g, "")
      .replace(/[^\p{L}\p{M}\p{N}]+/gu, " ")
      .trim(),
  )

/** What a chat is called after its first messages: the first that asks for something, or else its greeting. */
export const firstWords = (texts: readonly string[]) =>
  opening(texts.find((text) => text.trim() && !isSmallTalk(text)) ?? texts.find((text) => text.trim()) ?? "")
