import { createMemo, createResource, createSignal, For, Show, type JSX } from "solid-js"
import { useProviders } from "@/providers/catalog/providers"
import { useModels } from "@/providers/models/models"
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import { listedMaker } from "../makers"
import { RHOBEAR } from "../account"
import { tokens } from "../box/pills"
import { Button, Chips, Choose, Failed, Find, Glyph, Line, List, Loading, Page } from "../kit"
import { Logo } from "../logo"
import { unreachedWords } from "../offline"
import { dollars, modelPage, readPrices, unitPrice, type PricedModel } from "../model-prices"
import { useNewChat } from "../use-folder"
import { useT } from "../use-t"
import { providerName, useWhoPays } from "../who-pays"
import facts from "./model-facts.json"
import { ModelSheet, MostUsed, standing } from "./standing"
import { longSession } from "./standings"

const FIRST = 12

/** "deepseek-ai/DeepSeek-V4-Pro" and "deepseek-v4-pro" are one model at two doors. */
const plain = (id: string) => (id.split("/").at(-1) ?? id).toLowerCase().replace(/[^a-z0-9]/g, "")

type Filter = "all" | "thinks" | "sees" | "tools" | "voice" | "makes"

const SORTS = ["ours", "used", "price", "newest", "context", "maker"] as const

type Sort = (typeof SORTS)[number]

type Facts = { name: string; good: string; thinks: boolean; tools: boolean; released: string }

// Our words for what models.dev says of a model (read 2026-12-23); a model that is not here shows only its numbers.
const FACTS: Readonly<Record<string, Facts>> = facts

/** Marketplace > Models (screen m-models): every model we serve and its live price, readable with no account. */
export function ModelsPlace(props: { header: JSX.Element; close: () => void }) {
  const t = useT()
  const language = useLanguage()
  const platform = usePlatform()
  const providers = useProviders(() => undefined)
  const chosen = useModels()
  const chat = useNewChat(() => props.close())
  const [query, setQuery] = createSignal("")
  const [filter, setFilter] = createSignal<Filter>("all")
  const [sort, setSort] = createSignal<Sort>("ours")
  const [all, setAll] = createSignal(false)
  const [opened, setOpened] = createSignal<string>()
  const [models, actions] = createResource(() => readPrices(platform.fetch ?? fetch))
  const list = () => (models.error ? [] : (models.latest ?? []))

  // What the app can talk to right now: the signed-in account's own list.
  const live = (model: PricedModel) =>
    Object.values(providers.all().get(RHOBEAR)?.models ?? {}).find((item) => item.api.id === model.id)

  const pays = useWhoPays(() => undefined)

  // The same model through keys of the person's own: a row of its own each, with that provider's price.
  const twins = (model: PricedModel) =>
    providers
      .connected()
      .filter((provider) => pays.payer(provider.id) === "key")
      .flatMap((provider) => {
        const found = Object.values(provider.models).find((item) => plain(item.api.id) === plain(model.id))

        return found?.cost && (found.cost.input || found.cost.output) ? [{ provider, model: found }] : []
      })

  const about = (model: PricedModel) => (Object.hasOwn(FACTS, model.id) ? FACTS[model.id] : undefined)
  const name = (model: PricedModel) => about(model)?.name ?? model.name
  const thinks = (model: PricedModel) => live(model)?.capabilities.reasoning || !!about(model)?.thinks
  const tools = (model: PricedModel) => live(model)?.capabilities.toolcall || !!about(model)?.tools
  const sees = (model: PricedModel) => model.type === "text" && !!model.modalities?.includes("vision")

  const fits = (model: PricedModel, kind: Filter) =>
    kind === "all" ||
    (kind === "thinks" && thinks(model)) ||
    (kind === "sees" && sees(model)) ||
    (kind === "tools" && tools(model)) ||
    (kind === "voice" && (model.type === "voice" || model.type === "speech")) ||
    (kind === "makes" && (model.type === "image" || model.type === "3d"))

  const cost = (model: PricedModel) =>
    model.inputPerM !== null && model.outputPerM !== null ? model.inputPerM + model.outputPerM : Infinity

  const shown = createMemo(() => {
    const words = query().trim().toLowerCase()

    const found = list().filter(
      (model) =>
        fits(model, filter()) &&
        `${name(model)} ${model.maker} ${model.id} ${about(model)?.good ?? ""}`.toLowerCase().includes(words),
    )

    if (sort() === "used")
      return found.toSorted((a, b) => (standing(a.id)?.rank ?? 999) - (standing(b.id)?.rank ?? 999))

    if (sort() === "price") return found.toSorted((a, b) => cost(a) - cost(b))

    if (sort() === "newest")
      return found.toSorted((a, b) => (about(b)?.released ?? "").localeCompare(about(a)?.released ?? ""))

    if (sort() === "context") return found.toSorted((a, b) => (b.context ?? 0) - (a.context ?? 0))

    return sort() === "maker"
      ? found.toSorted((a, b) => a.maker.localeCompare(b.maker) || a.name.localeCompare(b.name))
      : found
  })

  const kinds = () =>
    (["all", "thinks", "sees", "tools", "voice", "makes"] as const).filter(
      (kind) => kind === "all" || list().some((model) => fits(model, kind)),
    )

  const price = (model: PricedModel) => {
    if (model.inputPerM !== null && model.outputPerM !== null)
      return {
        text: t("openrho.goods.models.price", { in: dollars(model.inputPerM), out: dollars(model.outputPerM) }),
        per: t(model.planOnly ? "openrho.goods.models.million.plan" : "openrho.goods.models.million"),
      }
    const one = unitPrice(model)

    return one
      ? { text: dollars(one.price), per: t("openrho.goods.models.unit", { unit: one.unit }) }
      : { text: t("openrho.models.unpriced"), per: "" }
  }

  const abilities = (model: PricedModel) => (
    <small class="or-facts">
      <span>
        {model.context
          ? t("openrho.goods.models.context", {
              maker: model.maker,
              size: tokens(model.context, language.intl()),
            })
          : model.maker}
      </span>
      <Show when={model.planOnly}>
        <span>{t("openrho.goods.models.plan")}</span>
      </Show>
      <Show when={thinks(model)}>
        <span>
          <Glyph name="brain" small /> {t("openrho.goods.models.thinks")}
        </span>
      </Show>
      <Show when={sees(model)}>
        <span>
          <Glyph name="eye" small /> {t("openrho.goods.models.sees")}
        </span>
      </Show>
      <Show when={tools(model)}>
        <span>
          <Glyph name="gear" small /> {t("openrho.goods.models.tools")}
        </span>
      </Show>
    </small>
  )

  // Where it stands in the world, and what a long session with it usually costs.
  const world = (model: PricedModel) => {
    const rank = standing(model.id)?.rank
    const cost = longSession(standing(model.id))

    return (
      <Show when={rank || cost}>
        <small class="or-facts">
          <Show when={rank}>
            <span>{t("openrho.goods.models.rank", { rank: rank! })}</span>
          </Show>
          <Show when={cost}>
            <span>
              {cost!.high
                ? t("openrho.goods.models.session", { low: cost!.low, high: cost!.high })
                : t("openrho.goods.models.session.one", { low: cost!.low })}
            </span>
          </Show>
        </small>
      </Show>
    )
  }

  const use = (model: PricedModel) => {
    const found = live(model)

    return found ? start(RHOBEAR, found.id) : platform.openExternal(modelPage(model.id))
  }

  const start = (providerID: string, modelID: string) => {
    const key = { providerID, modelID }
    chosen.setVisibility(key, true)
    chosen.recent.push(key)
    chat()
  }

  return (
    <Page wide>
      {props.header}
      <div class="or-row">
        <Find label={t("openrho.goods.models.find")} value={query()} onInput={setQuery} />
        <Choose
          label={t("openrho.goods.sort")}
          value={sort()}
          options={SORTS.map((value) => ({
            value,
            label: t(`openrho.goods.sort.${value}`),
          }))}
          onChange={setSort}
        />
      </div>
      {/* Counts of a list that never came would read as "we sell nothing". */}
      <Show when={!models.error && models.latest}>
        <Chips
          label={t("openrho.goods.models.find")}
          value={filter()}
          options={kinds().map((value) => ({
            value,
            label: t(`openrho.goods.models.${value}`, { count: list().length }),
          }))}
          onChange={setFilter}
        />
      </Show>
      <p class="or-lead">{t("openrho.goods.models.lead")}</p>
      <Show
        when={!models.error}
        fallback={
          <Failed
            text={t(unreachedWords(models.error) ?? "openrho.models.failed")}
            onRetry={() => void actions.refetch()}
          />
        }
      >
        <Show when={models.latest} fallback={<Loading rows={8} />}>
          <Show when={!query().trim() && filter() === "all"}>
            <MostUsed
              models={list().map((model) => ({ id: model.id, name: name(model), maker: model.maker }))}
              onOpen={setOpened}
            />
          </Show>
          <List>
            <For each={all() ? shown() : shown().slice(0, FIRST)}>
              {(model) => (
                <>
                  <Line
                    icon={<Logo name={listedMaker(model.maker)} />}
                    title={name(model)}
                    detail={about(model)?.good}
                    under={
                      <>
                        {abilities(model)}
                        {world(model)}
                      </>
                    }
                    onOpen={() => setOpened(model.id)}
                    end={
                      <>
                        <span class="or-num or-cost">
                          <b>{price(model).text}</b>
                          <small>{price(model).per}</small>
                        </span>
                        <Button
                          small
                          label={`${t(live(model) ? "openrho.goods.models.use" : "openrho.goods.models.see")}: ${name(model)}`}
                          onClick={() => use(model)}
                        >
                          {t(live(model) ? "openrho.goods.models.use" : "openrho.goods.models.see")}
                        </Button>
                      </>
                    }
                  />
                  <For each={twins(model)}>
                    {(twin) => (
                      <Line
                        icon={<Logo name={listedMaker(model.maker)} />}
                        title={t("openrho.goods.models.twin", {
                          model: name(model),
                          name: providerName(twin.provider),
                        })}
                        detail={pays.words(twin.provider)}
                        end={
                          <>
                            <span class="or-num or-cost">
                              <b>
                                {t("openrho.goods.models.price", {
                                  in: dollars(twin.model.cost!.input),
                                  out: dollars(twin.model.cost!.output),
                                })}
                              </b>
                              <small>{t("openrho.goods.models.million")}</small>
                            </span>
                            <Button small onClick={() => start(twin.provider.id, twin.model.id)}>
                              {t("openrho.goods.models.use")}
                            </Button>
                          </>
                        }
                      />
                    )}
                  </For>
                </>
              )}
            </For>
            <Show when={!shown().length}>
              <Line title={t("openrho.goods.models.none")} />
            </Show>
            <Show when={!all() && shown().length > FIRST}>
              <div class="rb-li or-middle">
                <Button small onClick={() => setAll(true)}>
                  {t("openrho.goods.models.more", { count: shown().length })}
                </Button>
              </div>
            </Show>
          </List>
        </Show>
      </Show>
      <Show when={list().find((model) => model.id === opened())}>
        {(model) => (
          <ModelSheet
            model={{ id: model().id, name: name(model()), maker: model().maker }}
            good={about(model())?.good}
            facts={abilities(model())}
            price={`${price(model()).text} ${price(model()).per}`.trim()}
            use={live(model()) ? () => use(model()) : undefined}
            onPage={() => platform.openExternal(modelPage(model().id))}
            onClose={() => setOpened(undefined)}
          />
        )}
      </Show>
      <p class="rb-note or-market-note">
        {t("openrho.market.marks")} {t("openrho.market.marks.gemma")}
      </p>
    </Page>
  )
}
