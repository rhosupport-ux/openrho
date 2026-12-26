import { useSearchParams } from "@solidjs/router"
import { createEffect, createSignal, For, on, Show } from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"
import { useServerSDK } from "@/runtime/server/client"
import { useData } from "@/runtime/server/current"
import { useSessionLayout } from "@/session/session-layout"
import { showToast } from "@/shell/notifications/toast"
import { useTabs, type DraftTab } from "@/shell/tabs/tabs"
import { useWorkspaceLocation } from "@/workspaces/location"
import { PopLabel, PopPill, PopRow } from "./box/pop"
import { about, costOf, turned, type ChatConnectors } from "./chat-connectors-model"
import { goTo } from "./go"
import { Glyph } from "./kit"
import { Logo } from "./logo"
import { connectorName } from "./market/yours"
import { useT } from "./use-t"

/**
 * The connectors of this chat. All are off in a new one, for what is on is sent along with every answer: one tap turns
 * one on, for this chat only. Code has them all and shows no such pill.
 */
export function ConnectorsPill(props: {
  working: boolean
  /** The month's free amount pays, so what a connector adds is taken from it. */
  month?: boolean
  onClose: () => void
}) {
  const t = useT()
  const language = useLanguage()
  const layout = useSessionLayout()
  const place = useWorkspaceLocation()
  const tabs = useTabs()
  const data = useData()
  const [search] = useSearchParams<{ draftId?: string }>()
  const api = useServerSDK().api.experimental.mcp.chat
  const [chat, setChat] = createSignal<ChatConnectors>()
  const session = () => layout.params.id
  const location = () => ({ directory: place().directory })

  const draft = () => tabs.store.find((tab): tab is DraftTab => tab.type === "draft" && tab.draftID === search.draftId)

  // A chat nothing was sent in yet has no session: its choices wait in the draft.
  const shown = (): ChatConnectors | undefined => {
    const now = chat()

    if (!now || session()) return now

    return (draft()?.connectors ?? []).reduce((list, server) => turned(list, server, true), now)
  }

  const read = () => {
    const sessionID = session()

    return api.list({ sessionID, location: location() }).then(
      (answer) => {
        if (sessionID === session()) setChat(answer.data)
      },
      () => undefined,
    )
  }

  // A connector takes a moment to connect after the start, and one can be added while the chat is open.
  const known = () =>
    (data.location.mcp.server.list({ directory: place().directory }) ?? [])
      .map((item) => `${item.name} ${item.status.status}`)
      .join()

  // Around each answer too: Rho may have asked for one, and got a yes.
  createEffect(on([session, () => place().directory, () => props.working, known], () => void read()))

  const turn = async (server: string, wanted: boolean) => {
    const sessionID = session()
    const before = chat()

    if (!before) return

    if (!sessionID) {
      const rest = (draft()?.connectors ?? []).filter((item) => item !== server)

      if (search.draftId) tabs.updateDraft(search.draftId, { connectors: wanted ? [...rest, server] : rest })

      return
    }

    setChat(turned(before, server, wanted))
    await api.set({ sessionID, server, on: wanted, location: location() }).catch(() => {
      showToast({ variant: "error", title: t("openrho.chatConnectors.failed") })

      return read()
    })
  }

  const count = () => shown()?.connectors.filter((item) => item.on && item.connected).length ?? 0
  const number = (tokens: number) => new Intl.NumberFormat(language.intl()).format(about(tokens))

  const words = () => (count() ? t.count("openrho.chatConnectors.count", count()) : t("openrho.chatConnectors.none"))

  return (
    <PopPill
      name="connectors"
      width={380}
      label={words()}
      onClose={props.onClose}
      onOpen={() => void read()}
      pill={
        <>
          <Glyph name="plug" small />
          <span class="or-pill-agent">{words()}</span>
          <Glyph name="down" small />
        </>
      }
      menu={(close) => (
        <>
          <PopLabel>{t("openrho.chatConnectors.title")}</PopLabel>
          <For each={shown()?.connectors}>
            {(item) => (
              <button
                type="button"
                class="rb-li"
                role="menuitemcheckbox"
                aria-checked={item.on && item.connected}
                onClick={() => {
                  if (item.connected) return void turn(item.server, !item.on)
                  close()
                  goTo("connectors")
                }}
              >
                <Logo name={connectorName(item.server, undefined, { title: item.name })} />
                <span class="rb-grow">
                  <b class="rb-ell">{connectorName(item.server, undefined, { title: item.name })}</b>
                  <small class="rb-ell">
                    {item.connected
                      ? t(props.month ? "openrho.chatConnectors.each.month" : "openrho.chatConnectors.each", { tokens: number(item.tokens) })
                      : t("openrho.chatConnectors.notReady")}
                  </small>
                </span>
                <span class="or-end">
                  <Show when={item.connected} fallback={<Glyph name="right" small />}>
                    <span class="rb-toggle" classList={{ "rb-on": item.on }} aria-hidden="true" />
                  </Show>
                </span>
              </button>
            )}
          </For>
          <Show when={shown()}>
            {(now) => (
              <p class="rb-note or-pop-note" role="status">
                {!now().connectors.length
                  ? t("openrho.chatConnectors.empty")
                  : costOf(now())
                    ? t(props.month ? "openrho.chatConnectors.cost.month" : "openrho.chatConnectors.cost", { tokens: number(costOf(now())) })
                    : t(props.month ? "openrho.chatConnectors.free.month" : "openrho.chatConnectors.free")}
              </p>
            )}
          </Show>
          <hr />
          <PopRow
            icon={<Glyph name="plus" />}
            title={t("openrho.chatConnectors.more")}
            onPick={() => {
              close()
              goTo("connectors")
            }}
          />
        </>
      )}
    />
  )
}
