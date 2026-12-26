import type { GuardAnswered, GuardGrant } from "@openrho/client/promise"
import { createEffect, createResource, createSignal, For, on, onCleanup, Show, type JSX } from "solid-js"
import { useServerSDK } from "@/runtime/server/client"
import { useData } from "@/runtime/server/current"
import { useLanguage } from "@/runtime/i18n/language"
import { sessionTitle } from "@/session/title"
import { getRelativeTime } from "@/shell/time"
import { useAgentName } from "../agent-name"
import { Callers } from "./callers"
import { Button, Glyph, Line, List, Section, Sheet } from "../kit"
import { useT } from "../use-t"
import { GuardModes, JustGo } from "./choice"
import { useFolders } from "./folder"
import { armed, IDLE_RESET, resetOf, type ResetState } from "./reset"
import { useGuard, useNow } from "./state"
import { GLYPH, lastName, wants } from "./words"
import "@/settings/settings.css"
import "./guard.css"

/** Settings, "What May It Do": the choice for every chat, every standing yes, and every question answered. */
export function GuardSettings(props: { headerAction?: JSX.Element }) {
  const t = useT()
  const language = useLanguage()
  const sdk = useServerSDK()
  const data = useData()
  const name = useAgentName()

  const guard = useGuard(
    () => sdk,
    () => undefined,
  )

  const folders = useFolders(() => sdk)
  const [going, setGoing] = createSignal(false)
  const [reset, setReset] = createSignal<ResetState>(IDLE_RESET)
  const now = useNow()
  const [grants, actions] = createResource(() => sdk.api.guard.grants().catch(() => [] as GuardGrant[]))
  const [asked, questions] = createResource(() => sdk.api.guard.history().catch(() => [] as GuardAnswered[]))
  createEffect(
    on(
      () => sdk,
      (server) =>
        onCleanup(
          server.event.on("guard.updated", () => {
            void actions.refetch()
            void questions.refetch()
          }),
        ),
    ),
  )
  const again = () => {
    void actions.refetch()
    void questions.refetch()
  }
  const newest = () => [...(grants.latest ?? [])].sort((left, right) => right.created - left.created)
  const when = (at: number) => getRelativeTime(new Date(at).toISOString(), language.t, language.intl())

  const where = (grant: GuardGrant) => {
    if (grant.scope === "chat") {
      const title = sessionTitle(grant.sessionID ? data.session.get(grant.sessionID)?.title : undefined)

      return title ? t("openrho.guard.in.chat", { name: title }) : t("openrho.guard.in.aChat")
    }

    if (grant.scope === "folder") return t("openrho.guard.in.folder", { name: lastName(grant.folder ?? "") })

    if (grant.scope === "everywhere")
      return t("openrho.guard.scope.everywhere", { computer: t("openrho.guard.thisComputer") })

    return t(`openrho.guard.in.${grant.scope}`, { name: grant.target ?? "" })
  }

  // Who it stands for and how long: the whole of a standing yes, beside what it allows and where.
  const about = (grant: GuardGrant) => (
    <>
      <span>{t("openrho.guard.list.since", { who: name(grant.agent), time: when(grant.created) })}</span>
      <span aria-hidden="true"> · </span>
      <span>
        {grant.used === undefined
          ? t("openrho.guard.list.unused")
          : t("openrho.guard.list.used", { time: when(grant.used) })}
      </span>
    </>
  )

  const said = (item: GuardAnswered) => {
    if (item.reply === "reject") return t("openrho.guard.no")

    if (item.reply === "once") return t("openrho.guard.once")
    const scope = item.scope ?? "chat"

    return t(scope === "chat" ? "openrho.guard.chat" : `openrho.guard.always.${scope}`)
  }

  const removeAll = () => {
    const next = resetOf(reset(), { at: Date.now() })

    setReset(next.state)

    if (next.run) void sdk.api.guard.revokeAll().then(again, again)
  }

  return (
    <>
      <div class="settings-tab-header">
        <div class="settings-tab-header-row">
          <div class="flex min-w-0 flex-col gap-1">
            <h2 class="settings-tab-title">{t("openrho.guard.tab")}</h2>
            <p class="settings-tab-description">{t("openrho.guard.tab.text")}</p>
          </div>
          <div class="flex items-center gap-2 shrink-0">{props.headerAction}</div>
        </div>
      </div>
      <div class="rb-app settings-tab-body or-guard-settings" data-component="openrho-guard-settings">
        <Show when={guard.state()}>
          {(state) => (
            <Section label={t("openrho.guard.title")}>
              <GuardModes
                mode={state().now.mode}
                onPick={(mode) => (mode === "go" ? setGoing(true) : void guard.choose({ choice: { mode } }))}
              />
              <p class="or-guard-note">{t("openrho.guard.belt")}</p>
              <p class="or-guard-note">{t("openrho.guard.only")}</p>
            </Section>
          )}
        </Show>
        <Show when={going()}>
          <Sheet wide guard title={t("openrho.guard.go.title")} onClose={() => setGoing(false)}>
            <JustGo inChat={false} onGo={(go) => void guard.choose(go).finally(() => setGoing(false))} />
            <Button kind="plain" onClick={() => setGoing(false)}>
              {t("openrho.guard.back")}
            </Button>
          </Sheet>
        </Show>
        <Section
          label={t("openrho.guard.list")}
          more={
            <Show when={newest().length > 1}>
              <Button small onClick={removeAll}>
                {t(armed(reset(), now()) ? "openrho.guard.list.all.again" : "openrho.guard.list.all")}
              </Button>
            </Show>
          }
        >
          <Show when={newest().length} fallback={<p class="or-guard-note">{t("openrho.guard.list.none")}</p>}>
            <List>
              <For each={newest()}>
                {(grant) => (
                  <Line
                    icon={<Glyph name={GLYPH[grant.kind] ?? "check"} />}
                    title={grant.level ? `${grant.target}: ${t(`openrho.guard.far.${grant.level}`)}` : grant.allows}
                    detail={where(grant)}
                    under={<small class="or-guard-note">{about(grant)}</small>}
                    end={
                      <Button small onClick={() => void sdk.api.guard.revoke({ grantID: grant.id }).then(again, again)}>
                        {t("openrho.guard.list.remove")}
                      </Button>
                    }
                  />
                )}
              </For>
            </List>
          </Show>
        </Section>
        <Callers saved={sdk.api.permission.saved} changes={(again) => sdk.event.on("permission.replied", again)} />
        <Section
          label={t("openrho.guard.asked")}
          more={<span class="or-guard-note">{t("openrho.guard.asked.text")}</span>}
        >
          <Show
            when={(asked.latest ?? []).length}
            fallback={<p class="or-guard-note">{t("openrho.guard.asked.none")}</p>}
          >
            <List>
              <For each={asked.latest ?? []}>
                {(item) => (
                  <Line
                    icon={<Glyph name={GLYPH[item.findings[0]?.kind ?? "hidden"] ?? "eye"} />}
                    title={t("openrho.guard.asked.what", {
                      name: name(item.agent),
                      thing: item.findings[0] ? wants(t, item.findings[0]) : t("openrho.guard.asked.private"),
                    })}
                    detail={t("openrho.guard.asked.when", { time: when(item.at), said: said(item) })}
                    bad={item.reply === "reject"}
                  />
                )}
              </For>
            </List>
          </Show>
        </Section>
        <Show when={folders.list().length}>
          <Section label={t("openrho.guard.folders")}>
            <List>
              <For each={folders.list()}>
                {(folder) => (
                  <Line
                    icon={<Glyph name="folder" />}
                    title={lastName(folder.folder)}
                    detail={folder.items.map((item) => item.name).join(", ")}
                    end={
                      <Button
                        small
                        onClick={() => void folders.answer(folder, folder.state !== "yes").catch(() => undefined)}
                      >
                        {t(folder.state === "yes" ? "openrho.guard.folders.stop" : "openrho.guard.folder.yes")}
                      </Button>
                    }
                  />
                )}
              </For>
            </List>
          </Section>
        </Show>
      </div>
    </>
  )
}
