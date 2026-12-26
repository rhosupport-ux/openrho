import type { PullSign } from "./pushed"

/** The words a row shows, as `language.t` gives them. */
export type RowWords = (key: string, values?: Record<string, string | number>) => string

/** The one sign a row shows: `sign` picks its mark, `number` its accessible sentence. */
export type ChatRowSign = { readonly sign: PullSign; readonly number?: number }

export type ChatRowFields = {
  /** The folder it runs in, only when that is not the one of the chat that opened it. */
  readonly elsewhere?: string
  /** The model the chat answers with. */
  readonly model?: string
  /** The computer, only when it is not this one. */
  readonly computer?: string
  /** The chat that opened this one. */
  readonly startedBy?: string
  /** The program that started this one, in the person's hands. */
  readonly startedIn?: string
  /** The one sign of its branch or pull request. */
  readonly sign?: ChatRowSign
}

export type ChatRowLine = {
  /** Everything before the sign, in order: started by or in, the model, the computer. */
  readonly text: string
  /** The sign, last: its mark and its one word. */
  readonly sign?: { readonly sign: PullSign; readonly number?: number; readonly words: string }
}

// Hues (OKLCH) far enough apart to tell as small dots. Violet and amber are left out: they say "at work" and
// "needs you" in the same row.
const HUES = [15, 125, 165, 215, 255, 335] as const

/**
 * A chat's own quiet color: one of the hues, lighter or deeper. Made from its id alone, so it is the same in every
 * place and after a restart.
 */
export const chatColor = (id: string) => {
  const sum = Array.from(id).reduce((sum, letter) => (sum * 31 + letter.charCodeAt(0)) >>> 0, 7)

  return { hue: HUES[sum % HUES.length]!, deep: Math.floor(sum / HUES.length) % 2 === 1 }
}

/**
 * The small line under a chat's title: who or what started it, where it runs when that is somewhere else, the model, the
 * computer when it is another, then one git sign.
 * The sign stands last and once; the mark beside its word is drawn from `sign`.
 */
export function chatRowLine(fields: ChatRowFields, t: RowWords): ChatRowLine {
  const about = [
    fields.startedIn && t("openrho.chat.startedIn", { name: fields.startedIn }),
    fields.elsewhere && t("openrho.chat.in", { folder: fields.elsewhere }),
    fields.model,
    fields.computer,
  ]
    .filter(Boolean)
    .join(", ")

  const text = fields.startedBy
    ? about
      ? t("openrho.chat.startedBy", { name: fields.startedBy, about })
      : t("openrho.chat.startedBy.alone", { name: fields.startedBy })
    : about

  return {
    text,
    sign: fields.sign && {
      sign: fields.sign.sign,
      number: fields.sign.number,
      words: t(`openrho.row.sign.${fields.sign.sign}`),
    },
  }
}
