import { createSignal, Show } from "solid-js"
import type { Automation } from "@openrho/schema/automation"
import { useQueryClient } from "@tanstack/solid-query"
import { formatDate, nextTime, triggerLabel } from "@/automations/format"
import { useLanguage } from "@/runtime/i18n/language"
import { useServerSDK } from "@/runtime/server/client"
import { formatServerError } from "@/runtime/server/errors"
import { useAgentName } from "./agent-name"
import type { AutomationMade } from "./automation-made"
import { useMachineName } from "./frame"
import { goTo } from "./go"
import { useKeepButton } from "./keep-running/card"
import { placeOf } from "./keep-running/model"
import "./automation-tool.css"

/** What an agent set up, in the chat it was asked in. */
export function AutomationCard(props: { automation: AutomationMade }) {
  const language = useLanguage()
  const sdk = useServerSDK()
  const cache = useQueryClient()
  const machine = useMachineName()
  const agentName = useAgentName()
  const [changed, setChanged] = createSignal<AutomationInfoStatus>()
  const [removed, setRemoved] = createSignal(false)
  const [busy, setBusy] = createSignal<Operation>()
  const [problem, setProblem] = createSignal<string>()
  const row = () => props.automation
  const keep = useKeepButton(() => row().sessionID)
  const status = () => changed() ?? row().status

  const schedule = () => {
    const value = row()
    const nextDueAt = value.nextDueAt ? Date.parse(value.nextDueAt) : undefined

    return triggerLabel({ trigger: value.trigger, tz: value.tz, nextDueAt }, language)
  }

  const next = () => {
    const value = row().nextDueAt

    if (!value) return
    const at = Date.parse(value)

    return Number.isFinite(at) ? at : undefined
  }

  const target = () => row().action.to

  const update = (operation: Operation) => {
    const value = row()

    if (busy()) return
    setBusy(operation)
    setProblem(undefined)

    void sdk.api.experimental.automation[operation]({ automationID: value.id })
      .then(
        () => {
          if (operation === "delete") setRemoved(true)
          else if (operation !== "run") setChanged(operation === "stop" ? "paused" : "active")
          void cache.invalidateQueries({ queryKey: [sdk.scope, "automations"], exact: true })
        },
        (error) => setProblem(formatServerError(error, language.t)),
      )
      .finally(() => setBusy(undefined))
  }

  return (
    <section class="rb-card" data-component="openrho-timer-card">
      <div class="openrho-timer-heading">
        <svg class="openrho-timer-check" viewBox="0 0 24 24" aria-hidden="true">
          <path d="m5 12 4 4L19 6" />
        </svg>
        <div>
          <strong>{language.t("openrho.timer.set")}</strong>
          <h3>{row().name}</h3>
        </div>
      </div>
      <dl class="openrho-timer-facts">
        <Show
          when={row().action.command}
          fallback={
            <>
              <div>
                <dt>{language.t("openrho.autos.who")}</dt>
                <dd>{agentName(target()?.subagent ?? "build")}</dd>
              </div>
              <div>
                <dt>{language.t("openrho.timer.model")}</dt>
                <dd>{target()?.model ?? language.t("openrho.timer.defaultModel")}</dd>
              </div>
            </>
          }
        >
          {(command) => (
            <div>
              <dt>{language.t("openrho.timer.runs")}</dt>
              <dd>
                <code>{command()}</code>
              </dd>
            </div>
          )}
        </Show>
        <div>
          <dt>{language.t("automations.when")}</dt>
          <dd>{schedule()}</dd>
        </div>
        <Show when={!removed() && next()}>
          {(at) => (
            <div>
              <dt>{language.t("openrho.timer.next")}</dt>
              <dd>
                {formatDate(at(), row().tz, language)} · {nextTime(at(), language)}
              </dd>
            </div>
          )}
        </Show>
        <div>
          <dt>{language.t("openrho.jobs.machine")}</dt>
          <dd>{machine(sdk.server)}</dd>
        </div>
      </dl>
      <Show when={problem()}>{(text) => <p role="alert">{text()}</p>}</Show>
      <Show when={!removed()} fallback={<p role="status">{language.t("openrho.timer.removed")}</p>}>
        <div class="rb-chat-actions">
          <button type="button" class="rb-btn rb-small rb-primary" onClick={() => goTo("automations", row().id)}>
            {language.t("openrho.timer.open")}
          </button>
          <Show when={row().trigger.type !== "event"}>
            <button
              type="button"
              class="rb-btn rb-small"
              disabled={status() !== "active" || !!busy()}
              onClick={() => update("run")}
            >
              {language.t("automations.action.runNow")}
            </button>
          </Show>
          <Show when={status() !== "done"}>
            <button
              type="button"
              class="rb-btn rb-small"
              disabled={!!busy()}
              onClick={() => update(status() === "active" ? "stop" : "resume")}
            >
              {language.t(status() === "active" ? "openrho.autos.stop" : "openrho.timer.resume")}
            </button>
          </Show>
          <Show when={keep.can() && status() !== "done"}>
            <button type="button" class="rb-btn rb-small" onClick={keep.open}>
              {language.t(placeOf(keep.moved()) === "here" ? "openrho.keep.timer" : "openrho.keep.menu.away")}
            </button>
          </Show>
          <button type="button" class="rb-btn rb-small" disabled={!!busy()} onClick={() => update("delete")}>
            {language.t("openrho.timer.remove")}
          </button>
        </div>
      </Show>
    </section>
  )
}

type Operation = "stop" | "resume" | "run" | "delete"

type AutomationInfoStatus = Automation.Info["status"]
