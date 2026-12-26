import { createResource, createSignal, Match, Show, Switch, type JSX, type ParentProps } from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import { base64 } from "@/voice-read/clones"
import { useBuy } from "../buy"
import { pays, rest } from "../guard/big"
import { Back, Button } from "../kit"
import { useRhobear } from "../shared"
import { useT } from "../use-t"
import { chargedOf, needsCredit, priceWords, tooLittle, type ToolName, type ToolStates } from "./model"
import type { Made, Part } from "./run"

/** What every screen is given: the tools as they stand, who pays, and how to read that again. */
export type Desk = {
  states: NonNullable<ToolStates>
  /** Counts up whenever what is left may have changed. */
  spent: number
  refresh: () => void
  /** Back to all tools. */
  back: () => void
}

/**
 * A tool's own page: what it made fills it, and one bar to say what comes next floats on it. Before anything is made the
 * name and the bar stand in the middle.
 */
export function Room(
  props: ParentProps<{
    desk: Desk
    name: string
    line: string
    idle: boolean
    actions?: JSX.Element
    stage?: JSX.Element
  }>,
) {
  const t = useT()

  return (
    <section class="or-room" data-idle={props.idle || undefined} aria-label={props.name}>
      <div class="or-room-top">
        <Back to={t("openrho.tools.back")} onClick={props.desk.back} />
        <Show when={!props.idle}>
          <span class="or-row">{props.actions}</span>
        </Show>
      </div>
      <Show
        when={props.idle}
        fallback={
          <>
            <h2 class="or-room-name">{props.name}</h2>
            <div class="or-room-stage">{props.stage}</div>
          </>
        }
      >
        <header class="or-room-first">
          <h2>{props.name}</h2>
          <p>{props.line}</p>
        </header>
      </Show>
      <div class="or-room-bar">{props.children}</div>
    </section>
  )
}

export const stateOf = (desk: Desk, tool: ToolName) => desk.states.find((state) => state.tool === tool)

/**
 * The price, who pays and what is left, then the press itself. Credit that alone is too little offers more beside it: a
 * plan of ours this window does not know of may pay all the same, and the cloud refuses before it does anything.
 */
export function Go(
  props: ParentProps<{ desk: Desk; tool: ToolName; part: Part; ready: boolean; onPress: () => void; name: string }>,
) {
  const t = useT()
  const language = useLanguage()
  const buy = useBuy()
  const state = () => stateOf(props.desk, props.tool)
  const rhobear = useRhobear()

  // A plan pays only for what it covers whole, so who pays is asked with this tool's own price.
  const [paying] = createResource(
    () => ({ price: state()?.price, spent: props.desk.spent }),
    async ({ price }) => (await rhobear.tools.purse({ price }).catch(() => null)) ?? undefined,
  )

  const short = () => tooLittle(paying.latest, state()?.price)

  const purse = () => {
    const now = paying.latest

    const facts = {
      purse: now?.kind,
      left: now?.left,
      unit: now?.unit,
      calls: now?.calls,
      planFirst: now?.planFirst,
    }

    const words = { number: (value: number) => new Intl.NumberFormat(language.intl()).format(value) }
    // Only the plan's credits and the wallet were read. What other plans of ours cover is taken before the wallet.
    const who = now?.kind === "credit" ? t("openrho.tools.pays") : pays(facts, t, {})

    return now ? `${who} · ${rest(facts, t, words)}` : who
  }

  return (
    <Show
      when={state()?.ready}
      fallback={
        <p class="or-lead" role="status">
          {t("openrho.tools.off", { name: props.name })}
        </p>
      }
    >
      {/* While nobody knows whether the last press was done, a new one could pay twice: it is asked for in Outcome. */}
      <Show when={props.part.run().at !== "unsure"}>
        <div class="or-room-go">
          <span class="or-lead or-num">
            <Show when={short()}>{t("openrho.tools.short")} </Show>
            {state()?.price === undefined
              ? t("openrho.tools.cost.unknown")
              : t("openrho.tools.cost", { price: priceWords(state()!.price!) })}
            {" · "}
            {purse()}
          </span>
          <Show when={short()}>
            <Button onClick={() => buy("credit", undefined, props.desk.refresh)}>{t("openrho.tools.addCredit")}</Button>
          </Show>
          <Button
            kind="primary"
            type="submit"
            disabled={!props.ready}
            busy={props.part.run().at === "working"}
            onClick={props.onPress}
          >
            {props.children}
          </Button>
        </div>
      </Show>
    </Show>
  )
}

/**
 * What came of the press: working, refused in the cloud's words, no answer, or the result. What was made before stays
 * under a refusal and a lost answer: it was paid for.
 */
export function Outcome(props: {
  desk: Desk
  part: Part
  wait?: string
  mark: string
  children: (made: Made) => JSX.Element
}) {
  const t = useT()
  const buy = useBuy()

  const at = <K extends string>(kind: K) => {
    const run = props.part.run()

    // SAFETY: `at` names one member of Run, and it was just compared.
    return run.at === kind ? (run as Extract<typeof run, { at: K }>) : undefined
  }

  const charged = () => chargedOf(props.part.made()?.result ?? {})

  return (
    <>
      <Switch>
        <Match when={at("working")}>
          <div class="or-room-wait" role="status">
            <img src={props.mark} alt="" />
            <b>{t("openrho.tools.working")}</b>
            <Show when={props.wait}>
              <span class="or-lead">{props.wait}</span>
            </Show>
          </div>
        </Match>
        <Match when={at("refused")}>
          {(run) => (
            <div class="or-card or-room-said" role="alert">
              <span>{run().message}</span>
              <Show when={needsCredit(run())}>
                <div class="or-row">
                  <Button kind="primary" onClick={() => buy("credit", undefined, props.desk.refresh)}>
                    {t("openrho.tools.addCredit")}
                  </Button>
                </div>
              </Show>
            </div>
          )}
        </Match>
        <Match when={at("unsure")}>
          <div class="or-card or-room-said" role="alert">
            <span>{t("openrho.tools.unsure")}</span>
            <div class="or-row">
              <Button kind="primary" onClick={props.part.again}>
                {t("openrho.tools.askAgain")}
              </Button>
              <Button onClick={props.part.leave}>{t("openrho.tools.startNew")}</Button>
            </div>
          </div>
        </Match>
      </Switch>
      <Show when={props.part.run().at !== "working" && props.part.made()} keyed>
        {(made) => (
          <section class="or-room-made" aria-live="polite">
            {props.children(made)}
            <Show when={at("done") && charged()}>
              {(price) => (
                <p class="or-lead or-num or-room-cost">{t("openrho.tools.charged", { price: priceWords(price()) })}</p>
              )}
            </Show>
          </section>
        )}
      </Show>
    </>
  )
}

/** Keeps a file of ours on this computer. Where the window may not read it, the person's own browser opens it. */
export function Save(props: ParentProps<{ url: string; name: string }>) {
  const platform = usePlatform()
  const [busy, setBusy] = createSignal(false)

  const save = async () => {
    setBusy(true)

    const file = await fetch(props.url)
      .then((answer) => (answer.ok ? answer.blob() : undefined))
      .catch(() => undefined)

    setBusy(false)

    if (!file) return platform.openExternal(props.url)
    const url = URL.createObjectURL(file)
    const link = document.createElement("a")
    link.href = url
    link.download = props.name
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 10_000)
  }

  return (
    <Button small busy={busy()} onClick={() => void save()}>
      {props.children}
    </Button>
  )
}

export type Picked = { name: string; data: string; type: string }

export const shown = (file: Picked) => `data:${file.type};base64,${file.data}`

/** A file from this computer. Nothing is sent before the person presses the tool's own button. */
export function PickFile(props: {
  label: string
  accept: string
  max: number
  /** While the last one is worked on, or nobody knows whether it was, another could not be told from it. */
  busy: boolean
  value: Picked | undefined
  onPick: (file: Picked | undefined) => void
}) {
  const t = useT()
  const [problem, setProblem] = createSignal("")
  let latest = 0

  const pick = async (file: File | undefined) => {
    const turn = ++latest
    setProblem("")
    props.onPick(undefined)

    if (!file) return

    if (file.size > props.max)
      return setProblem(t("openrho.tools.file.big", { size: Math.floor(props.max / 1_000_000) }))
    const bytes = await file.arrayBuffer().catch(() => undefined)

    // A second choice made while the first was read is the one that counts.
    if (turn !== latest) return

    if (!bytes?.byteLength) return setProblem(t("openrho.tools.file.failed"))
    props.onPick({ name: file.name, type: file.type, data: base64(new Uint8Array(bytes)) })
  }

  return (
    <label class="or-room-pick">
      <span class="or-row or-tool-file">
        <input
          type="file"
          accept={props.accept}
          disabled={props.busy}
          onChange={(event) => void pick(event.currentTarget.files?.[0])}
        />
        <span class="rb-btn" aria-hidden="true">
          {props.label}
        </span>
        <Show when={props.value?.type.startsWith("image/") && props.value}>
          {(file) => <img class="or-room-thumb" src={shown(file())} alt="" />}
        </Show>
        <small class="rb-ell">{props.value?.name}</small>
      </span>
      <Show when={problem()}>
        <small class="or-bad" role="alert">
          {problem()}
        </small>
      </Show>
    </label>
  )
}
