import { createSignal, For, Show, type JSX } from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"
import { listedMaker } from "../makers"
import { Button, Chips, Line, List, Section, Sheet } from "../kit"
import { Logo } from "../logo"
import { useT } from "../use-t"
import standings from "./model-standings.json"
import { sessionPrice, standingIn, TURNS, type Standings } from "./standings"

const DATA: Standings = standings

export const standing = (id: string) => standingIn(DATA.models, id)

/** OpenRouter's numbers are free to show with their name and date beside them (CC BY 4.0). */
function Source(props: { asOf: string }) {
  const t = useT()

  return <p class="or-lead">{t("openrho.goods.standing.source", { date: props.asOf })}</p>
}

function Bar(props: { part: number }) {
  return (
    <span class="rb-meter or-meter" aria-hidden="true">
      <i style={{ width: `${Math.max(1, Math.min(100, props.part * 100))}%` }} />
    </span>
  )
}

type Known = { readonly id: string; readonly name: string; readonly maker: string }

/** The models of ours the world uses most, as bars. */
export function MostUsed(props: { models: readonly Known[]; onOpen: (id: string) => void }) {
  const t = useT()

  const ranked = () =>
    props.models
      .flatMap((model) => {
        const found = standing(model.id)

        return found?.rank && found.share ? [{ ...model, rank: found.rank, share: found.share }] : []
      })
      .toSorted((a, b) => a.rank - b.rank)

  return (
    <Show when={ranked().length > 1}>
      <Section label={t("openrho.goods.standing.title")}>
        <List tight label={t("openrho.goods.standing.title")}>
          <For each={ranked()}>
            {(model) => (
              <Line
                icon={<Logo name={listedMaker(model.maker)} />}
                title={t("openrho.goods.standing.row", { rank: model.rank, model: model.name })}
                under={<Bar part={model.share / ranked()[0].share} />}
                onOpen={() => props.onOpen(model.id)}
                end={<span class="or-num">{t("openrho.goods.standing.share", { share: model.share })}</span>}
              />
            )}
          </For>
        </List>
        <p class="or-lead">{t("openrho.goods.standing.lead")}</p>
        <Source asOf={DATA.usedAsOf} />
      </Section>
    </Show>
  )
}

/** One model, all we know of it: what it is for, our price, where it stands, what a session with it usually costs. */
export function ModelSheet(props: {
  model: Known
  good?: string
  facts: JSX.Element
  price: string
  use?: () => void
  onPage: () => void
  onClose: () => void
}) {
  const t = useT()
  const language = useLanguage()
  const found = () => standing(props.model.id)

  // The program with the most lengths known comes first.
  const apps = () => {
    const spend = found()?.spend ?? []

    return [...new Set(spend.map((cell) => cell.app))].toSorted(
      (a, b) => spend.filter((cell) => cell.app === b).length - spend.filter((cell) => cell.app === a).length,
    )
  }

  const [picked, setPicked] = createSignal<string>()
  const app = () => picked() ?? apps()[0]

  const lengths = () =>
    TURNS.flatMap((turns) => {
      const cell = found()?.spend.find((item) => item.app === app() && item.turns === turns)

      return cell ? [cell] : []
    })

  const most = () => Math.max(...lengths().map((cell) => cell.usd))

  const day = (value: string) =>
    new Intl.DateTimeFormat(language.intl(), { day: "numeric", month: "short", timeZone: "UTC" }).format(
      new Date(value),
    )

  return (
    <Sheet wide label={props.model.name} onClose={props.onClose}>
      <div class="or-row">
        <Logo name={listedMaker(props.model.maker)} />
        <h2>{props.model.name}</h2>
      </div>
      <Show when={props.good}>
        <p>{props.good}</p>
      </Show>
      {props.facts}
      <List tight>
        <Line title={t("openrho.goods.standing.price")} end={<span class="or-num">{props.price}</span>} />
        <Show when={found()?.rank}>
          {(rank) => (
            <Line
              title={t("openrho.goods.standing.place", { rank: rank() })}
              detail={t("openrho.goods.standing.place.detail", {
                share: found()!.share!,
                from: day(DATA.from),
                to: day(DATA.to),
              })}
            />
          )}
        </Show>
      </List>
      <Show when={found()?.rank}>
        <Source asOf={DATA.usedAsOf} />
      </Show>
      <Show when={lengths().length}>
        <Section label={t("openrho.goods.standing.spend")}>
          <Show when={apps().length > 1}>
            <Chips
              label={t("openrho.goods.standing.app")}
              value={app()}
              options={apps().map((value) => ({ value, label: value }))}
              onChange={setPicked}
            />
          </Show>
          <List tight>
            <For each={lengths()}>
              {(cell) => (
                <Line
                  title={t(`openrho.goods.standing.turns.${cell.turns}`)}
                  under={<Bar part={cell.usd / most()} />}
                  end={<span class="or-num">{sessionPrice(cell.usd)}</span>}
                />
              )}
            </For>
          </List>
          <p>{t("openrho.goods.standing.spend.lead", { app: app() })}</p>
          <Source asOf={DATA.paidAsOf} />
        </Section>
      </Show>
      <div class="or-row">
        <Button kind="plain" onClick={props.onPage}>
          {t("openrho.goods.standing.page")}
        </Button>
        <span class="rb-grow" />
        <Button onClick={props.onClose}>{t("common.close")}</Button>
        <Show when={props.use}>
          <Button kind="primary" onClick={() => props.use?.()}>
            {t("openrho.goods.models.use")}
          </Button>
        </Show>
      </div>
    </Sheet>
  )
}
