import type { OpenRhoClient } from "@openrho/client/promise"
import { createResource, For, onCleanup, Show } from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"
import { getRelativeTime } from "@/shell/time"
import { useAgentName } from "../agent-name"
import { Button, Glyph, Line, List, Section } from "../kit"
import { useT } from "../use-t"

/** Settings, "What May It Do": the agents a person said "always" to when they asked to ring, and the way back. */
export function Callers(props: {
  saved: Pick<OpenRhoClient["permission"]["saved"], "list" | "remove">
  /** Calls back when a yes may have been added elsewhere. */
  changes: (again: () => void) => () => void
}) {
  const t = useT()
  const language = useLanguage()
  const name = useAgentName()
  const [all, list] = createResource(() => props.saved.list().catch(() => []))
  const again = () => void list.refetch()
  onCleanup(props.changes(again))
  const callers = () => (all.latest ?? []).filter((item) => item.action === "call")
  const when = (at: number) => getRelativeTime(new Date(at).toISOString(), language.t, language.intl())

  return (
    <Show when={callers().length}>
      <Section label={t("openrho.guard.callers")}>
        <List>
          <For each={callers()}>
            {(item) => (
              <Line
                icon={<Glyph name="handset" />}
                title={name(item.resource)}
                detail={t("openrho.guard.callers.since", { time: when(item.time.created) })}
                end={
                  <Button small onClick={() => void props.saved.remove({ id: item.id }).then(again, again)}>
                    {t("openrho.guard.list.remove")}
                  </Button>
                }
              />
            )}
          </For>
        </List>
      </Section>
    </Show>
  )
}
