import { useDialog } from "@openrho/ui/context/dialog"
import { Dialog, DialogBody, DialogHeader, DialogTitleGroup } from "@openrho/ui/dialog"
import { useTheme } from "@openrho/ui/theme/context"
import { createSignal, For, Match, Switch } from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import { useServerSDK } from "@/runtime/server/client"
import { showToast } from "@/shell/notifications/toast"
import { SignInButton } from "./account"
import { nextStep, type BuyEvent, type Step } from "./buy-step"
import { watchPayment } from "./buy-watch"
import { API_URL } from "./model"
import { TOP_UPS } from "./model-prices"
import "./openrho.css"

/** What can be bought from inside the app (core/rho/buy.ts). */
export type BuyItem =
  | "credit"
  | "tokens_lite"
  | "tokens_pro"
  | "tokens_max"
  | "computer_month"
  | "herald"
  | "herald_plus"
  | "herald_pro"
  | "forge_plus"
  | "forge_pro"

// One payment is waited for at a time, and it is waited for even after the dialog is closed.
let waiting: AbortController | undefined

/**
 * Buying from anywhere: `buy()` adds credit, `buy("computer_month", "DriveRho Pro")` sells a package. No browser
 * sign-in: the app asks for the Stripe page itself, then watches the account until the purchase shows.
 */
export function useBuy() {
  const dialog = useDialog()

  return (item: BuyItem = "credit", name?: string, onBought?: () => void, amount?: number) =>
    void dialog.show(() => <DialogBuy item={item} name={name} onBought={onBought} amount={amount} />)
}

export function DialogBuy(props: {
  item: BuyItem
  name?: string
  onBought?: () => void
  /** Credit in dollars that was already chosen: the payment starts at once. */
  amount?: number
}) {
  const language = useLanguage()
  const platform = usePlatform()
  const dialog = useDialog()
  const theme = useTheme()
  const rhobear = useServerSDK().api.experimental.rhobear
  const [step, setStep] = createSignal<Step>({ at: "choose" })
  const [other, setOther] = createSignal("")
  const credit = props.item === "credit"

  const paying = () => {
    const current = step()

    return current.at === "paying" ? current : undefined
  }

  const inCart = () => {
    const current = step()

    return current.at === "cart" ? current : undefined
  }

  const start = async (amount?: number, withCart?: boolean) => {
    const move = nextStep(step(), { at: "press", amount, withCart })

    // One press, one checkout: a press while one starts leaves the step where it is.
    if (move === step() || move.at !== "starting") return
    setStep(move)

    try {
      const before = await rhobear.owned({ item: props.item })

      if (!before) return setStep(nextStep(step(), { at: "signedOut" }))
      const checkout = await rhobear.checkout({ item: props.item, amount: move.amount, withCart: move.withCart })
      const shown = nextStep(step(), checkout ? { at: "checkout", ...checkout } : { at: "signedOut" })

      if (shown.at !== "paying") return setStep(shown)
      platform.openExternal(shown.url)
      setStep(shown)
      wait(before.value)
    } catch (error) {
      console.error("OpenRho: the payment did not start", error)
      setStep(nextStep(step(), refusal(error)))
    }
  }

  /** A refusal names its status when the error carries one; every other error is one the window cannot read. */
  // SAFETY: a rejection's reason is unknown by contract; this is the boundary that reads only a finite `status` on it.
  // oxlint-disable-next-line anti-slop/no-unknown-parameters
  const refusal = (error: unknown): BuyEvent => {
    // oxlint-disable-next-line anti-slop/require-safety-comment-for-type-assertion
    const status = (error as { status?: unknown }).status

    return Number.isFinite(status) ? { at: "refused", status: Number(status) } : { at: "broken" }
  }

  const wait = (before: number) => {
    waiting?.abort()
    waiting = new AbortController()
    const item = props.item
    void watchPayment({
      before,
      signal: waiting.signal,
      read: async () => (await rhobear.owned({ item }))?.value ?? before,
    }).then((value) => {
      if (value === undefined) return
      void platform.comeForward?.()
      showToast({
        title: credit
          ? language.t("openrho.buy.credited", { credit: `$${value.toFixed(2)}` })
          : language.t("openrho.buy.done", { name: props.name ?? "" }),
      })
      props.onBought?.()

      if (paying()) dialog.close()
    })
  }

  if (props.amount !== undefined) void start(props.amount)

  const amount = () => {
    const value = Number(other())

    return Number.isInteger(value) && value >= 10 && value <= 1000 ? value : undefined
  }

  return (
    <Dialog size="normal" fit>
      <DialogHeader closeLabel={language.t("common.close")}>
        <DialogTitleGroup
          title={credit ? language.t("openrho.meter.add") : language.t("openrho.buy.title", { name: props.name ?? "" })}
          description={language.t("openrho.buy.body")}
        />
      </DialogHeader>
      <DialogBody>
        <div class="rb-app openrho-buy" data-theme={theme.mode() === "dark" ? "night" : "light"}>
          <Switch>
            <Match when={paying()}>
              {(current) => (
                <>
                  <p class="rb-note" role="status">
                    {language.t("openrho.buy.waiting")}
                  </p>
                  <button class="rb-btn rb-small" type="button" onClick={() => platform.openExternal(current().url)}>
                    {language.t("openrho.buy.reopen")}
                  </button>
                </>
              )}
            </Match>
            <Match when={inCart()}>
              {(current) => (
                <>
                  <p class="rb-note" role="alert">
                    {language.t("openrho.buy.cart", { items: current().lines.join(", ") })}
                  </p>
                  <button class="rb-btn rb-primary" type="button" onClick={() => void start(current().amount, true)}>
                    {language.t("openrho.buy.payAll")}
                  </button>
                </>
              )}
            </Match>
            <Match when={step().at === "signedOut"}>
              <SignInButton />
            </Match>
            <Match when={step().at === "failed"}>
              <p class="rb-note" role="alert">
                {language.t("openrho.buy.failed")}
              </p>
              <button class="rb-btn" type="button" onClick={() => platform.openExternal(API_URL)}>
                {language.t("openrho.buy.website")}
              </button>
            </Match>
            <Match when={step().at === "field"}>
              <form
                class="rb-row"
                onSubmit={(event) => {
                  event.preventDefault()
                  const value = amount()

                  if (value) void start(value)
                }}
              >
                <input
                  class="rb-field rb-grow"
                  inputmode="numeric"
                  aria-label={language.t("openrho.buy.amount")}
                  placeholder={language.t("openrho.buy.amount")}
                  value={other()}
                  onInput={(event) => setOther(event.currentTarget.value)}
                />
                <button class="rb-btn rb-primary" type="submit" disabled={!amount() || step().at === "starting"}>
                  {language.t("openrho.meter.add")}
                </button>
              </form>
              <p class="rb-note">{language.t("openrho.buy.refunds")}</p>
            </Match>
            <Match when={credit}>
              <div class="openrho-panel-actions" role="group" aria-label={language.t("openrho.meter.add")}>
                <For each={TOP_UPS}>
                  {(value) => (
                    <button
                      class="rb-btn"
                      type="button"
                      disabled={step().at === "starting"}
                      aria-label={language.t("openrho.api.addAmount", { amount: `$${value}` })}
                      onClick={() => void start(value)}
                    >
                      ${value}
                    </button>
                  )}
                </For>
              </div>
              <div class="rb-row">
                <button class="rb-btn" type="button" disabled={step().at === "starting"} onClick={() => void start()}>
                  {language.t("openrho.buy.another")}
                </button>
              </div>
              <p class="rb-note">{language.t("openrho.buy.another.body")}</p>
              <p class="rb-note">{language.t("openrho.buy.refunds")}</p>
            </Match>
            <Match when={!credit}>
              <button
                class="rb-btn rb-primary rb-wide"
                type="button"
                disabled={step().at === "starting"}
                onClick={() => void start()}
              >
                {language.t("openrho.buy.pay")}
              </button>
            </Match>
          </Switch>
        </div>
      </DialogBody>
    </Dialog>
  )
}
