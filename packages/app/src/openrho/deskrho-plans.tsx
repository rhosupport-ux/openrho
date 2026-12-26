import { Dialog, DialogBody, DialogHeader, DialogTitleGroup } from "@openrho/ui/dialog"
import { useTheme } from "@openrho/ui/theme/context"
import { For } from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"
import { useBuy, type BuyItem } from "./buy"
import "./openrho.css"

/** DeskRho's three plans, by the names and prices its own page sells them under. */
export const DESKRHO_PLANS = [
  { item: "herald", name: "DeskRho Line", price: "$29", minutes: "300" },
  { item: "herald_plus", name: "DeskRho Plus", price: "$59", minutes: "1,000" },
  { item: "herald_pro", name: "DeskRho Pro", price: "$149", minutes: "3,000" },
] as const satisfies readonly { item: BuyItem; name: string; price: string; minutes: string }[]

/** Buy from the DeskRho card: pick a plan, then the one cart and Stripe, as every other purchase in the app. */
export function DialogDeskrhoPlans() {
  const language = useLanguage()
  const theme = useTheme()
  const buy = useBuy()

  return (
    <Dialog size="normal" fit>
      <DialogHeader closeLabel={language.t("common.close")}>
        <DialogTitleGroup title="DeskRho" description="Your own business number. Pick a plan; cancel any time." />
      </DialogHeader>
      <DialogBody>
        <div class="rb-app openrho-buy" data-theme={theme.mode() === "dark" ? "night" : "light"}>
          <For each={DESKRHO_PLANS}>
            {(plan) => (
              <button class="rb-btn rb-wide" type="button" onClick={() => buy(plan.item, plan.name)}>
                {plan.name} · {plan.price} a month · {plan.minutes} call minutes
              </button>
            )}
          </For>
        </div>
      </DialogBody>
    </Dialog>
  )
}
