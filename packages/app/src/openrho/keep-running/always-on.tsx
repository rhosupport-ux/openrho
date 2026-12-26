import { createResource, For, Match, Show, Switch, type JSX } from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"
import { useGlobal } from "@/runtime/server/runtime"
import { sessionTitle } from "@/session/title"
import machines from "../../../vendor/rhobear-design/parts/place-signs/rb-sign-machines.svg"
import rho from "../../../vendor/rhobear-design/parts/place-signs/rb-sign-agents.svg"
import { onAccountChange } from "../account"
import { arrived } from "../arrived"
import { Button, Failed, Glyph, Hero, Lead, Line, List, Loading, Page, Picture, Section, Tag } from "../kit"
import type { MarketPanel } from "../panel-model"
import { SignedOut } from "../shared"
import { useT } from "../use-t"
import { placeOf, type KeepServer } from "./model"
import { useKeepSheet } from "./sheet"
import { useMoves } from "./use"
import { paidWords } from "./words"

const TONES = { ready: "green", offline: "amber", old: "amber" } as const

/** Marketplace > Always-On, beside Servers: the person's always-on servers and the chats that work there. */
export function AlwaysOnPlace(props: { header: JSX.Element; navigate: (panel: MarketPanel) => void }) {
  const t = useT()
  const language = useLanguage()
  const global = useGlobal()
  const moves = useMoves()
  const open = useKeepSheet()
  const [servers, actions] = createResource(moves.api, (keep) => keep.servers())
  onAccountChange(() => void actions.refetch())
  const title = (sessionID: string) => {
    const own = moves.own()
    const session = own && global.serverCtx(own)?.data.session.get(sessionID)

    return (session && sessionTitle(session.title)) || t("openrho.untitled")
  }

  const all = () => arrived(servers) ?? []
  const away = () => moves.moves().filter((moved) => placeOf(moved) !== "here")
  /** A chat whose server left the account is named too: it can still be run here. */
  const stray = () => away().filter((moved) => !all().some((server) => server.id === moved.machine.id))

  const Chats = (local: { of: ReturnType<typeof away> }) => (
    <For each={local.of}>
      {(moved) => (
        <Line
          icon={<Glyph name="chat" />}
          title={title(moved.sessionID)}
          detail={t(`openrho.keep.${placeOf(moved)}`, { name: moved.machine.name })}
          onOpen={() => open({ sessionID: moved.sessionID, title: title(moved.sessionID) })}
        />
      )}
    </For>
  )

  const Server = (local: { server: KeepServer }) => (
    <List label={local.server.name}>
      <Line
        icon={<Picture src={machines} />}
        title={local.server.name}
        detail={paidWords(local.server, t, language.intl())}
        end={<Tag tone={TONES[local.server.state]}>{t(`openrho.keep.state.${local.server.state}`)}</Tag>}
      />
      <Chats of={away().filter((moved) => moved.machine.id === local.server.id)} />
    </List>
  )

  return (
    <Page wide>
      {props.header}
      <Switch>
        <Match when={servers.error}>
          <Failed text={t("openrho.keep.servers.failed")} onRetry={() => void actions.refetch()} />
        </Match>
        <Match when={servers.state === "ready" && servers.latest === null}>
          <Lead>{t("openrho.keep.lead")}</Lead>
          <SignedOut text={t("openrho.keep.signedOut")} />
        </Match>
        <Match when={arrived(servers) && !all().length}>
          <Hero icon={machines} title={t("openrho.keep.hero")} text={t("openrho.keep.lead")}>
            <Button kind="primary" onClick={() => props.navigate("servers")}>
              {t("openrho.keep.choose")}
            </Button>
          </Hero>
        </Match>
        <Match when={all().length}>
          <Lead>{t("openrho.keep.lead")}</Lead>
          <Section label={t("openrho.keep.yours")}>
            <For each={all()}>{(server) => <Server server={server} />}</For>
          </Section>
          <div class="or-row">
            <Button onClick={() => props.navigate("servers")}>{t("openrho.servers.see")}</Button>
          </div>
        </Match>
        <Match when={true}>
          <Loading rows={3} />
        </Match>
      </Switch>
      <Show when={arrived(servers) && stray().length}>
        <Section label={t("openrho.keep.elsewhere")}>
          <List label={t("openrho.keep.elsewhere")}>
            <Chats of={stray()} />
          </List>
        </Section>
      </Show>
      <Section label={t("openrho.keep.agents")}>
        <List label={t("openrho.keep.agents")}>
          <Line
            icon={<Picture src={rho} />}
            title="OpenRho"
            detail={t("openrho.keep.agents.openrho")}
            end={<Tag tone="green">{t("openrho.keep.agents.installed")}</Tag>}
          />
          <For each={["Hermes", "OpenClaw"]}>
            {(name) => (
              <Line
                icon={<Glyph name="lock" />}
                title={name}
                detail={t("openrho.keep.agents.soon", { name })}
                end={<Tag>{t("openrho.market.comingSoon")}</Tag>}
              />
            )}
          </For>
        </List>
      </Section>
    </Page>
  )
}
