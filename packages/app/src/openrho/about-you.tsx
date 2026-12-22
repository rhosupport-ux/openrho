import { createEffect, createSignal, For, Match, onCleanup, onMount, Show, Switch, type ParentProps } from "solid-js"
import { roles, work, type Fields, type Profile } from "@opencode/schema/rho-profile"
import { useTheme } from "@opencode/ui/theme/context"
import { useAboutYou } from "./about-you-context"
import { fieldsFor, missingSteps, steps, type Step } from "./about-you-model"
import "./about-you.css"

const headings = { work: "What do you do?", view: "How do you want to see it?", remember: "What should OpenRho remember?" }

const descriptions = {
  work: "Pick the closest fit, then tell us what you build.",
  view: "Choose how much detail you want to see while Rho works.",
  remember: "You can change this any time in Settings → About you.",
}

const privacy = "Your answers help Rho speak to you and help RHOBEAR understand who uses its apps."
// SAFETY: all keys come from the closed role table above.

const roleIDs = Object.keys(roles) as (keyof typeof roles)[]
// SAFETY: all keys come from the closed work table above.

const workIDs = Object.keys(work) as (keyof typeof work)[]

type Snapshot = NonNullable<ReturnType<ReturnType<typeof useAboutYou>["snapshot"]>>

function Choice(props: ParentProps<{ name: string; selected: boolean; select: () => void }>) {
  return (
    <label class="about-you-choice">
      <input type="radio" name={props.name} checked={props.selected} onChange={props.select} />
      <span>{props.children}</span>
    </label>
  )
}

function Questions(props: {
  step: Step
  draft: Fields
  change: (fields: Fields) => void
  base?: Profile | null
  id: string
}) {
  const name = (part: string) => `${props.id}-${part}`
  const answer = (answers: NonNullable<Fields["answers"]>) => props.change({ answers: { ...props.draft.answers, ...answers } })

  return (
    <Switch>
      <Match when={props.step === "work"}>
        <Show when={!props.base?.role}>
          <fieldset>
            <legend>What fits you best?</legend>
            <div class="about-you-options">
              <For each={roleIDs}>{(id) => (
                <Choice name={name("role")} selected={props.draft.role === id}
                  select={() => props.change({ role: id, role_other: null })}>{roles[id]}</Choice>
              )}</For>
            </div>
            <Show when={props.draft.role === "other"}>
              <label class="about-you-other">
                How would you describe what you do?
                <input class="rb-input" value={props.draft.role_other ?? ""} maxlength={80} autocomplete="off"
                  placeholder="A short description" onInput={(event) => props.change({ role_other: event.currentTarget.value })} />
              </label>
            </Show>
          </fieldset>
        </Show>
        <Show when={!props.base?.answers.openrho?.work}>
          <fieldset>
            <legend>What do you build in OpenRho?</legend>
            <div class="about-you-options about-you-options-short">
              <For each={workIDs}>{(id) => (
                <Choice name={name("work")} selected={props.draft.answers?.work === id}
                  select={() => answer({ work: id })}>{work[id]}</Choice>
              )}</For>
            </div>
          </fieldset>
        </Show>
      </Match>
      <Match when={props.step === "view"}>
        <fieldset class="about-you-options">
          <legend class="sr-only">Timeline view</legend>
          <Choice name={name("view")} selected={props.draft.view_mode === "builder"} select={() => props.change({ view_mode: "builder" })}>
            <strong>Builder</strong><small>Show me the code and commands.</small>
          </Choice>
          <Choice name={name("view")} selected={props.draft.view_mode === "results"} select={() => props.change({ view_mode: "results" })}>
            <strong>Results</strong><small>Show me progress and what got done.</small>
          </Choice>
        </fieldset>
      </Match>
      <Match when={props.step === "remember"}>
        <fieldset class="about-you-options">
          <legend class="sr-only">Use answers in chats</legend>
          <Choice name={name("remember")} selected={props.draft.answers?.remember === true} select={() => answer({ remember: true })}>
            <strong>Use my choices in new chats</strong><small>Your model gets the choices you picked. Your short description stays private.</small>
          </Choice>
          <Choice name={name("remember")} selected={props.draft.answers?.remember === false} select={() => answer({ remember: false })}>
            <strong>Keep my chats as they are</strong><small>Your choices stay out of chat requests.</small>
          </Choice>
        </fieldset>
        <Show when={props.id === "walkthrough"}>
          <div class="about-you-import">
            <h3>Bringing over a chat?</h3>
            <p>Choose <strong>Import session</strong> in a project’s menu on Home to open an exported chat.</p>
          </div>
        </Show>
      </Match>
    </Switch>
  )
}

function ProfileDialog(props: ParentProps<{ label: string; close: () => void }>) {
  const theme = useTheme()
  let dialog!: HTMLDialogElement
  onMount(() => dialog.showModal())
  onCleanup(() => dialog.close())

  return (
    <dialog ref={dialog} class="about-you about-you-dialog" data-theme={theme.mode() === "dark" ? "night" : "light"} aria-labelledby={props.label}
      onCancel={(event) => { event.preventDefault(); props.close() }}>
      {props.children}
    </dialog>
  )
}

export function ProfileWalkthrough(props: {
  profile: Profile | null
  onSave: (fields: Fields) => Promise<void>
  onClose: () => void
  device: boolean
}) {
  const active = missingSteps(props.profile)
  const [index, setIndex] = createSignal(0)
  const [draft, setDraft] = createSignal<Fields>({})
  const [busy, setBusy] = createSignal(false)
  const [error, setError] = createSignal("")
  const [slow, setSlow] = createSignal(false)
  const step = () => active[index()]!
  let heading: HTMLHeadingElement | undefined
  createEffect(() => { index(); heading?.focus() })

  async function next(skip: boolean) {
    if (busy()) return
    const fields = { ...draft(), answers: { ...draft().answers } }

    if (skip && step() === "work") {
      delete fields.role
      delete fields.role_other
      delete fields.answers.work
    }

    if (skip && step() === "view") delete fields.view_mode

    if (skip && step() === "remember") delete fields.answers.remember
    setDraft(fields)

    if (index() + 1 < active.length) {
      setIndex(index() + 1)

      return
    }

    setBusy(true)
    setError("")
    const timer = window.setTimeout(() => setSlow(true), 3500)

    try {
      await props.onSave({ ...fields, answers: { ...fields.answers, completed: true } })
      props.onClose()
    } catch (failure) {
      setError(!navigator.onLine ? "You’re offline. Reconnect and try again." : failure instanceof Error ? failure.message : "Couldn’t save your answers.")
    } finally {
      clearTimeout(timer)
      setSlow(false)
      setBusy(false)
    }
  }

  return (
    <ProfileDialog label="about-you-title" close={props.onClose}>
      <div class="about-you-head">
        <div class="about-you-dialog-top">
          <p class="about-you-progress">About you <span aria-hidden="true">·</span> {index() + 1} of {active.length}</p>
          <button type="button" class="rb-btn" onClick={props.onClose}>Skip setup</button>
        </div>
        <h2 tabindex={-1} ref={heading} id="about-you-title">{headings[step()]}</h2>
        <p>{descriptions[step()]}</p>
      </div>
      <form class="about-you-flow" onSubmit={(event) => { event.preventDefault(); void next(false) }}>
        <fieldset disabled={busy()} class="about-you-flow">
          <Questions id="walkthrough" step={step()} draft={draft()} base={props.profile} change={(patch) => setDraft({ ...draft(), ...patch })} />
        </fieldset>
        <p class="about-you-note">{privacy} {props.device ? "Saved on this device until you choose to move them." : "Saved to your RHOBEAR account."}</p>
        <Show when={error()}><p role="alert">{error()}</p></Show>
        <Show when={busy()}><p role="status">{slow() ? "Still waiting to save…" : "Saving your answers…"}</p></Show>
        <div class="about-you-actions">
          <Show when={index() > 0}><button class="rb-btn" type="button" disabled={busy()} onClick={() => setIndex(index() - 1)}>Back</button></Show>
          <button class="rb-btn about-you-skip" type="button" onClick={() => busy() || error() ? props.onClose() : void next(true)}>
            {error() || busy() ? "Continue without saving" : "Skip"}
          </button>
          <button class="rb-btn rb-primary" type="submit" disabled={busy()}>{index() + 1 === active.length ? "Get started" : "Next"}</button>
        </div>
      </form>
    </ProfileDialog>
  )
}

export function AboutYouWelcome() {
  const profile = useAboutYou()
  const [dismissed, setDismissed] = createSignal<string | null>()
  const [offer, setOffer] = createSignal<string | null>()
  const [saving, setSaving] = createSignal(false)
  const [error, setError] = createSignal("")
  const [wizard, setWizard] = createSignal<Snapshot>()
  createEffect(() => {
    const current = profile.snapshot()

    if (profile.unavailable()) setWizard(undefined)

    if (!current) return

    if (wizard()?.account === current.account) return

    const needsWalkthrough = missingSteps(current.profile).length && !profile.hasSeen(current.account) &&
      dismissed() !== current.account && (!current.account || offer() === current.account || !profile.device())

    setWizard(needsWalkthrough ? current : undefined)
  })

  async function transfer(current: Snapshot) {
    setSaving(true)
    setError("")

    try {
      await profile.transfer(current)
      setOffer(current.account)
    } catch {
      setError("Couldn’t move your answers. Try again or keep them on this device.")
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <Show when={profile.snapshot()}>{(current) => (
        <Show when={!wizard() && !!current().account && offer() !== current().account && profile.device()}>
          <ProfileDialog label="about-you-transfer" close={() => setOffer(current().account)}>
            <div class="about-you-head">
              <h2 id="about-you-transfer">Take your answers with you?</h2>
              <p>Move your device answers to your RHOBEAR account. Any answers you already saved there will stay as they are.</p>
            </div>
            <Show when={error()}><p role="alert">{error()}</p></Show>
            <div class="about-you-actions">
              <button type="button" class="rb-btn" disabled={saving()} onClick={() => setOffer(current().account)}>Keep on this device</button>
              <button type="button" class="rb-btn rb-primary" disabled={saving()} onClick={() => void transfer(current())}>
                {saving() ? "Moving answers…" : "Move answers"}
              </button>
            </div>
          </ProfileDialog>
        </Show>
      )}</Show>
      <Show when={wizard()} keyed>{(start) => (
        <ProfileWalkthrough profile={start.profile} device={!start.account} onSave={(fields) => profile.save(start, fields)}
          onClose={() => { profile.markSeen(start.account); setDismissed(start.account); setWizard(undefined) }} />
      )}</Show>
    </>
  )
}

function ProfileEditor(props: {
  profile: Profile | null
  scope: string
  onSave: (f: Fields | null) => Promise<void>
  onReload?: () => void
  move?: () => Promise<void>
}) {
  const [draft, setDraft] = createSignal(fieldsFor(props.profile))
  const [status, setStatus] = createSignal("")
  const [busy, setBusy] = createSignal(false)
  const [confirm, setConfirm] = createSignal(false)
  const change = (patch: Fields) => setDraft({ ...draft(), ...patch })

  async function apply(action: () => Promise<void>, success: string) {
    if (busy()) return
    setBusy(true)
    setStatus("Saving…")

    try {
      await action()
      setStatus(success)
      setConfirm(false)
    } catch (failure) {
      setStatus(!navigator.onLine ? "You’re offline. Reconnect and try again." : failure instanceof Error ? failure.message : "Couldn’t save your answers.")
    } finally { setBusy(false) }
  }

  return (
    <form class="about-you-flow" onSubmit={(event) => {
      event.preventDefault()
      const fields = draft()
      void apply(() => props.onSave({ ...fields, answers: { ...fields.answers, completed: true } }), "Answers saved.")
    }}>
      <p class="about-you-note">{props.scope} {privacy}</p>
      <Show when={!props.profile}><p>You haven’t shared any answers yet.</p></Show>
      <fieldset disabled={busy()} class="about-you-flow">
        <For each={steps}>{(step) => (
          <section class="about-you-editor-group" aria-label={headings[step]}>
            <div class="about-you-editor-heading">
              <h4>{headings[step]}</h4>
              <button type="button" class="rb-btn" onClick={() => {
                if (step === "work") change({ role: null, role_other: null, answers: { ...draft().answers, work: null } })

                if (step === "view") change({ view_mode: null })

                if (step === "remember") change({ answers: { ...draft().answers, remember: null } })
              }}>Clear</button>
            </div>
            <Questions id="settings-about-you" step={step} draft={draft()} change={change} />
          </section>
        )}</For>
      </fieldset>
      <Show when={confirm()}>
        <p>Delete your About you answers? New chats will start without them.</p>
      </Show>
      <div class="about-you-actions">
        <Show when={props.profile}><button type="button" class="rb-btn" disabled={busy()}
          onClick={() => confirm() ? void apply(() => props.onSave(null), "Answers deleted.") : setConfirm(true)}>
          {confirm() ? "Confirm deletion" : "Delete answers"}
        </button></Show>
        <Show when={confirm()}><button type="button" class="rb-btn" onClick={() => setConfirm(false)}>Cancel</button></Show>
        <Show when={props.move}><button type="button" class="rb-btn" disabled={busy()}
          onClick={() => void apply(props.move!, "Device answers moved.")}>Move device answers</button></Show>
        <button type="submit" class="rb-btn rb-primary" disabled={busy() || confirm()}>Save answers</button>
      </div>
      <Show when={status()}>
        <p role="status">{status()}</p>
        <Show when={props.onReload && !busy()}><button type="button" class="rb-btn" onClick={props.onReload}>Reload answers</button></Show>
      </Show>
    </form>
  )
}

export function AboutYouSettings() {
  const profile = useAboutYou()
  const theme = useTheme()
  const scope = (account: string | null) => account ? "Saved to your RHOBEAR account." : "Saved on this device."
  const [loaded, setLoaded] = createSignal<Snapshot>()
  createEffect(() => {
    const next = profile.snapshot()

    if (next && (!loaded() || loaded()?.account !== next.account)) setLoaded(next)
  })

  return (
    <section class="settings-section about-you about-you-settings" data-theme={theme.mode() === "dark" ? "night" : "light"} aria-label="About you">
      <h3 class="settings-section-title">About you</h3>
      <Show when={profile.error()}>
        <p role="status">Couldn’t load your answers. Check your connection or sign in again.</p>
        <button type="button" class="rb-btn" onClick={profile.refresh}>Try again</button>
      </Show>
      <Show when={profile.unavailable()}>
        <p role="status">About you will be available when your account service is updated.</p>
      </Show>
      <Show when={profile.unavailable() ? undefined : loaded()} keyed fallback={
        <Show when={!profile.unavailable() && !profile.error()}><p role="status">Waiting for your answers…</p></Show>
      }>
        {(start) => {
          let saved = start

          return <ProfileEditor profile={start.profile} scope={scope(start.account)} onSave={async (fields) => {
            await profile.save(saved, fields)
            saved = profile.snapshot() ?? saved

            if (fields === null) setLoaded(saved)
          }} onReload={() => { setLoaded(undefined); profile.refresh() }}
            move={start.account && profile.device() ? () => profile.transfer(saved) : undefined} />
        }}
      </Show>
    </section>
  )
}
