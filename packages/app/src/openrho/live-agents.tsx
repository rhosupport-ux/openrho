import { createMemo, createSignal, For, onCleanup, Show } from "solid-js"
import { getFilename } from "@openrho/util/path"
import { relativeTime } from "@/automations/format"
import { useLanguage } from "@/runtime/i18n/language"
import { useData, useServer } from "@/runtime/server/current"
import { formatServerError } from "@/runtime/server/errors"
import { useGlobal } from "@/runtime/server/runtime"
import { useSettings } from "@/settings/model"
import { useCommand } from "@/shell/commands/command"
import { playSoundById } from "@/shell/notifications/sound"
import { showToast } from "@/shell/notifications/toast"
import { useTabs } from "@/shell/tabs/tabs"
import { useHandoff } from "./handoff-command"
import { Button, Line, List, Section, Toggle } from "./kit"
import {
  barRows,
  NAMES,
  newlyAsking,
  opens,
  planLine,
  planName,
  sortedPlans,
  split,
  type LiveAgent,
  type LivePlan,
  over,
} from "./live-agents-model"
import { whyWords } from "./why"
import openaiLight from "./live-marks/OAI_OpenAI-Blossom_Black.svg"
import openaiNight from "./live-marks/OAI_OpenAI-Blossom_White.svg"
import { useT, type T } from "./use-t"
import { StateSymbol } from "./state-symbol"
import "./live-agents.css"

const EVERY_MS = 10_000

const RING = "openrho.live-agents.ring"

const ringing = () => localStorage.getItem(RING) === "on"

/** Asks the engine on this computer who is at work, again and again while the screen that shows it is up. */
function useLive(changed?: (before: readonly LiveAgent[] | undefined, after: readonly LiveAgent[]) => void) {
  const server = useServer()
  const [live, setLive] = createSignal<{ agents: readonly LiveAgent[]; plans: readonly LivePlan[]; at: number }>()
  let asking = false

  const ask = () => {
    if (asking || !server.isLocal) return
    asking = true
    void server.ctx.sdk.api.experimental.harness
      .live()
      .then((next) => {
        changed?.(live()?.agents, next.agents)
        setLive({ agents: next.agents, plans: next.plans, at: Date.now() })
      })
      // An older engine or a lost connection: the last answer goes once it is no longer news.
      .catch(() => setLive((last) => (last && Date.now() - last.at < 3 * EVERY_MS ? last : undefined)))
      .finally(() => (asking = false))
  }

  ask()
  const timer = setInterval(ask, EVERY_MS)
  onCleanup(() => clearInterval(timer))

  return live
}

/** A time today as the clock, any other day with its name. */
function when(at: number) {
  const date = new Date(at)
  const today = date.toDateString() === new Date().toDateString()

  return date.toLocaleString([], { weekday: today ? undefined : "short", hour: "numeric", minute: "2-digit" })
}

/** The owner's mark where their rules allow it, our letter where they do not. */
function Mark(props: { harness: LiveAgent["harness"]; small?: boolean }) {
  return (
    <span class="or-live-mark" classList={{ "or-live-small": props.small }} aria-hidden="true">
      <Show when={props.harness === "codex"} fallback={<span class="or-live-letter">{NAMES[props.harness][0]}</span>}>
        <img class="or-live-light" src={openaiLight} alt="" />
        <img class="or-live-night" src={openaiNight} alt="" />
      </Show>
    </span>
  )
}

/** Who, where, and where it stands, as one line. */
function useWhere() {
  const t = useT()
  const language = useLanguage()

  return (agent: LiveAgent) =>
    [
      NAMES[agent.harness],
      getFilename(agent.project),
      // SAFETY: whyWords only names words that are in our own list.
      whyWords(agent, (key, values) => language.t(key as Parameters<typeof language.t>[0], values), when),
      // Its state is all the file says of a pull request, so it is named, not judged.
      agent.pr ? t("openrho.live.pr", { number: agent.pr.number }) : undefined,
      over(agent) ? relativeTime(agent.updatedAt, language) : undefined,
    ]
      .filter(Boolean)
      .join(" · ")
}

export function planWords(t: T, plan: LivePlan) {
  if (plan.leftPercent === undefined) return t("openrho.live.plan.unknown")

  if (plan.leftPercent === 0) return t("openrho.live.plan.used")

  return t("openrho.live.plan.left", { percent: plan.leftPercent })
}

/** Opens a found session as a chat here, or finds the chat it already became. */
function useOpen(done: () => void) {
  const server = useServer()
  const tabs = useTabs()
  const data = useData()

  // The app takes a chat it hears is new to be empty. One brought over arrives full, so read it before showing it.

  const load = async (id: string) => {
    for (let tries = 0; tries < 3 && data.session.message.list(id).length === 0; tries++) {
      if (tries) await new Promise((resolve) => setTimeout(resolve, 500))
      data.session.evict(id)
      await data.session.message.sync(id)
    }
  }

  return (agent: LiveAgent) => {
    void server.ctx.sdk.api.experimental.harness
      .import({ ids: [agent.id] })
      .then(async (report) => {
        const sessionId = report.imported[0]?.sessionID ?? report.skipped[0]?.sessionID

        if (!sessionId) throw new Error(report.failed[0]?.error ?? agent.id)
        await load(sessionId)
        done()
        tabs.select(tabs.addSessionTab({ server: server.key, sessionId }))
      })
      .catch((error) => showToast({ variant: "error", title: formatServerError(error) }))
  }
}

/** The left bar's part: up to three at work, and the one plan figure that matters most. */
export function LiveAgentsBar(props: { open: () => void; close: () => void }) {
  const t = useT()
  const noticeRules = useGlobal().noticeRules
  const settings = useSettings()
  const command = useCommand()
  const open = useOpen(() => props.close())
  const where = useWhere()

  const live = useLive((before, after) => {
    if (ringing() && !noticeRules.quiet() && newlyAsking(before, after)) void playSoundById(settings.sounds.agent())
  })

  const rows = createMemo(() => barRows(live()?.agents ?? [], Date.now()))
  const plan = createMemo(() => planLine(live()?.plans ?? [], Date.now()))
  const go = (agent: LiveAgent) => (opens(agent) ? open(agent) : props.open())

  // The keyboard's way in: every agent is a line in the command list.
  command.register("openrho-live-agents", () =>
    (live()?.agents ?? []).filter(opens).map((agent) => ({
      id: `openrho.live.${agent.id}`,
      title: `${t("openrho.live.open")}: ${agent.title ?? t("openrho.live.untitled")}`,
      description: where(agent),
      category: t("openrho.live.title"),
      onSelect: () => open(agent),
    })),
  )

  return (
    <Show when={rows().shown.length || plan()}>
      <div class="or-live-bar" role="group" aria-label={t("openrho.live.title")}>
        <button type="button" class="or-live-row rb-label" onClick={() => props.open()}>
          {t("openrho.live.title")}
        </button>
        <For each={rows().shown}>
          {(agent) => (
            <button type="button" class="or-live-row" onClick={() => go(agent)}>
              <b class="rb-ell">
                <StateSymbol state={agent.state} label={t(`openrho.why.${agent.state}`)} />
                {agent.title ?? t("openrho.live.untitled")}
              </b>
              <small class="rb-ell">
                <Mark harness={agent.harness} small />
                {where(agent)}
              </small>
            </button>
          )}
        </For>
        <Show when={rows().more}>
          {(more) => (
            <button type="button" class="or-live-row" onClick={() => props.open()}>
              <small>{t("openrho.live.more", { count: more() })}</small>
            </button>
          )}
        </Show>
        <Show when={plan()}>
          {(line) => (
            <button type="button" class="or-live-row" onClick={() => props.open()}>
              <small>
                {planName(line(), live()?.plans ?? [])}: {planWords(t, line())}
                {line().resetsAt ? `, ${t("openrho.live.plan.fresh", { when: when(line().resetsAt!) })}` : ""}
                {` · ${t("openrho.live.plan.read", { when: when(line().asOf) })}`}
              </small>
            </button>
          )}
        </Show>
      </div>
    </Show>
  )
}

/** The Agents page's part: everybody, every plan window, and the two ways in. */
export function LiveAgentsSection(props: { close: () => void }) {
  const t = useT()
  const live = useLive()
  const open = useOpen(props.close)
  const handoff = useHandoff()
  const [ring, setRing] = createSignal(ringing())
  const where = useWhere()
  const agents = () => live()?.agents ?? []
  const parts = createMemo(() => split(agents(), Date.now()))
  const plans = createMemo(() => sortedPlans(live()?.plans ?? [], Date.now()))

  const unplanned = () =>
    (["claude", "codex", "kimi", "grok"] as const).filter(
      (name) => agents().some((a) => a.harness === name) && !plans().some((plan) => plan.harness === name),
    )

  const finish = (agent: LiveAgent) => handoff(agent.project, agent.title ?? "")

  const rows = (list: readonly LiveAgent[]) => (
    <List>
      <For each={list}>
        {(agent) => (
          <Line
            icon={<Mark harness={agent.harness} />}
            title={agent.title ?? t("openrho.live.untitled")}
            detail={where(agent)}
            end={
              <>
                <StateSymbol state={agent.state} label={t(`openrho.why.${agent.state}`)} />
                <Show when={agent.state !== "works" && agent.project}>
                  <Button small kind="primary" onClick={() => finish(agent)}>
                    {t("openrho.live.finish")}
                  </Button>
                </Show>
                <Show when={opens(agent)}>
                  <Button small onClick={() => open(agent)}>
                    {t("openrho.live.open")}
                  </Button>
                </Show>
              </>
            }
          />
        )}
      </For>
    </List>
  )

  return (
    <Show when={agents().length || plans().length}>
      <Show when={plans().length || unplanned().length}>
        <Section label={t("openrho.live.plans")}>
          <List>
            <For each={plans()}>
              {(plan) => (
                <Line
                  icon={<Mark harness={plan.harness} />}
                  title={`${planName(plan, plans())} · ${t(`openrho.live.window.${plan.window}`)}`}
                  detail={[
                    plan.resetsAt ? t("openrho.live.plan.fresh", { when: when(plan.resetsAt) }) : undefined,
                    t("openrho.live.plan.read", { when: when(plan.asOf) }),
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                  bad={plan.leftPercent === 0}
                  end={
                    <span class="or-live-meter">
                      <Show when={plan.leftPercent !== undefined}>
                        <progress max={100} value={plan.leftPercent} aria-label={planName(plan, plans())} />
                      </Show>
                      <span>{planWords(t, plan)}</span>
                    </span>
                  }
                />
              )}
            </For>
            <For each={unplanned()}>
              {(name) => (
                <Line icon={<Mark harness={name} />} title={NAMES[name]} detail={t("openrho.live.plan.unknown")} />
              )}
            </For>
          </List>
        </Section>
      </Show>
      <Section
        label={t("openrho.live.title")}
        more={
          <span class="or-live-ring">
            {t("openrho.live.ring")}
            <Toggle
              on={ring()}
              label={t("openrho.live.ring")}
              onChange={(on) => {
                localStorage.setItem(RING, on ? "on" : "off")
                setRing(on)
              }}
            />
          </span>
        }
      >
        {rows(parts().inSight)}
        <Show when={parts().older.length}>
          <details class="or-live-older">
            <summary>{t("openrho.live.older", { count: parts().older.length })}</summary>
            {rows(parts().older)}
          </details>
        </Show>
      </Section>
    </Show>
  )
}
