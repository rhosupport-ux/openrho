import { For } from "solid-js"
import { Glyph, Line, List, Picture, Section } from "@/openrho/kit"
import { useT } from "@/openrho/use-t"
import { usePlatform } from "@/runtime/platform/platform"
import { SIGNS } from "./signs"
import "./meet.css"
import { OUR_PRODUCTS } from "@/openrho/brand/apps"
import { productMark } from "@/openrho/brand/product-marks"

// The list is brand/apps.ts; a product that opens in the browser is opened where it runs.
const PRODUCTS = OUR_PRODUCTS.map((product) => ({
  name: product.name,
  mark: productMark(product.sign),
  words: product.line,
  url: "open" in product && "url" in product.open ? product.open.url : product.page,
}))

const PLACES = [
  { name: "GitHub", url: "https://github.com/rhobear75" },
  { name: "X", url: "https://x.com/rhobearai" },
  { name: "Instagram", url: "https://www.instagram.com/rhobear.ai/" },
  { name: "TikTok", url: "https://www.tiktok.com/@rhobear.ai" },
  { name: "YouTube", url: "https://www.youtube.com/@rhobearai" },
] as const

/** Who makes OpenRho: where to talk to us, and what else we make. */
export function SettingsMeet() {
  const t = useT()
  const platform = usePlatform()

  return (
    <>
      <div class="settings-tab-header">
        <div class="settings-tab-header-row">
          <div class="flex min-w-0 flex-col gap-1">
            <h2 class="settings-tab-title">{t("openrho.meet")}</h2>
            <p class="settings-tab-description">{t("openrho.meet.text")}</p>
          </div>
        </div>
      </div>
      <div class="rb-app settings-tab-body" data-component="openrho-meet">
        <Section label={t("openrho.meet.find")}>
          <List>
            <Line
              icon={<Picture src={productMark("openrho")} />}
              title={t("openrho.meet.community")}
              detail={t("openrho.meet.community.text")}
              end={<Glyph name="out" small />}
              onOpen={() => platform.openExternal("https://community.rhobear.ai/")}
            />
          </List>
          <div class="or-meet-places">
            <For each={PLACES}>
              {(place) => (
                <button type="button" class="or-meet-place" onClick={() => platform.openExternal(place.url)}>
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d={SIGNS[place.name]} fill="currentColor" />
                  </svg>
                  <span>{place.name}</span>
                </button>
              )}
            </For>
          </div>
        </Section>
        <Section label={t("openrho.meet.more")}>
          <List>
            <For each={PRODUCTS}>
              {(product) => (
                <Line
                  icon={<Picture src={product.mark} />}
                  title={product.name}
                  detail={t(product.words)}
                  end={<Glyph name="out" small />}
                  onOpen={() => platform.openExternal(product.url)}
                />
              )}
            </For>
          </List>
        </Section>
      </div>
    </>
  )
}
