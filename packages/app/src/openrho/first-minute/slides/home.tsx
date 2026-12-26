import { Option } from "effect"
import { createResource, For, Show } from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import { canBuy, catalogOffers, decodeCatalog, gigabytes, money } from "@/servers/marketplace/catalog"
import spaces from "../../../../vendor/rhobear-design/parts/place-signs/rb-sign-servers.svg"
import { SERVERS_URL } from "../../model"
import { Glyph } from "../../kit"
import { sizes } from "../model"
import { IntroSlide } from "./shared"

const LABELS = { 2: "openrho.first.home.2", 4: "openrho.first.home.4", 8: "openrho.first.home.8" } as const

export function HomeSlide(props: { onNext: () => void }) {
  const language = useLanguage()
  const platform = usePlatform()

  const [offers] = createResource(async () => {
    const response = await (platform.fetch ?? fetch)(new URL("/v1/servers/catalog", SERVERS_URL), {
      credentials: "omit",
      signal: AbortSignal.timeout(15_000),
    }).catch(() => undefined)

    if (!response?.ok) return { sizes: [], cheapest: undefined }
    const catalog = Option.getOrUndefined(decodeCatalog(await response.json().catch(() => undefined)))

    if (!catalog) return { sizes: [], cheapest: undefined }
    const live = catalogOffers(catalog)

    return {
      sizes: sizes(live),
      cheapest: live.filter(canBuy).toSorted((a, b) => a.priceMonthly - b.priceMonthly)[0]?.priceMonthly,
    }
  })

  const loaded = () => offers.state === "ready" || offers.state === "refreshing"
  const current = () => (loaded() ? offers.latest : undefined)

  return (
    <IntroSlide
      title={language.t("openrho.first.home.heading")}
      lead={language.t("openrho.first.home.explain")}
      onNext={props.onNext}
      class="first-home-slide"
    >
      <div class="first-server-scene" aria-hidden="true">
        <div class="first-shut-laptop">
          <span />
          <i />
          <small>{language.t("openrho.first.home.shut")}</small>
        </div>
        <div class="first-server-wire">
          <i />
        </div>
        <div class="first-server-box">
          <img src={spaces} alt="" />
          <ul>
            <For each={["0", "1", "2"] as const}>
              {(line) => (
                <li>
                  <Glyph name="check" small />
                  {language.t(`openrho.first.home.finished.${line}`)}
                </li>
              )}
            </For>
          </ul>
        </div>
      </div>
      <Show when={current()?.cheapest !== undefined}>
        <p class="first-server-price">
          {language.rich("openrho.first.home.liveFrom", { price: <b class="or-num">{money(current()!.cheapest!)}</b> })}
        </p>
      </Show>
      <div class="first-server-sizes">
        <For each={current()?.sizes ?? []}>
          {(row) => (
            <div>
              <b class="or-num">{gigabytes(row.memoryGb)}</b>
              <small>{language.t(LABELS[row.memoryGb]!)}</small>
            </div>
          )}
        </For>
      </div>
      <p class="first-caption">
        {language.t("openrho.first.home.note")}{" "}
        <button type="button" class="first-link" onClick={() => platform.openExternal(SERVERS_URL)}>
          {language.t("openrho.first.home.seeAll")}
        </button>
      </p>
    </IntroSlide>
  )
}
