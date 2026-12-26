import type { ExperimentalSkillLookOutput } from "@openrho/client/promise"
import { createMemo, createSignal, For, Show } from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"
import { wants } from "../guard/words"
import { useT } from "../use-t"
import { together, type Found } from "./check"

const FIRST = 6

const NAMES = 5

/** What would run, what it reads and where it sends, before a skill is added. It never says that one is harmless. */
export function Checked(props: { skills: ExperimentalSkillLookOutput["skills"] }) {
  const t = useT()
  const language = useLanguage()
  const [all, setAll] = createSignal(false)
  const said = createMemo(() => together(props.skills))

  const names = (list: readonly string[]) =>
    new Intl.ListFormat(language.intl(), { type: "conjunction" }).format([
      ...list.slice(0, NAMES),
      ...(list.length > NAMES ? [t("openrho.skills.using.more", { count: list.length - NAMES })] : []),
    ])

  const thing = (item: Found) => {
    if (item.kind === "tells") return t(`openrho.skills.check.${item.say}`)

    if (item.kind === "delete" && item.say !== "delete.work" && !item.target) return t("openrho.skills.check.delete")

    // SAFETY: every other finding is the guard's own, whose kinds these are.
    return wants(t, item as Parameters<typeof wants>[1])
  }

  return (
    <section class="or-checked" aria-label={t("openrho.skills.check.title")}>
      <b>{t("openrho.skills.check.title")}</b>
      <Show when={said().finds.length > 0}>
        <p>{t("openrho.skills.check.may")}</p>
        <ul>
          <For each={all() ? said().finds : said().finds.slice(0, FIRST)}>
            {(item) => <li>{t("openrho.skills.check.where", { thing: thing(item), file: names(item.files) })}</li>}
          </For>
        </ul>
        <Show when={!all() && said().finds.length > FIRST}>
          <button type="button" class="or-guard-more" onClick={() => setAll(true)}>
            {t("openrho.skills.check.all", { count: said().finds.length })}
          </button>
        </Show>
      </Show>
      <Show when={said().whole && said().finds.length === 0}>
        <p>{t("openrho.skills.check.none")}</p>
      </Show>
      <Show when={said().programs.length > 0}>
        <p>{t.count("openrho.skills.check.programs", said().programs.length, { names: names(said().programs) })}</p>
      </Show>
      <Show when={said().reaches.length > 0}>
        <p>{t("openrho.skills.check.reaches", { names: names(said().reaches) })}</p>
      </Show>
      <Show when={said().blind}>
        <p>{t("openrho.skills.check.blind")}</p>
      </Show>
      <Show when={said().links.length > 0}>
        <p>{t("openrho.skills.check.links", { names: names(said().links) })}</p>
      </Show>
      <Show when={said().unread.length > 0}>
        <p>{t.count("openrho.skills.check.unread", said().unread.length, { names: names(said().unread) })}</p>
      </Show>
      <p>{t(said().whole ? "openrho.skills.check.end" : "openrho.skills.check.not")}</p>
    </section>
  )
}
