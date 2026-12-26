import { askSide } from "../side/asked"
import { lastAssistantWithUsage } from "@openrho/client/solid"
import { createMemo, createSignal, For, onCleanup, Show, untrack } from "solid-js"
import { createStore } from "solid-js/store"
import type { ComposerModel } from "@/composer/model"
import { useProviders } from "@/providers/catalog/providers"
import { useLocal } from "@/providers/models/selection"
import { ConnectorsPill } from "../chat-connectors"
import { useChatSide } from "../chat-side"
import { useLanguage } from "@/runtime/i18n/language"
import { useServerSDK } from "@/runtime/server/client"
import { useData } from "@/runtime/server/current"
import { formatServerError } from "@/runtime/server/errors"
import { useSessionLayout } from "@/session/session-layout"
import { showToast } from "@/shell/notifications/toast"
import { useWorkspaceLocation } from "@/workspaces/location"
import { useAgentName } from "../agent-name"
import { RHOBEAR } from "../account"
import { isFreeModel } from "../free-chat-model"
import { freeNow } from "../free-chat-now"
import { goTo } from "../go"
import { Button, Find, Glyph } from "../kit"
import { ON_THIS_COMPUTER } from "../local-providers"
import { Logo } from "../logo"
import { makerOf } from "../makers"
import { Refused, useNamedModels, type Refusal } from "../named-models"
import { dollars } from "../model-prices"
import { AgentFace, agentPurpose } from "../places/agents"
import { useT } from "../use-t"
import { pointNow, points, type Point } from "../sum-up"
import { createSumUpSetting } from "../sum-up-setting"
import { isOurs, providerName, useWhoPays } from "../who-pays"
import type { StartIn } from "../go-on-in/start-in"
import { shares } from "./full"
import { bestLevel, levelWord, plainSwitch, sortLevels } from "./levels"
import { PopLabel, PopPill, PopRow } from "./pop"

type Selection = ComposerModel["model"]["selection"]

type Listed = ReturnType<Selection["list"]>[number]

/** Tokens the way a person reads them: 128K, 1M, 1.5M. */
export const tokens = (count: number, locale: string) =>
  new Intl.NumberFormat(locale, { notation: "compact", maximumFractionDigits: count >= 1_000_000 ? 1 : 0 }).format(
    count,
  )

/** Whether the next message on this model comes out of the month's free amount. */
export const onTheMonth = (model: { id: string; provider: { id: string } } | undefined) =>
  model?.provider.id === RHOBEAR && isFreeModel(freeNow(), model.id)

export function BoxPills(props: { model: ComposerModel; name: string; busy: boolean }) {
  const side = useChatSide()

  return (
    <>
      {/* Chat has one agent and no other: what is chosen there is which connectors this chat may use. */}
      <Show
        when={side.side() === "code"}
        fallback={
          <ConnectorsPill
            working={props.model.view.submit.stopping()}
            month={onTheMonth(props.model.model.selection.current())}
            onClose={props.model.restoreFocus}
          />
        }
      >
        <AgentPill startIn={props.model.startIn} onClose={props.model.restoreFocus} />
      </Show>
      {/* Another program has its own models: what is chosen here would not count there. */}
      <Show when={!props.model.startIn?.current()}>
        <ModelPill
          model={props.model.model.selection}
          name={props.name}
          busy={props.busy}
          onClose={props.model.restoreFocus}
        />
        <ThinkPill model={props.model.model.selection} onClose={props.model.restoreFocus} />
        <FullPill model={props.model.model.selection} />
      </Show>
    </>
  )
}

function AgentPill(props: { startIn?: StartIn; onClose: () => void }) {
  const t = useT()
  const local = useLocal()
  const data = useData()
  const place = useWorkspaceLocation()
  const name = useAgentName()

  const known = (id: string) =>
    data.location.agent.list({ directory: place().directory })?.find((agent) => agent.id === id)

  const current = () => local.agent.current()?.name ?? "build"
  const program = () => props.startIn?.current()
  const who = () => program()?.name ?? name(current(), known(current())?.name)

  return (
    <PopPill
      name="agent"
      width={360}
      label={t("openrho.box.agent", { name: who() })}
      onClose={props.onClose}
      pill={
        <>
          <Show when={program()} fallback={<AgentFace id={current()} />}>
            <Glyph name="terminal" small />
          </Show>
          <span class="or-pill-agent">{who()}</span>
          <Glyph name="down" small />
        </>
      }
      menu={(close) => (
        <>
          <PopLabel>{t("openrho.box.who")}</PopLabel>
          <For each={local.agent.list()}>
            {(agent) => (
              <PopRow
                icon={<AgentFace id={agent.name} />}
                title={name(agent.name, known(agent.name)?.name)}
                detail={agentPurpose(t, agent.name) ?? known(agent.name)?.description}
                on={!program() && agent.name === current()}
                onPick={() => {
                  props.startIn?.pick(undefined)
                  local.agent.set(agent.name)
                  close()
                }}
              />
            )}
          </For>
          <hr />
          <PopRow
            icon={<Glyph name="plus" />}
            title={t("openrho.agents.make")}
            onPick={() => {
              close()
              goTo("agents", "new")
            }}
          />
          <Show when={props.startIn?.programs().length}>
            <PopLabel>{t("openrho.startIn.title")}</PopLabel>
            <For each={props.startIn!.programs()}>
              {(item) => (
                <PopRow
                  icon={<Glyph name="terminal" />}
                  title={item.name}
                  detail={t("openrho.startIn.where")}
                  on={program()?.id === item.id}
                  onPick={() => {
                    props.startIn!.pick(item.id)
                    close()
                  }}
                />
              )}
            </For>
            <p class="rb-note or-pop-note">{t("openrho.startIn.rules")}</p>
          </Show>
        </>
      )}
    />
  )
}

function ModelPill(props: { model: Selection; name: string; busy: boolean; onClose: () => void }) {
  const t = useT()
  const workspace = useWorkspaceLocation()
  const pays = useWhoPays(() => workspace().directory)
  const current = () => props.model.standard?.() ?? props.model.current()
  const maker = () => makerOf(current()?.name, current()?.id) ?? current()?.provider.name

  return (
    <PopPill
      name="model"
      width={470}
      label={[t("openrho.box.model", { name: props.name }), current() && pays.words(current()!.provider)]
        .filter(Boolean)
        .join(". ")}
      class="or-pill-model"
      onClose={props.onClose}
      pill={
        <>
          <Show when={!props.busy && maker()}>{(name) => <Logo name={name()} />}</Show>
          <span class="or-pill-name">{props.name}</span>
          <Glyph name="down" small />
        </>
      }
      menu={(close) => <ModelList model={props.model} close={close} />}
    />
  )
}

type Filter = "all" | "thinks" | "sees" | "here"

const thinks = (model: Listed) => Object.keys(model.variants ?? {}).length > 0 || model.capabilities.reasoning

const FILTERS: Readonly<Record<Filter, (model: Listed) => boolean>> = {
  all: () => true,
  thinks,
  sees: (model) => model.capabilities.input.image,
  here: (model) => ON_THIS_COMPUTER.has(model.provider.id),
}

function ModelList(props: { model: Selection; close: () => void }) {
  const t = useT()
  const language = useLanguage()
  const workspace = useWorkspaceLocation()
  const pays = useWhoPays(() => workspace().directory)
  const side = useChatSide()
  const [query, setQuery] = createSignal("")
  const [filter, setFilter] = createSignal<Filter>("all")
  const current = () => props.model.standard?.() ?? props.model.current()

  const key = (model: Listed) => ({ providerID: model.provider.id, modelID: model.id })

  const starred = (model: Listed) =>
    props.model.favorite.list().some((item) => item.id === model.id && item.provider.id === model.provider.id)

  // As they were when the list opened: a star pressed now must not move the rows under the pointer.
  const onTop = untrack(() => props.model.favorite.list().map((model) => `${model.provider.id}/${model.id}`))
  const place = (model: Listed) => onTop.indexOf(`${model.provider.id}/${model.id}`)

  const found = createMemo(() => {
    const words = query().trim().toLowerCase().split(/\s+/)

    return props.model.list().filter(
      (model) =>
        // What was switched off in the list of models is still found by its name.
        (query().trim() || props.model.visible({ providerID: model.provider.id, modelID: model.id })) &&
        FILTERS[filter()](model) &&
        words.every((word) => `${model.name} ${model.id} ${model.provider.name}`.toLowerCase().includes(word)),
    )
  })

  const favorites = createMemo(() =>
    found()
      .filter((model) => place(model) >= 0)
      .toSorted((left, right) => place(left) - place(right)),
  )

  // A name the search does not find may still be one the provider answers to.
  const providers = useProviders(() => workspace().directory)
  const named = useNamedModels(() => workspace().directory)
  const [trying, setTrying] = createStore<{ busy: boolean; refusal?: Refusal }>({ busy: false })
  const gone = { value: false }
  onCleanup(() => (gone.value = true))
  const word = () => (/\s/.test(query().trim()) ? "" : query().trim())

  const could = () =>
    providers
      .connected()
      .filter(
        (provider) =>
          !isOurs(provider.id) &&
          !ON_THIS_COMPUTER.has(provider.id) &&
          (provider.id !== "opencode" || Object.values(provider.models).some((model) => model.cost?.input)),
      )

  const anyway = async (providerID: string) => {
    const name = word()

    if (!name || trying.busy) return
    setTrying({ busy: true, refusal: undefined })
    const refusal = await named.add(providerID, name)

    // The list was closed while the model was tried: nothing is chosen behind the person's back.
    if (gone.value) return
    setTrying({ busy: false, refusal })

    if (refusal) return
    props.model.set({ providerID, modelID: name }, { recent: true })
    props.close()
  }

  const groups = createMemo(() => {
    const rest = found().filter((model) => place(model) < 0)

    return [...Map.groupBy(rest, (model) => model.provider.id).values()].toSorted((left, right) => {
      const rank = (model: Listed) => (isOurs(model.provider.id) ? 0 : ON_THIS_COMPUTER.has(model.provider.id) ? 2 : 1)

      return rank(left[0]) - rank(right[0]) || left[0].provider.name.localeCompare(right[0].provider.name)
    })
  })

  const detail = (model: Listed) => {
    const free = side.side() === "chat" && onTheMonth(model)

    const price = free
      ? t("openrho.freeChat.model")
      : ON_THIS_COMPUTER.has(model.provider.id)
        ? t("openrho.box.freeHere", { name: model.provider.name })
        : model.cost && (model.cost.input || model.cost.output)
          ? t("openrho.box.price", { input: dollars(model.cost.input), output: dollars(model.cost.output) })
          : undefined

    const context = model.limit.context
      ? t("openrho.box.context", { count: tokens(model.limit.context, language.intl()) })
      : undefined

    const talks = model.capabilities.toolcall ? undefined : t("openrho.box.onlyTalks")

    return [talks, price, context].filter(Boolean).join(". ")
  }

  const row = (model: Listed, whose?: string) => (
    <div class="or-pick">
      <PopRow
        icon={<Logo name={makerOf(model.name, model.id) ?? model.provider.name} />}
        title={model.name}
        detail={[whose, detail(model)].filter(Boolean).join(". ")}
        on={current()?.id === model.id && current()?.provider.id === model.provider.id}
        end={
          <span class="or-marks">
            <Show when={thinks(model)}>
              <span title={t("openrho.box.thinks")}>
                <Glyph name="brain" small />
              </span>
            </Show>
            <Show when={model.capabilities.input.image}>
              <span title={t("openrho.box.sees")}>
                <Glyph name="eye" small />
              </span>
            </Show>
          </span>
        }
        onPick={() => {
          props.model.set(key(model), { recent: true })
          props.close()
        }}
      />
      <button
        type="button"
        class="or-star"
        aria-pressed={starred(model)}
        aria-label={t("openrho.box.star", { name: model.name })}
        title={t(starred(model) ? "openrho.box.star.off" : "openrho.box.star.on")}
        onClick={() => props.model.favorite.toggle(key(model))}
      >
        <Glyph name="star" small />
      </button>
    </div>
  )

  const chip = (id: Filter, label: string, icon?: "brain" | "eye") => (
    <button type="button" class="rb-chip or-chip" aria-pressed={filter() === id} onClick={() => setFilter(id)}>
      <Show when={icon}>{(name) => <Glyph name={name()} small />}</Show>
      {label}
    </button>
  )

  return (
    <>
      <div class="or-pop-top">
        <Find
          label={t("openrho.box.find")}
          value={query()}
          onInput={(value) => {
            setQuery(value)
            setTrying("refusal", undefined)
          }}
        />
        <div class="or-row or-chips">
          {chip("all", t("openrho.box.all"))}
          {chip("thinks", t("openrho.box.thinks"), "brain")}
          {chip("sees", t("openrho.box.sees"), "eye")}
          {chip("here", t("openrho.box.here"))}
        </div>
      </div>
      <Show when={!found().length}>
        <p class="rb-note or-pop-note">{t(filter() === "here" ? "openrho.box.noneHere" : "openrho.box.none")}</p>
      </Show>
      <Show when={!found().length && filter() !== "here" && word()}>
        <For each={could()}>
          {(provider) => (
            <PopRow
              icon={<Glyph name="plus" />}
              title={t("openrho.box.anyway")}
              detail={
                could().length > 1 ? t("openrho.box.anyway.with", { name: word(), provider: provider.name }) : word()
              }
              onPick={() => void anyway(provider.id)}
            />
          )}
        </For>
      </Show>
      <Show when={trying.busy}>
        <p class="rb-note or-pop-note" role="status">
          {t("openrho.box.trying")}
        </p>
      </Show>
      <Show when={trying.refusal}>{(refusal) => <Refused refusal={refusal()} />}</Show>
      <Show when={favorites().length}>
        <PopLabel>{t("openrho.box.favorites")}</PopLabel>
        <For each={favorites()}>{(model) => row(model, providerName(model.provider))}</For>
      </Show>
      <For each={groups()}>
        {(models) => (
          <>
            <PopLabel>
              {ON_THIS_COMPUTER.has(models[0].provider.id) ? t("openrho.box.here") : providerName(models[0].provider)}
            </PopLabel>
            {/* Each free row says so itself; "from your credit" above it would say the opposite. */}
            <Show when={side.side() !== "chat" || !models.some(onTheMonth)}>
              <p class="or-pays">{pays.words(models[0].provider)}</p>
            </Show>
            <For each={models}>{(model) => row(model)}</For>
          </>
        )}
      </For>
      <hr />
      <PopRow
        icon={<Glyph name="plus" />}
        title={t("openrho.box.addProvider")}
        onPick={() => {
          props.close()
          goTo("keys")
        }}
      />
      <PopRow
        icon={<Glyph name="plus" />}
        title={t("openrho.own.title")}
        onPick={() => {
          props.close()
          goTo("keys", "own")
        }}
      />
    </>
  )
}

function ThinkPill(props: { model: Selection; onClose: () => void }) {
  const t = useT()
  const model = () => props.model.current()
  // No levels, no pill: a model of an address we know nothing of gets no guess.
  const levels = createMemo(() => sortLevels(props.model.variant.list()))
  const best = () => bestLevel(levels(), model()?.defaultVariant)
  const current = () => props.model.variant.current() ?? model()?.defaultVariant

  const word = (level: string | undefined) => {
    if (!level) return t("openrho.box.level.own")
    const known = levelWord(level)

    return known ? t(`openrho.box.level.${known}`) : level[0].toUpperCase() + level.slice(1)
  }

  return (
    <Show when={levels().length > 1}>
      <PopPill
        name="think"
        width={300}
        label={t("openrho.box.thinking", { level: word(current()) })}
        onClose={props.onClose}
        pill={
          <>
            <Glyph name="brain" small />
            <span class="or-pill-level">{word(current())}</span>
            <Glyph name="down" small />
          </>
        }
        menu={(close) => (
          <>
            <PopLabel>{t("openrho.box.howLong", { name: model()?.name ?? "" })}</PopLabel>
            <For each={levels()}>
              {(level) => (
                <PopRow
                  title={word(level)}
                  detail={
                    plainSwitch(levels())
                      ? t(level === "on" ? "openrho.box.level.on.text" : "openrho.box.level.off.text")
                      : undefined
                  }
                  on={level === current()}
                  end={
                    <Show when={level === best()}>
                      <span class="rb-note">{t("openrho.box.recommended")}</span>
                    </Show>
                  }
                  onPick={() => {
                    props.model.variant.set(level)
                    close()
                  }}
                />
              )}
            </For>
            <hr />
            <p class="rb-note or-pop-note">{t(plainSwitch(levels()) ? "openrho.box.paid" : "openrho.box.longer")}</p>
          </>
        )}
      />
    </Show>
  )
}

/** The words of one point in the list. */
export function pointWord(t: ReturnType<typeof useT>, count: (value: number) => string, point: Point) {
  if (point.at === undefined) return t("openrho.sumUp.usual", { count: count(point.shown ?? 0) })

  if (point.at !== point.shown) return t("openrho.sumUp.latest", { count: count(point.shown ?? 0) })

  return count(point.at)
}

/** How full the chat is. A model that does not say how much it holds shows nothing: there is no share of an unknown. */
function FullPill(props: { model: Selection }) {
  const t = useT()
  const language = useLanguage()
  const layout = useSessionLayout()
  const data = useData()
  const sdk = useServerSDK()
  const messages = () => (layout.params.id ? data.session.message.list(layout.params.id) : [])
  const sums = createSumUpSetting()
  const [picking, setPicking] = createSignal(false)

  const total = createMemo(() => {
    const id = layout.params.id
    const last = id && lastAssistantWithUsage(messages(), data.session.get(id)?.revert?.messageID)

    if (!last) return 0
    const used = last.tokens

    return used.input + used.output + used.reasoning + used.cache.read + used.cache.write
  })

  const holds = () => props.model.current()?.limit.context ?? 0
  const share = (count: number) => Math.min(100, (count / holds()) * 100)
  const percent = () => Math.max(1, Math.round(share(total())))
  const count = (value: number) => tokens(value, language.intl())
  const model = () => props.model.current()

  const now = () => {
    const current = model()

    return current && pointNow(current, sums.settings())
  }

  const sumUp = async (close: () => void) => {
    const id = layout.params.id

    close()

    if (!id) return

    try {
      await sdk.api.session.compact({ sessionID: id })
    } catch (error) {
      showToast({ variant: "error", title: formatServerError(error, language.t) })
    }
  }

  return (
    <Show when={total() > 0 && holds() > 0}>
      <PopPill
        name="full"
        width={340}
        class="or-pill-full"
        onClose={() => setPicking(false)}
        label={t("openrho.box.full", { percent: percent() })}
        pill={
          <>
            <i>
              <b style={{ width: `${percent()}%` }} />
            </i>
            <span class="or-num">{percent()}%</span>
          </>
        }
        menu={(close) => {
          const parts = () => shares(messages(), total())

          const rows = () =>
            [
              ["said", parts().said, 1],
              ["files", parts().files, 0.7],
              ["skills", parts().skills, 0.45],
              ["pictures", parts().pictures, 0.25],
            ] as const

          return (
            <div class="or-full">
              <PopLabel>{t("openrho.box.full", { percent: percent() })}</PopLabel>
              <div class="or-full-bar">
                <For each={rows()}>{(row) => <i style={{ width: `${share(row[1])}%`, opacity: row[2] }} />}</For>
                <Show when={now()?.shown}>{(at) => <s style={{ "inset-inline-start": `${share(at())}%` }} />}</Show>
              </div>
              <For each={rows().filter((row) => row[1] >= 1)}>
                {(row) => (
                  <div class="rb-kv">
                    <span>
                      <u style={{ opacity: row[2] }} />
                      {t(`openrho.box.full.${row[0]}`)}
                    </span>
                    <b class="or-num">{count(row[1])}</b>
                  </div>
                )}
              </For>
              <div class="rb-kv or-total">
                <span>{t("openrho.box.full.together", { count: count(holds()) })}</span>
                <b class="or-num">{count(total())}</b>
              </div>
              <Show when={now()}>
                {(point) => (
                  <button
                    type="button"
                    class="or-full-more"
                    aria-expanded={picking()}
                    onClick={() => setPicking((open) => !open)}
                  >
                    {t("openrho.sumUp.at", { count: count(point().shown ?? 0) })}
                  </button>
                )}
              </Show>
              <Show when={picking() && model()}>
                {(model) => (
                  <div
                    class="or-full-points"
                    role="group"
                    aria-label={t("openrho.sumUp.title", { name: model().name })}
                  >
                    <For each={points(model(), sums.settings())}>
                      {(point) => (
                        <PopRow
                          title={pointWord(t, count, point)}
                          detail={point.pricier ? t("openrho.sumUp.pricier") : undefined}
                          on={point.at === now()?.at}
                          onPick={() => {
                            sums.choose(model(), point)
                            setPicking(false)
                          }}
                        />
                      )}
                    </For>
                  </div>
                )}
              </Show>
              <div class="or-row">
                <span class="rb-note rb-grow">{t("openrho.box.full.itself")}</span>
                <Button small onClick={() => void sumUp(close)}>
                  {t("openrho.box.full.now")}
                </Button>
              </div>
              <button
                type="button"
                class="or-full-more"
                onClick={() => {
                  close()

                  if (layout.params.id) askSide(layout.params.id, "usage")
                }}
              >
                {t("openrho.box.full.more")}
              </button>
            </div>
          )
        }}
      />
    </Show>
  )
}
