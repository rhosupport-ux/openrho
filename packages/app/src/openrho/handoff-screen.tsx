import { createSignal, For, Show } from "solid-js"
import { createStore } from "solid-js/store"
import {
  canStartHandoff,
  handoffKey,
  HANDOFF_LABEL,
  type HandoffJob,
  type HandoffModel,
  type HandoffResult,
} from "./handoff"
import "./openrho.css"
import "./handoff.css"

export function HandoffScreen(props: {
  job: HandoffJob
  models: readonly HandoffModel[]
  locked?: boolean
  loading?: boolean
  loadError?: string
  onStart: (job: HandoffJob, model: HandoffModel) => Promise<HandoffResult | void>
  onCancel: () => void
}) {
  const [job, setJob] = createStore({ ...props.job })
  const [selected, setSelected] = createSignal<string>()
  const [busy, setBusy] = createSignal(false)
  const [locked, setLocked] = createSignal(!!props.locked)
  const [models, setModels] = createSignal(props.models)
  const immutable = () => busy() || locked()
  const [error, setError] = createSignal("")
  const model = () => models().find((item) => handoffKey(item) === selected()) ?? models()[0]

  const selectedKey = () => {
    const target = model()

    return target ? handoffKey(target) : ""
  }

  const start = async () => {
    const target = model()

    if (!target || !canStartHandoff(job, target.id, busy())) return
    setBusy(true)
    setError("")

    try {
      const result = await props.onStart({ ...job }, target)

      if (result?.kind === "preflight") {
        setLocked(false)

        if (result.models) setModels(result.models)
        setError(
          "Could not confirm the selected model. No session was created. Review the available models and try again.",
        )
      } else if (result?.kind === "uncertain") {
        setLocked(true)
        setError("OpenRho could not confirm the start. Retry the same hand-off, without creating a second job.")
      } else if (result?.kind === "busy") {
        setError("A hand-off is already starting.")
      }
    } catch {
      setError("Could not start the hand-off. Reopen this screen to check its status.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <section class="rb-app openrho-handoff" data-component="openrho-handoff">
      <p class="rb-note">
        Continue a stopped coding job in a separate OpenRho session. The original session stays as it is.
      </p>
      <div class="rb-card rb-pad openrho-handoff-job">
        <div class="openrho-handoff-item">
          <span class="rb-label">Job folder</span>
          <span class="rb-mono">{job.folder}</span>
        </div>
        {/* A folder without Git has neither. */}
        <Show when={props.job.branch}>
          <label class="openrho-handoff-item">
            <span class="rb-label">Branch</span>
            <input
              class="rb-field rb-mono"
              value={job.branch}
              placeholder="Enter the branch if known"
              disabled={immutable()}
              onInput={(e) => setJob("branch", e.currentTarget.value)}
            />
          </label>
          <label class="openrho-handoff-item">
            <span class="rb-label">Last commit</span>
            <input
              class="rb-field rb-mono"
              value={job.commit}
              placeholder="Enter the commit if known"
              disabled={immutable()}
              onInput={(e) => setJob("commit", e.currentTarget.value)}
            />
            <small class="rb-note">OpenRho will check Git before changing files. It will not reset your work.</small>
          </label>
        </Show>
      </div>
      <label class="openrho-handoff-item">
        <span class="rb-label">What is left to do</span>
        <textarea
          class="rb-field"
          rows={5}
          value={job.summary}
          disabled={immutable()}
          onInput={(e) => setJob("summary", e.currentTarget.value)}
          placeholder="Describe what is finished and what OpenRho should complete."
        />
      </label>
      <p class="rb-note">
        Review the summary and add anything missing from Claude or Codex. Nothing starts until you approve it.
      </p>
      <label class="openrho-handoff-item">
        <span class="rb-label">OpenRho model</span>
        <select
          class="rb-field"
          disabled={immutable() || props.loading || !models().length}
          value={selectedKey()}
          onChange={(e) => setSelected(e.currentTarget.value)}
        >
          <Show when={!models().length}>
            <option value="">{props.loading ? "Loading models…" : "No chat model yet: paste a key or sign in"}</option>
          </Show>
          <For each={models()}>{(item) => <option value={handoffKey(item)}>{item.name}</option>}</For>
        </select>
      </label>
      <Show when={immutable()}>
        <p class="rb-note" role="status">
          Closing this screen does not cancel an approved hand-off. Reopen Finish this in OpenRho to retry an
          unconfirmed start.
        </p>
      </Show>
      <Show when={props.loadError}>
        <p class="rb-note" role="alert">
          {props.loadError}
        </p>
      </Show>
      <Show when={error()}>
        <p class="rb-note openrho-handoff-error" role="alert">
          {error()}
        </p>
      </Show>
      <div class="rb-row openrho-handoff-actions">
        <button class="rb-btn" type="button" disabled={busy()} onClick={props.onCancel}>
          {locked() ? "Close" : "Cancel"}
        </button>
        <button
          class="rb-btn rb-primary"
          type="button"
          disabled={!canStartHandoff(job, model()?.id, busy())}
          onClick={() => void start()}
        >
          {busy() ? "Starting…" : locked() ? "Retry start" : "Start"}
        </button>
      </div>
    </section>
  )
}

export { HANDOFF_LABEL }
