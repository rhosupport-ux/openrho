import { useLanguage } from "@/runtime/i18n/language"

type Key = Parameters<ReturnType<typeof useLanguage>["t"]>[0]

export type T = ((key: string, params?: Record<string, string | number>) => string) & {
  count: (key: string, count: number, params?: Record<string, string | number>) => string
}

/** The language's `t` for the openrho.* keys, with `count` for "1 chat", "2 chats". */
export function useT(): T {
  const language = useLanguage()
  // SAFETY: every key passed here is an openrho.* key in en.ts, and the language shows a missing key as itself.
  const t = (key: string, params?: Record<string, string | number>) => language.t(key as Key, params)

  // The key's .one or .other form, by the language's plural rules.
  const count = (key: string, value: number, params?: Record<string, string | number>) =>
    t(`${key}.${new Intl.PluralRules(language.intl()).select(value) === "one" ? "one" : "other"}`, {
      ...params,
      count: value,
    })

  return Object.assign(t, { count })
}
