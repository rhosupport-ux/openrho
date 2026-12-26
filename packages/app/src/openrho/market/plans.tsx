import { useDialog } from "@openrho/ui/context/dialog"
import { For, Show, type JSX } from "solid-js"
import { useProviders } from "@/providers/catalog/providers"
import { usePlatform } from "@/runtime/platform/platform"
import { useLanguage } from "@/runtime/i18n/language"
import deskrho from "../brand/rb-sign-deskrho.svg"
import { RHOBEAR } from "../account"
import { useBuy } from "../buy"
import { DESKRHO_PLANS, DialogDeskrhoPlans } from "../deskrho-plans"
import { Button, Chevron, Glyph, Line, List, Page, Picture, Section, Tag } from "../kit"
import { accountMeter } from "../model"
import type { Panel } from "../panel-model"
import { useT } from "../use-t"
import { useParts } from "./parts"
import { PLANS } from "./plans-data"
import { productMark } from "../brand/product-marks"

/** Marketplace > Plans (screen m-plans). */
export function PlansPlace(props: { header: JSX.Element; navigate: (panel: Panel) => void }) {
  const t = useT()
  const parts = useParts()
  const language = useLanguage()
  const buy = useBuy()
  const dialog = useDialog()
  const platform = usePlatform()
  const providers = useProviders(() => undefined)

  const has = () => {
    const meter = accountMeter(providers.all().get(RHOBEAR)?.name)

    return meter?.kind === "plan"
  }

  const tick = (text: string) => (
    <li>
      <Glyph name="check" small />
      <span>{text}</span>
    </li>
  )

  return (
    <Page wide>
      {props.header}
      <p class="or-lead">{t("openrho.goods.plans.lead")}</p>
      <div class="or-three">
        <For each={PLANS}>
          {(plan) => (
            <div class="or-card or-plan">
              <h3 class="or-row">
                {plan.name}
                <Show when={"best" in plan}>
                  <Tag tone="violet">{t("openrho.goods.plans.best")}</Tag>
                </Show>
              </h3>
              <div class="or-price or-num">
                ${plan.price}
                <small> {t("openrho.goods.month")}</small>
              </div>
              <ul class="or-ticks">
                {tick(t("openrho.goods.plans.credits", { count: plan.credits.toLocaleString(language.intl()) }))}
                {tick(t("openrho.goods.plans.voice"))}
                {tick(t("openrho.goods.plans.tools"))}
                {tick(t("openrho.goods.plans.any"))}
              </ul>
              <div class="or-foot">
                <Button kind={"best" in plan ? "primary" : undefined} onClick={() => buy(plan.item, plan.name)}>
                  {t("openrho.goods.plans.choose", { name: plan.name })}
                </Button>
              </div>
            </div>
          )}
        </For>
      </div>
      <p class="rb-note">
        {t("openrho.goods.plans.note")} {has() ? t("openrho.credit.onPlan") : ""}
      </p>
      <Section label={t("openrho.goods.plans.one")}>
        <List>
          <Line
            icon={<Picture src={deskrho} />}
            title="DeskRho"
            detail={t("openrho.goods.plans.deskrho")}
            onOpen={() => void dialog.show(() => <DialogDeskrhoPlans />)}
            end={
              <>
                <b class="or-num">{t("openrho.goods.plans.from", { price: DESKRHO_PLANS[0].price })}</b>
                <Chevron />
              </>
            }
          />
          <Line
            icon={<Picture src={productMark("shaperho")} />}
            title="ShapeRho"
            detail={t("openrho.goods.plans.shaperho")}
            onOpen={() => platform.openExternal("https://rhobear.ai/shaperho")}
            end={<Glyph name="out" small />}
          />
          <Line
            icon={<Picture src={productMark("driverho")} />}
            title="DriveRho"
            detail={t("openrho.goods.plans.driverho")}
            onOpen={() => parts.openDriveRho(props.navigate)}
            end={<Chevron />}
          />
          <Line
            icon={<Picture src={productMark("reviews")} />}
            title="Reviews"
            detail={t("openrho.goods.plans.reviews")}
            onOpen={() => platform.openExternal("https://rhobear.ai/reviews")}
            end={<Glyph name="out" small />}
          />
        </List>
      </Section>
    </Page>
  )
}
