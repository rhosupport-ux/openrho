import type { SessionMessageUser } from "@openrho/client/promise"
import { createContext, createMemo, createSignal, For, Show, useContext } from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"
import { cardName, usedSkills } from "./model"
import "./used.css"

/** Opens one skill on the Skills page. Absent where the page cannot show, as in a phone-width window. */
export const OpenSkill = createContext<() => ((id: string) => void) | undefined>(() => undefined)

/** Under what the person said: the skills the app chose for it, which is how people learn what they have. */
export function UsedSkills(props: { message: SessionMessageUser }) {
  const { t } = useLanguage()
  const open = useContext(OpenSkill)
  const [all, setAll] = createSignal(false)
  const used = createMemo(() => usedSkills(props.message.metadata))
  const shown = () => (all() || used().length < 4 ? used() : used().slice(0, 2))
  const name = (id: string) => cardName(id, props.message.skills?.find((skill) => String(skill.id) === id)?.name ?? id)

  return (
    <Show when={used().length > 0}>
      <div class="used-skills" data-component="used-skills">
        <span>{t("openrho.skills.using")}</span>
        <For each={shown()}>
          {(item) => (
            <Show when={open()} fallback={<b>{name(item.id)}</b>}>
              {(show) => (
                <button type="button" onClick={() => show()(item.id)}>
                  {name(item.id)}
                </button>
              )}
            </Show>
          )}
        </For>
        <Show when={shown().length < used().length}>
          <button type="button" aria-expanded="false" onClick={() => setAll(true)}>
            {t("openrho.skills.using.more", { count: used().length - shown().length })}
          </button>
        </Show>
      </div>
    </Show>
  )
}
