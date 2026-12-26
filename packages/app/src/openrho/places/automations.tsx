import { createEffect, createMemo, createSignal, For, onCleanup, onMount, Show, untrack, type JSX } from "solid-js"
import { getFilename } from "@openrho/util/path"
import { createAutomationsController, type AutomationItem } from "@/automations/model"
import {
  countdown,
  formatDate,
  lateRunSentence,
  nextRuns,
  nextTime,
  relativeTime,
  totalText,
  triggerLabel,
} from "@/automations/format"
import { automationName, readAnswer, readingPrompt, understand, type Understood } from "@/automations/sentence"
import { EXAMPLES, exampleName, exampleSentence } from "./automation-examples"
import { useLanguage } from "@/runtime/i18n/language"
import { formatServerError } from "@/runtime/server/errors"
import { ServerConnection, useServers } from "@/runtime/server/registry"
import { useServerSDK } from "@/runtime/server/client"
import { useData } from "@/runtime/server/current"
import { useQueryClient } from "@tanstack/solid-query"
import { useAgentName } from "../agent-name"
import { useMachineName } from "../frame"
import { placeOf } from "../keep-running/model"
import { useKeepSheet } from "../keep-running/sheet"
import { useMoves } from "../keep-running/use"
import { goTo, takeWhat } from "../go"
import {
  Back,
  Button,
  Choose,
  Failed,
  Hero,
  Lead,
  Line,
  List,
  Loading,
  Page,
  Picture,
  Section,
  StripEnd,
  Toggle,
} from "../kit"
import { useFolder, useOpenChat } from "../use-folder"
import { useT } from "../use-t"
import ops from "../../../vendor/rhobear-design/parts/place-signs/rb-sign-automations.svg"

type View =
  | { at: "list" }
  | { at: "new"; sentence?: string }
  | { at: "one"; key: string }
  | { at: "change"; key: string }

/** Jobs the agents do by themselves (screens autos, auto-new, autos-none). */
export function AutomationsPlace(props: { close: () => void }) {
  const t = useT()
  const controller = createAutomationsController()
  const wanted = takeWhat()
  const [view, setView] = createSignal<View>(wanted ? { at: "one", key: wanted } : { at: "list" })
  const [now, setNow] = createSignal(Date.now())
  const clock = setInterval(() => setNow(Date.now()), 1_000)
  onCleanup(() => clearInterval(clock))

  const one = () => {
    const now = view()

    return now.at === "one" || now.at === "change"
      ? controller.entries().find((entry) => entry.key === now.key || entry.row.id === now.key)
      : undefined
  }

  // The page reads the selected automation's runs; opening one selects it here too.
  createEffect(() => {
    const current = view()

    if (current.at === "one" || current.at === "change") controller.select(current.key)
  })

  const started = (current: View) => (current.at === "new" ? current.sentence : undefined)

  onMount(() => controller.setShown(true))
  onCleanup(() => controller.setShown(false))

  return (
    <Show
      when={view().at !== "new" && view().at !== "change"}
      fallback={
        <NewAutomation was={one()} start={started(view())} back={() => setView({ at: "list" })} close={props.close} />
      }
    >
      <Show
        when={!one()}
        fallback={
          <OneAutomation
            entry={one()}
            controller={controller}
            back={() => setView({ at: "list" })}
            change={() => {
              const key = one()?.key

              if (key) setView({ at: "change", key })
            }}
          />
        }
      >
        <Show when={controller.entries().length || controller.loading()}>
          <StripEnd>
            <Button small kind="primary" onClick={() => setView({ at: "new" })}>
              {t("automations.new")}
            </Button>
          </StripEnd>
        </Show>
        <Page wide>
          <Show
            when={controller.entries().length}
            fallback={
              <Show when={!controller.loading()} fallback={<Loading />}>
                <Show when={!controller.failed()} fallback={<Failed text={t("automations.failed")} />}>
                  <Hero icon={ops} title={t("openrho.autos.none")} text={t("openrho.autos.none.text")}>
                    <Button kind="primary" onClick={() => setView({ at: "new" })}>
                      {t("automations.new")}
                    </Button>
                  </Hero>
                  <Examples pick={(sentence) => setView({ at: "new", sentence })} />
                </Show>
              </Show>
            }
          >
            <Lead>
              {t("openrho.autos.lead")}{" "}
              <button type="button" class="rb-link" onClick={() => goTo("always-on")}>
                {t("openrho.autos.alwaysOn")}
              </button>
            </Lead>
            <List>
              <For each={controller.entries()}>
                {(entry) => (
                  <AutomationLine
                    entry={entry}
                    controller={controller}
                    open={() => setView({ at: "one", key: entry.key })}
                    now={now()}
                  />
                )}
              </For>
            </List>
          </Show>
        </Page>
      </Show>
    </Show>
  )
}

type Controller = ReturnType<typeof createAutomationsController>

function useWho() {
  const agent = useAgentName()

  return (entry: AutomationItem) => {
    const action = entry.row.action

    if (action.type !== "prompt") return undefined

    return agent(action.to.subagent ?? entry.ctx.data.session.get(action.to.session ?? "")?.agent)
  }
}

/** The job of one that is already there. */
const known = (entry: AutomationItem): Understood | undefined => {
  const { action, trigger } = entry.row

  return action.type === "prompt" && trigger.type !== "event" ? { task: action.prompt, trigger } : undefined
}

const failed = (entry: AutomationItem) => entry.row.status !== "active" && entry.row.lastOutcome === "failed"

function reasonOf(output: string | null | undefined, t: ReturnType<typeof useT>) {
  const first = output?.trim().split("\n")[0]

  if (!first) return t("openrho.autos.failed.silent")

  // The engine names the chat by its id, which says nothing to a person.
  return /\bsession\b.*no longer exists/i.test(first) ? t("openrho.autos.failed.chat") : first.slice(0, 160)
}

function useFailure() {
  const t = useT()
  const language = useLanguage()

  return (entry: AutomationItem) =>
    t(entry.row.lastRunAt ? "openrho.autos.failed" : "openrho.autos.failed.never", {
      time: entry.row.lastRunAt ? relativeTime(entry.row.lastRunAt, language) : "",
      reason: reasonOf(entry.row.lastOutput, t),
    })
}

function AutomationLine(props: { entry: AutomationItem; controller: Controller; open: () => void; now: number }) {
  const t = useT()
  const language = useLanguage()
  const who = useWho()
  const failure = useFailure()
  const row = () => props.entry.row
  const moves = useMoves()
  const openKeep = useKeepSheet()
  const session = () => {
    const { action } = row()

    return action.type === "prompt" ? action.to.session : undefined
  }

  // Its chat works elsewhere, and this timer with it: here it only waits.
  const moved = () => {
    const id = props.entry.server === moves.own() ? session() : undefined
    const found = id ? moves.of(id) : undefined

    return found && placeOf(found) !== "here" ? found : undefined
  }

  const next = () => {
    const away = moved()

    if (away) return t(`openrho.keep.${placeOf(away)}`, { name: away.machine.name })

    if (props.controller.running(props.entry)) return t("automations.status.running")

    if (row().status === "paused")
      return failed(props.entry)
        ? ""
        : t(row().lastOutcome === "stopped" ? "openrho.autos.stopped" : "automations.status.paused")

    if (row().status === "done") {
      if (row().lastOutcome === "expired") return t("automations.status.expired")

      if (row().lastOutcome === "stopped") return t("openrho.autos.stopped")

      return t("openrho.autos.done")
    }

    const due = row().nextDueAt

    if (!due) return t("openrho.autos.waiting")

    if (due - props.now <= 0) return t("openrho.autos.now")

    if (due - props.now < 60 * 60_000) return t("openrho.autos.goesOn", { time: countdown(due, props.now) })

    return t("openrho.autos.next", { time: nextTime(due, language, new Date(props.now)) })
  }

  return (
    <Line
      icon={<Picture src={ops} />}
      title={row().name}
      bad={failed(props.entry)}
      detail={
        failed(props.entry)
          ? failure(props.entry)
          : [props.entry.trigger, props.entry.fromThisChat ? t("openrho.autos.fromThisChat") : who(props.entry)]
              .filter(Boolean)
              .join(", ")
      }
      onOpen={() => (moved() ? openKeep({ sessionID: moved()!.sessionID, title: row().name }) : props.open())}
      end={
        <>
          <Show when={next()}>
            <span class="or-src">{next()}</span>
          </Show>
          <Show
            when={!failed(props.entry)}
            fallback={
              <Button small onClick={() => props.controller.fixInSession(props.entry)}>
                {t("openrho.autos.fix")}
              </Button>
            }
          >
            <Show when={!moved() && row().status !== "done" && row().trigger.type !== "event"}>
              <Button
                small
                disabled={row().status !== "active" || props.controller.running(props.entry)}
                onClick={() => props.controller.update(props.entry, "run")}
              >
                {t("automations.action.runNow")}
              </Button>
            </Show>
          </Show>
          <Show when={!moved() && row().status !== "done"}>
            <Toggle
              on={row().status === "active"}
              label={row().name}
              onChange={(on) => props.controller.update(props.entry, on ? "resume" : "stop")}
            />
          </Show>
        </>
      }
    />
  )
}

/** One we can say back as a sentence: a job in words, on a clock. */
const changeable = (entry: AutomationItem) =>
  entry.row.action.type === "prompt" && !!entry.row.action.to.session && entry.row.trigger.type !== "event"

function OneAutomation(props: {
  entry: AutomationItem | undefined
  controller: Controller
  back: () => void
  change: () => void
}) {
  const t = useT()
  const language = useLanguage()
  const who = useWho()
  // The entry goes the moment it is deleted; the page keeps the last one until it is left.
  const entry = createMemo((last: AutomationItem) => props.entry ?? last, props.entry!)
  const row = () => entry().row
  const servers = useServers()
  const machine = useMachineName()

  const machineName = () => {
    const conn = servers.list.find((item) => ServerConnection.key(item) === entry().server)

    return conn ? machine(conn) : entry().server
  }

  const model = () => {
    const action = row().action

    return action.type === "prompt" ? action.to.model : undefined
  }

  const work = () => {
    const action = row().action

    switch (action.type) {
      case "prompt":
        return action.prompt
      case "code":
        return action.code
      case "shell":
        return action.command
    }
  }

  const chat = () => {
    const action = row().action

    return (action.type === "prompt" ? action.to.session : undefined) ?? row().sessionID
  }

  return (
    <Page>
      <Back to={t("automations.title")} onClick={props.back} />
      <div class="or-head">
        <span class="rb-grow">
          <h2>{row().name}</h2>
        </span>
        <Show when={row().status !== "done"}>
          <Toggle
            on={row().status === "active"}
            label={row().name}
            onChange={(on) => props.controller.update(entry(), on ? "resume" : "stop")}
          />
        </Show>
      </div>
      <List tight>
        <Fact name={t("automations.when")} value={entry().trigger} />
        <Fact name={t("automations.do")} value={work()} />
        <Show when={who(entry())}>{(name) => <Fact name={t("openrho.autos.who")} value={name()} />}</Show>
        <Show when={model()}>{(name) => <Fact name={t("openrho.timer.model")} value={name()} />}</Show>
        <Fact name={t("openrho.jobs.machine")} value={machineName()} />
        <Fact
          name={t("automations.folder")}
          value={getFilename(row().directory) || row().directory}
          whole={row().directory}
        />
        <Fact
          name={t("automations.lastRun")}
          value={
            lateRunSentence(row(), language) ??
            (row().lastRunAt ? relativeTime(row().lastRunAt!, language) : t("automations.neverRun"))
          }
        />
        <Show when={row().runCount > 0}>
          <Fact
            name={t("openrho.autos.spent")}
            value={
              // Until the first answer is here nobody knows whether it is known.
              <Show
                when={!props.controller.history.loading()}
                fallback={<span class="rb-skel-line or-fact-wait" aria-hidden="true" />}
              >
                {totalText(
                  props.controller.history.total(),
                  props.controller.history.unknown(),
                  row().runCount,
                  language,
                  props.controller.history.earlier(),
                  props.controller.history.counting(),
                )}
              </Show>
            }
          />
        </Show>
      </List>
      <Show when={nextRuns(row()).length}>
        <Section label={t("openrho.autos.nextThree")}>
          <List tight>
            <For each={nextRuns(row())}>
              {(at) => (
                <div class="rb-li">
                  <span class="rb-grow or-fact">
                    {formatDate(at, Intl.DateTimeFormat().resolvedOptions().timeZone, language)}
                  </span>
                </div>
              )}
            </For>
          </List>
        </Section>
      </Show>
      <p class="rb-note">{t("openrho.autos.sleep")}</p>
      <Show when={row().lastOutput?.trim()}>
        {(output) => (
          <Section label={t("automations.lastOutput")}>
            <pre class="or-diff or-out">{output()}</pre>
          </Section>
        )}
      </Show>
      <div class="or-row">
        <Show when={changeable(entry())}>
          <Button kind="primary" onClick={props.change}>
            {t("openrho.autos.change")}
          </Button>
        </Show>
        <Show when={row().status !== "done" && row().trigger.type !== "event"}>
          <Button
            disabled={row().status !== "active"}
            busy={props.controller.running(entry())}
            onClick={() => props.controller.update(entry(), "run")}
          >
            {t(props.controller.running(entry()) ? "automations.status.running" : "automations.action.runNow")}
          </Button>
        </Show>
        <Show when={chat()}>
          {(id) => <Button onClick={() => props.controller.openSession(entry(), id())}>{t("openrho.openChat")}</Button>}
        </Show>
        <Button
          kind="danger"
          disabled={props.controller.busy()}
          onClick={() => {
            props.controller.update(entry(), "delete")
            props.back()
          }}
        >
          {t("automations.delete.button")}
        </Button>
      </div>
    </Page>
  )
}

function Fact(props: { name: string; value: JSX.Element; whole?: string }) {
  return (
    <div class="rb-li">
      <small class="or-src">{props.name}</small>
      <span class="rb-grow or-fact" title={props.whole}>
        <b>{props.value}</b>
      </span>
    </div>
  )
}

function Examples(props: { pick: (sentence: string) => void }) {
  const t = useT()
  const language = useLanguage()
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone

  return (
    <Section label={t("openrho.autos.examples")}>
      <List>
        <For each={EXAMPLES}>
          {(example) => {
            const job = () => understand(t(exampleSentence(example.id)))

            return (
              <Line
                icon={<Picture src={example.icon} />}
                title={t(exampleName(example.id))}
                detail={
                  <Show when={job()}>
                    {(found) => triggerLabel({ trigger: { ...found().trigger, tz: zone }, tz: zone }, language)}
                  </Show>
                }
                onOpen={() => props.pick(t(exampleSentence(example.id)))}
              />
            )
          }}
        </For>
      </List>
    </Section>
  )
}

/** A new one, or with `was` one to change: the same sentence, and a new job in the old one's place. */
function NewAutomation(props: {
  was: AutomationItem | undefined
  /** The sentence of an example picked on the empty page. */
  start?: string
  back: () => void
  close: () => void
}) {
  const t = useT()
  const language = useLanguage()
  const sdk = useServerSDK()
  const folder = useFolder()
  const open = useOpenChat(() => props.close())
  const cache = useQueryClient()
  const data = useData()
  const agentName = useAgentName()
  // Taken once: the entry goes when its successor is saved.
  const was = untrack(() => props.was)
  const old = was && known(was)

  const [text, setText] = createSignal(
    old && was ? `${was.trigger}, ${old.task[0].toLowerCase()}${old.task.slice(1)}` : (props.start ?? ""),
  )

  let box: HTMLTextAreaElement | undefined

  // What the old one says, or a model read in a sentence we could not read ourselves; kept with that sentence.
  const [read, setRead] = createSignal<{ text: string; value?: Understood } | undefined>(
    old && { text: untrack(text), value: old },
  )

  const chatAgent =
    was?.row.action.type === "prompt" ? data.session.get(was.row.action.to.session ?? "")?.agent : undefined

  const [agent, setAgent] = createSignal(chatAgent || "build")

  const agents = createMemo(() => {
    const directory = folder()
    const list = data.location.agent.list(directory ? { directory } : undefined) ?? []

    return list.filter((item) => item.mode !== "subagent" && !item.hidden)
  })

  const [busy, setBusy] = createSignal<"reading" | "saving" | "trying">()
  const [problem, setProblem] = createSignal<string>()
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone

  const understood = createMemo(() => {
    const kept = read()

    if (kept?.value && kept.text === text()) return kept.value

    return understand(text())
  })

  const ask = async () => {
    const sentence = text().trim()

    if (!sentence || understood() || busy()) return
    setBusy("reading")
    setProblem(undefined)

    const answer = await sdk.api.experimental.generate.text({ prompt: readingPrompt(sentence) }).then(
      (value) => readAnswer(value.text),
      () => undefined,
    )

    setRead({ text: text(), value: answer })
    setBusy(undefined)

    if (!answer) setProblem(t("openrho.autos.unclear"))
  }

  const chat = async (title: string) => {
    const directory = folder()

    return (await sdk.api.session.create({ title, agent: agent(), location: directory ? { directory } : undefined })).id
  }

  // Fills the box and reads it, as if typed. Nothing is saved until the person says so.
  const pick = (sentence: string) => {
    setText(sentence)
    box?.focus()
    void ask()
  }

  const run = async (what: "saving" | "trying", work: (job: Understood) => Promise<void>) => {
    const job = understood()

    if (!job || busy()) return
    setBusy(what)
    setProblem(undefined)

    try {
      await work(job)
    } catch (error) {
      setProblem(formatServerError(error, language.t))
    } finally {
      setBusy(undefined)
    }
  }

  onMount(() => {
    if (props.start) pick(props.start)
  })

  const save = () =>
    run("saving", async (job) => {
      const name = was && old?.task === job.task ? was.row.name : automationName(job.task)
      const kept = was?.row.action.type === "prompt" ? was.row.action.to.session : undefined
      const session = kept ?? (await chat(name))

      if (kept && agent() !== (chatAgent || "build"))
        await sdk.api.session.switchAgent({ sessionID: kept, agent: agent() })
      await sdk.api.experimental.automation.create({
        name,
        directory: was?.row.directory ?? folder(),
        trigger: { ...job.trigger, tz: zone },
        action: { type: "prompt", prompt: job.task, to: { session } },
      })

      // The old one goes only when the new one stands.
      if (was) await sdk.api.experimental.automation.delete({ automationID: was.row.id })
      await cache.invalidateQueries({ queryKey: [sdk.scope, "automations"], exact: true })
      props.back()
    })

  const attempt = () =>
    run("trying", async (job) => {
      const id = await chat(automationName(job.task))
      await sdk.api.session.prompt({ sessionID: id, text: job.task })
      open(id)
    })

  return (
    <Page>
      <Back to={t("automations.title")} onClick={props.back} />
      <h2>{was ? was.row.name : t("automations.new")}</h2>
      <div class="or-form">
        <label>
          {t("openrho.autos.say")}
          <textarea
            ref={box}
            class="rb-input or-short"
            placeholder={t("openrho.autos.example")}
            value={text()}
            onInput={(event) => {
              setText(event.currentTarget.value)
              setProblem(undefined)
            }}
            onBlur={() => void ask()}
            onKeyDown={(event) => {
              if (event.key !== "Enter" || event.shiftKey || event.isComposing) return
              event.preventDefault()
              void (understood() ? save() : ask())
            }}
          />
        </label>
      </div>
      <Show when={!was && !text().trim()}>
        <Examples pick={pick} />
      </Show>
      <Show when={understood()}>
        {(job) => (
          <Section label={t("openrho.autos.understood")}>
            <List>
              <Fact
                name={t("automations.when")}
                value={triggerLabel({ trigger: { ...job().trigger, tz: zone }, tz: zone }, language)}
              />
              <Fact
                name={t("automations.do")}
                value={t("openrho.autos.ownChat", { task: job().task.replace(/[.!]+$/, "") })}
              />
              <Show
                when={agents().length > 1}
                fallback={
                  <Fact name={t("openrho.autos.who")} value={t("openrho.autos.here", { agent: agentName(agent()) })} />
                }
              >
                <Fact
                  name={t("openrho.autos.who")}
                  value={
                    <Choose
                      label={t("openrho.autos.who")}
                      value={agent()}
                      options={agents().map((item) => ({ value: item.id, label: agentName(item.id, item.name) }))}
                      onChange={setAgent}
                    />
                  }
                />
              </Show>
            </List>
          </Section>
        )}
      </Show>
      <Show when={understood()}>
        <Lead>{t("openrho.autos.sleep")}</Lead>
      </Show>
      <Show when={busy() === "reading"}>
        <Lead>{t("openrho.autos.reading")}</Lead>
      </Show>
      <Show when={problem()}>
        <p class="or-lead or-bad" role="alert">
          {problem()}
        </p>
      </Show>
      <div class="or-row">
        <Button kind="primary" disabled={!understood()} busy={busy() === "saving"} onClick={() => void save()}>
          {t(was ? "openrho.autos.save" : "openrho.autos.turnOn")}
        </Button>
        <Button disabled={!understood()} busy={busy() === "trying"} onClick={() => void attempt()}>
          {t("openrho.autos.try")}
        </Button>
      </div>
    </Page>
  )
}
