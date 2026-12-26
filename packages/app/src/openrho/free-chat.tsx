import { useDialog } from "@openrho/ui/context/dialog"
import { createEffect, createSignal, Match, on, onCleanup, onMount, Show, Switch } from "solid-js"
import { useProviders } from "@/providers/catalog/providers"
import type { ModelSelection } from "@/providers/models/selection"
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import { useServerSDK } from "@/runtime/server/client"
import { onAccountChange, RHOBEAR } from "./account"
import { useBuy } from "./buy"
import { watchPayment } from "./buy-watch"
import { cardCheck, freeLine, tokenAmount, type CardCheck, type FreeLine } from "./free-chat-model"
import { freeNow, setFreeNow } from "./free-chat-now"
import { Button } from "./kit"
import { PLANS_URL } from "./model"
import { shortDate } from "./panel-model"
import { DialogPasteKey } from "./paste-key"
import { useT } from "./use-t"

const OTHER = {
  credit: "openrho.freeChat.other.paying",
  plan: "openrho.freeChat.other.plan",
  nobody: "openrho.freeChat.other.nobody",
} as const

/**
 * Under the message box in Chat: how much free chat is left this month, the card check before the first one, and the
 * ways on once it is used up.
 */
export function FreeChatLine(props: { working: boolean; directory?: string; selection: ModelSelection }) {
  const t = useT()
  const language = useLanguage()
  const platform = usePlatform()
  const dialog = useDialog()
  const buy = useBuy()
  const providers = useProviders(() => props.directory)
  const free = useServerSDK().api.experimental.rhobear.freeChat
  const [check, setCheck] = createSignal<CardCheck>("none")
  const [said, setSaid] = createSignal("")
  let waiting: AbortController | undefined

  // A read that fails keeps the last amount that was known, and says nothing when none was.
  const read = () =>
    free.get().then(
      (next) => {
        setFreeNow(next)

        if (next?.card === "ok") {
          waiting?.abort()
          setCheck((now) => cardCheck(now, "checked"))
        }

        return next
      },
      () => undefined,
    )

  const returned = async () => {
    const next = await read()

    if (next?.card === "none") setCheck((now) => cardCheck(now, "returned"))
  }

  const focused = () => void returned()

  onMount(() => window.addEventListener("focus", focused))
  onCleanup(() => {
    window.removeEventListener("focus", focused)
    waiting?.abort()
  })

  // At the start, around each answer, and when somebody signs in or out.
  createEffect(on(() => props.working, () => void read()))
  onAccountChange(() => {
    setCheck("none")
    void read()
  })

  const line = (): FreeLine | undefined => {
    const model = props.selection.current()

    return freeLine({
      state: freeNow(),
      model: model?.provider.id === RHOBEAR ? model.id : undefined,
    })
  }

  const at = <S extends FreeLine["show"]>(show: S) => {
    const now = line()

    // SAFETY: `show` was just compared, and it names exactly one of the lines.
    return now?.show === show ? (now as Extract<FreeLine, { show: S }>) : undefined
  }

  /** The free models by the names the person knows. */
  const freeModels = () => {
    const known = providers.all().get(RHOBEAR)?.models ?? {}
    const names = (freeNow()?.models ?? []).map((id) => known[id]?.name ?? id)

    return new Intl.ListFormat(language.intl(), { type: "disjunction" }).format(names)
  }

  const amount = (tokens: number) => tokenAmount(tokens, language.intl())

  const day = () => shortDate(freeNow()?.resetsAt, language.intl()) ?? ""

  const press = async () => {
    if (check() === "opening") return
    setCheck((now) => cardCheck(now, "pressed"))
    const page = await free.card().catch(() => undefined)

    if (!page) return void setCheck((now) => cardCheck(now, "refused"))

    if (page.said) {
      setSaid(page.said)

      return void setCheck((now) => cardCheck(now, "told"))
    }

    // No address: the card was checked already, on another device. If the account does not say so, it can be tried again.
    if (!page.url) {
      const next = await read()

      return void (next?.card !== "ok" && setCheck((now) => cardCheck(now, "refused")))
    }

    platform.openExternal(page.url)
    setCheck((now) => cardCheck(now, "opened"))
    waiting?.abort()
    waiting = new AbortController()
    void watchPayment({
      before: 0,
      signal: waiting.signal,
      read: async () => ((await read())?.card === "ok" ? 1 : 0),
    })
  }

  const ownKey = () =>
    void dialog.show(() => <DialogPasteKey directory={props.directory} selection={props.selection} />)

  const checkButton = () => (
    <Button small kind="primary" busy={check() === "opening"} onClick={() => void press()}>
      {t("openrho.freeChat.card.check")}
    </Button>
  )

  /** Going on without the free amount: credit, a key of one's own, or a plan. */
  const waysOn = () => (
    <div class="or-free-ways">
      <Button small onClick={() => buy("credit", undefined, () => void read())}>
        {t("openrho.meter.add")}
      </Button>
      <Button small onClick={ownKey}>
        {t("openrho.freeChat.ownKey")}
      </Button>
      <Button small onClick={() => platform.openExternal(PLANS_URL)}>
        {t("openrho.credit.plans")}
      </Button>
    </div>
  )

  return (
    <Show when={line()}>
      <div class="rb-app or-free" data-component="openrho-free-chat" role="status">
        <Switch>
          <Match when={at("left")}>
            {(now) => (
              <div class="or-free-left">
                <span class="rb-meter" aria-hidden="true">
                  <i style={{ width: `${Math.round((now().left / now().limit) * 100)}%` }} />
                </span>
                <span class="rb-note">
                  {t("openrho.freeChat.left", { left: amount(now().left), limit: amount(now().limit) })}
                  {now().soon ? t("openrho.freeChat.left.soon", { day: day() }) : ""}
                </span>
              </div>
            )}
          </Match>
          <Match when={check() === "told" && at("card")}>
            {(now) => (
              <div class="rb-card rb-pad or-free-card">
                <strong role="alert">{said()}</strong>
                <p class="rb-note">
                  {t(now().paying ? "openrho.freeChat.card.told.paying" : "openrho.freeChat.card.told")}
                </p>
                <Show when={!now().paying}>{waysOn()}</Show>
              </div>
            )}
          </Match>
          <Match when={at("card")}>
            {(now) => (
              <div class="rb-card rb-pad or-free-card">
                <Show when={!now().paying}>
                  <strong>{t("openrho.freeChat.card.title")}</strong>
                </Show>
                <p class="rb-note">
                  {t(now().paying ? "openrho.freeChat.card.paying" : "openrho.freeChat.card.body", {
                    limit: amount(now().limit),
                  })}
                </p>
                <Show when={check() === "open"}>
                  <p class="rb-note">{t("openrho.freeChat.card.open")}</p>
                </Show>
                <Show when={check() === "back"}>
                  <p class="rb-note">{t("openrho.freeChat.card.back")}</p>
                </Show>
                <Show when={check() === "failed"}>
                  <p class="rb-note" role="alert">
                    {t("openrho.freeChat.card.failed")}
                  </p>
                </Show>
                <div class="or-free-ways">
                  {checkButton()}
                  <Show when={!now().paying}>
                    <Button small kind="plain" onClick={ownKey}>
                      {t("openrho.freeChat.ownKey")}
                    </Button>
                  </Show>
                </div>
              </div>
            )}
          </Match>
          <Match when={at("other")}>
            {(now) => (
              <p class="rb-note or-free-other">
                {t(OTHER[now().by ?? "nobody"], {
                  models: freeModels(),
                })}
              </p>
            )}
          </Match>
          <Match when={at("used-up")?.by}>
            {(by) => (
              <p class="rb-note or-free-other">
                {t(by() === "plan" ? "openrho.freeChat.up.plan" : "openrho.freeChat.up.paying", { day: day() })}
              </p>
            )}
          </Match>
          <Match when={at("used-up")}>
            <div class="rb-card rb-pad or-free-card">
              <strong>{t("openrho.freeChat.up.title")}</strong>
              <p class="rb-note">{t("openrho.freeChat.up.body", { day: day() })}</p>
              {waysOn()}
            </div>
          </Match>
        </Switch>
      </div>
    </Show>
  )
}
