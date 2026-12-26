import type { SessionMetadata } from "@openrho/client/promise"
import { createEffect, createMemo, createSignal, createUniqueId, For, Show } from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import { formatServerError } from "@/runtime/server/errors"
import { sessionTitle } from "@/session/title"
import { showToast } from "@/shell/notifications/toast"
import type { InboxEntry } from "@/shell/titlebar/inbox-model"
import type { OpenRhoInbox } from "../frame"
import { OpenRhoChatState } from "../chat-state"
import { Button, Glyph, Page, Tag } from "../kit"
import { useT } from "../use-t"
import { OwnWords } from "./box"
import { START, transition, type PageEffect, type PageEvent, type PageState } from "./machine"
import { CardMedia, readCardFile, type ReadCardFile } from "./media"
import { cards, chatsOf, ordered, withCard, withoutCard, type FoundCard } from "./model"
import "./for-you.css"

/** Cards put off for this window: closing the page and opening it again keeps their order. */
const [putOff, setPutOff] = createSignal<readonly string[]>([])

/**
 * The desktop's For You: one card at a time, the chat's own state, and an answer that is one ordinary message to that
 * chat. The cards are read from the chats the window already lists; nothing here asks a server for them.
 */
export function ForYouPlace(props: { inbox: OpenRhoInbox; close: () => void; readFile?: ReadCardFile }) {
  const t = useT()
  const language = useLanguage()
  const read = props.readFile ?? readCardFile
  const [state, setState] = createSignal<PageState>({ ...START, later: putOff() })
  const [focusKey, setFocusKey] = createSignal<string>()
  /** The front of the queue when a failure landed: a card that comes in front of it takes the page. */
  const [failureFront, setFailureFront] = createSignal<string>()

  const found = createMemo(() =>
    ordered(
      cards(chatsOf(props.inbox.entries())).filter((item) => !state().taken.includes(item.key)),
      state().later,
    ),
  )

  // While a card is being sent or taken it keeps the page, so a card that arrives meanwhile does not take its place.
  // A failure keeps it too, so the problem is read on the card it is about and never on another.
  const current = () => {
    const page = state()

    if (page.phase === "reading") return found()[0]

    const held = found().find((item) => item.key === page.key)

    if (!held) return found()[0]

    // A failure holds the page against the cards already queued, but a card that comes in front of it takes the page:
    // the problem stays on its own card and shows again when that card comes back.
    if (page.phase === "failed" && found()[0]?.key !== failureFront()) return found()[0]

    return held
  }

  const entryOf = (item: FoundCard | undefined) =>
    item ? props.inbox.entries().find((entry) => entry.session.id === item.chat.id) : undefined

  const entryOfKey = (key: string) => {
    const chat = key.split("\u0000")[0]

    return props.inbox.entries().find((entry) => entry.session.id === chat)
  }

  const nextKey = (key: string) => found().find((item) => item.key !== key)?.key

  const dispatch = (event: PageEvent) => {
    const previous = state()
    const step = transition(previous, event)

    if (step.state !== previous) {
      // Read the queue before the phase changes, so the page never shows the front card for a moment.
      if (step.state.phase === "failed" && previous.phase !== "failed") setFailureFront(found()[0]?.key)
      setState(step.state)

      if (step.state.later !== previous.later) setPutOff(step.state.later)
    }

    step.effects.forEach((effect) => void run(effect))
  }

  const run = async (effect: PageEffect) => {
    if (effect.type === "send") return send(effect.key, effect.words)

    if (effect.type === "clear") return clear(effect.key)

    return restore(effect.key, effect.metadata)
  }

  const send = async (key: string, words: string) => {
    const item = found().find((value) => value.key === key)
    const entry = entryOf(item)

    if (!item || !entry) return dispatch({ type: "send.failed", key, reason: t("openrho.forYou.chat.gone") })

    try {
      await entry.ctx.sdk.api.session.prompt({ sessionID: entry.session.id, text: words })
      setFocusKey(nextKey(key))
      // The card may already be gone: the chat took it down before the answer came back. The result names its card, so
      // the machine takes it only for that one and the next card does not stay in a sending phase because of it.
      dispatch({ type: "answered", key })
    } catch (error) {
      dispatch({ type: "send.failed", key, reason: formatServerError(error, language.t) })
    }
  }

  const clear = async (key: string) => {
    const entry = entryOfKey(key)
    const item = found().find((value) => value.key === key)

    if (!entry || !item) return dispatch({ type: "clear.failed", key, reason: t("openrho.forYou.chat.gone") })
    // Read again: another key may have changed while the card was on screen.
    const saved = { ...(entry.ctx.data.session.get(entry.session.id)?.metadata ?? entry.session.metadata) }

    try {
      await entry.ctx.sdk.api.session.update({
        sessionID: entry.session.id,
        metadata: withoutCard(saved, item.card.id),
      })
      setFocusKey(nextKey(key))
      dispatch({ type: "cleared", key, metadata: saved })
      showToast({
        title: t("openrho.forYou.done.toast"),
        actions: [{ label: t("openrho.forYou.undo"), onClick: () => dispatch({ type: "undo", key }) }],
      })
    } catch (error) {
      // The machine takes the failure only for the card it is clearing; another card never takes it as done.
      dispatch({ type: "clear.failed", key, reason: formatServerError(error, language.t) })
    }
  }

  const restore = async (key: string, metadata: SessionMetadata) => {
    const entry = entryOfKey(key)

    if (!entry) return dispatch({ type: "restore.failed", key })

    // Read the record as it is now. The live store holds only the chats that are open, so a chat that was never
    // opened keeps its card in the inbox's own list. A card the chat put up since stays; only the card key comes back.
    const current = entry.ctx.data.session.get(entry.session.id)?.metadata ?? entry.session.metadata
    const write = withCard(current, metadata)

    if (!write) return dispatch({ type: "restored", key })

    try {
      await entry.ctx.sdk.api.session.update({ sessionID: entry.session.id, metadata: write })
      dispatch({ type: "restored", key })
    } catch (error) {
      dispatch({ type: "restore.failed", key })
      showToast({
        variant: "error",
        title: t("openrho.forYou.restore.failed"),
        description: formatServerError(error, language.t),
      })
    }
  }

  const later = (key: string) => {
    const previous = state()

    dispatch({ type: "later", key })

    // A card that is being sent or taken stays where it is, so the toast says only what really happened.
    if (state() === previous) return
    setFocusKey(nextKey(key))
    showToast({
      title: t("openrho.forYou.later.toast"),
      actions: [{ label: t("openrho.forYou.undo"), onClick: () => dispatch({ type: "undo", key }) }],
    })
  }

  const open = (item: FoundCard) => {
    const entry = entryOf(item)

    if (!entry) return
    props.inbox.open(entry)
    props.close()
  }

  return (
    <Page>
      <Show
        when={current()?.key}
        keyed
        fallback={
          <>
            <p class="or-lead">{t("openrho.forYou.empty")}</p>
            <p class="or-lead">{t("openrho.forYou.empty.text")}</p>
          </>
        }
      >
        {(key) => {
          const item = () => found().find((value) => value.key === key)

          return (
            <Show when={item()}>
              {(card) => (
                <>
                  <p class="rb-label openrho-for-you-left">{t.count("openrho.forYou.left", found().length)}</p>
                  <CardView
                    item={card()}
                    entry={entryOf(card())}
                    state={state()}
                    focus={focusKey() === key}
                    read={read}
                    onOpen={() => open(card())}
                    onAnswer={(words) => dispatch({ type: "answer", key, words })}
                    onLater={() => later(key)}
                    onDone={() => dispatch({ type: "done", key })}
                  />
                </>
              )}
            </Show>
          )
        }}
      </Show>
    </Page>
  )
}

function CardView(props: {
  item: FoundCard
  entry: InboxEntry | undefined
  state: PageState
  focus: boolean
  read: ReadCardFile
  onOpen: () => void
  onAnswer: (words: string) => void
  onLater: () => void
  onDone: () => void
}) {
  const t = useT()
  const platform = usePlatform()
  const titleID = createUniqueId()
  let article: HTMLElement | undefined

  const card = () => props.item.card
  const asks = () => card().asks
  const busy = () => props.state.phase === "sending" || props.state.phase === "clearing"

  const problem = () => {
    if (props.state.phase !== "failed" || props.state.key !== props.item.key) return undefined

    return {
      key: props.state.failure === "clear" ? "openrho.forYou.done.failed" : "openrho.forYou.answer.failed",
      reason: props.state.reason ?? "",
    }
  }

  const chat = () =>
    props.entry ? sessionTitle(props.entry.session.title) || t("openrho.untitled") : t("openrho.untitled")

  const host = () => {
    const page = card().page

    if (!page) return ""

    try {
      return new URL(page).host
    } catch {
      return page
    }
  }

  // A card that arrives after an answer takes the caret, so a reader goes on with the next one. It may already be
  // mounted when the answer comes back, so the focus is followed, not only taken on mount.
  createEffect(() => {
    if (props.focus) article?.focus()
  })

  return (
    <article
      ref={article}
      tabindex="-1"
      class="or-card openrho-for-you-card"
      data-asks={asks() ? "" : undefined}
      aria-labelledby={titleID}
    >
      <header class="openrho-for-you-head">
        <button type="button" class="openrho-for-you-chat" onClick={() => props.onOpen()}>
          <Glyph name="chat" small />
          <span>{chat()}</span>
        </button>
        <Show when={props.entry}>{(entry) => <OpenRhoChatState entry={entry()} />}</Show>
      </header>
      <h2 id={titleID}>{card().title}</h2>
      <Show when={card().text}>{(text) => <p class="openrho-for-you-text">{text()}</p>}</Show>
      <Show when={props.entry}>
        {(entry) => (
          <Show when={card().files?.length}>
            <CardMedia entry={entry()} files={card().files ?? []} read={props.read} />
          </Show>
        )}
      </Show>
      <Show when={card().page}>
        {(page) => (
          <a
            class="openrho-for-you-page"
            href={page()}
            onClick={(event) => {
              event.preventDefault()
              platform.openExternal(page())
            }}
          >
            <Glyph name="out" small />
            <span>{host()}</span>
          </a>
        )}
      </Show>
      <Show
        when={asks()}
        fallback={
          <div class="openrho-for-you-actions">
            <Button onClick={() => props.onLater()}>{t("openrho.forYou.later")}</Button>
            <Button kind="primary" busy={busy()} onClick={() => props.onDone()}>
              {t("openrho.forYou.done")}
            </Button>
          </div>
        }
      >
        <div class="openrho-for-you-choices" role="group" aria-label={t("openrho.forYou.choices")}>
          <For each={card().choices ?? []}>
            {(choice, index) => (
              <button
                type="button"
                class="rb-card openrho-for-you-choice"
                classList={{ "rb-picked": index() === 0 }}
                disabled={busy()}
                onClick={() => props.onAnswer(choice.label)}
              >
                <span class="openrho-for-you-choice-top">
                  <b>{choice.label}</b>
                  <Show when={index() === 0}>
                    <Tag tone="violet">{t("openrho.forYou.recommended")}</Tag>
                  </Show>
                </span>
                <Show when={choice.detail}>{(detail) => <small>{detail()}</small>}</Show>
              </button>
            )}
          </For>
        </div>
        <OwnWords placeholder={t("openrho.forYou.own")} busy={busy()} onSend={(words) => props.onAnswer(words)} />
        <div class="openrho-for-you-actions">
          <Button onClick={() => props.onLater()}>{t("openrho.forYou.later")}</Button>
        </div>
      </Show>
      <Show when={problem()}>
        {(value) => (
          <p class="openrho-for-you-problem" role="alert">
            {t(value().key, { reason: value().reason })}
          </p>
        )}
      </Show>
    </article>
  )
}
