import type { Fields } from "@openrho/schema/rho-profile"
import { useTheme } from "@openrho/ui/theme/context"
import { createEffect, createMemo, createSignal, For, Match, on, onCleanup, onMount, Show, Switch } from "solid-js"
import { createStore } from "solid-js/store"
import { Portal } from "solid-js/web"
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import { ServerProvider } from "@/runtime/server/current"
import { ServerConnection, useServers } from "@/runtime/server/registry"
import { useGlobal } from "@/runtime/server/runtime"
import { Glyph } from "../kit"
import { ModelsProvider } from "@/providers/models/models"
import type { PastedKey } from "../paste-key"
import { INTRO_STEPS, stepsFor, type found, type Role } from "./model"
import { createFirstMinuteState, transitionFirstMinute, type FirstMinuteEvent, type Page } from "./machine"
import { Opening } from "./opening"
import { BringSlide, HarnessScan } from "./slides/bring"
import { CapabilitiesSlide } from "./slides/capabilities"
import { GuardSlide } from "./slides/guard"
import { HandsSlide } from "./slides/hands"
import { HomeSlide } from "./slides/home"
import { ModelsSlide } from "./slides/models"
import { PrivacySlide } from "./slides/privacy"
import { ReadySlide } from "./slides/ready"
import { ChatGPTSlide, CreditSlide, KeySlide, LocalSlide, SignInSlide, StartSlide } from "./slides/setup"
import { WelcomeSlide } from "./slides/welcome"
import { WorkSlide } from "./slides/work"
import { windowControls } from "../window-controls"
import "../openrho.css"
import "../screens.css"
import "./first-minute.css"

type AppState = {
  flow: ReturnType<typeof createFirstMinuteState>
  draft: Fields
  chats: ReturnType<typeof found>
  picked: readonly string[]
  busy: boolean
}

export function FirstMinute(props: {
  opening: boolean
  landing?: boolean
  role?: Role | null
  /** Their own words for it, where no card fitted. */
  roleOther?: string | null
  onOpened: () => void
  onSave: (fields: Fields) => Promise<void>
  onClose: (saved: boolean, lookAround: boolean) => void
}) {
  const language = useLanguage()
  const platform = usePlatform()
  const theme = useTheme()
  const servers = useServers()
  const global = useGlobal()

  const [appState, setAppState] = createStore<AppState>({
    flow: createFirstMinuteState(),
    draft: {},
    chats: [],
    picked: [],
    busy: false,
  })

  let root!: HTMLDivElement
  let attempt = 0
  let saves = Promise.resolve(true)

  const server = createMemo(() => {
    const conn = servers.list.find(servers.current)

    return conn && global.serverCtx(ServerConnection.key(conn)) ? conn : undefined
  })

  const steps = createMemo(() => stepsFor({ server: !!server(), found: appState.chats.length > 0 }))
  const intro = createMemo(() => INTRO_STEPS.some((step) => step === appState.flow.page))
  const at = () => (intro() ? INTRO_STEPS.findIndex((step) => step === appState.flow.page) : -1)
  const send = (event: FirstMinuteEvent) => setAppState("flow", (current) => transitionFirstMinute(current, event))
  const go = (page: Page) => send({ type: "go", page })

  onMount(() => {
    const app = document.getElementById("root")
    app?.setAttribute("inert", "")
    onCleanup(() => app?.removeAttribute("inert"))

    if (props.landing !== undefined) props.onOpened()
  })

  // A save halfway that fails says nothing: leaving sends everything again, and only then there is something to decide.
  const save = (fields: Fields = {}, completed = false) => {
    const id = ++attempt

    const answers = { ...appState.draft.answers, ...fields.answers }

    if (completed) answers.completed = true

    const draft = {
      ...appState.draft,
      ...fields,
      answers,
    }

    setAppState("draft", draft)
    send({ type: "save.started", attempt: id })

    const run = saves
      .then(() => props.onSave(draft))
      .then(
        () => {
          send({ type: "save.succeeded", attempt: id })

          return true
        },
        () => {
          send(completed ? { type: "save.failed", attempt: id } : { type: "save.succeeded", attempt: id })

          return false
        },
      )

    saves = run

    return run
  }

  const [leavingTo, setLeavingTo] = createSignal(false)

  const leave = async (lookAround: boolean) => {
    if (appState.busy) return
    setLeavingTo(lookAround)
    setAppState("busy", true)
    const kept = await save({}, true)
    setAppState("busy", false)

    if (kept) props.onClose(true, lookAround)
  }

  const after = (page: Page) => {
    const index = steps().findIndex((step) => step === page)

    return index < 0 ? undefined : steps()[index + 1]
  }

  const next = () => {
    const page = appState.flow.page

    // An account refuses a change with nothing in it, and Next without an answer is fine.
    if (page === "work" && (appState.draft.role || (appState.draft.role === null && props.role))) void save()
    const following = after(page)

    if (following) go(following)
  }

  const modelReady = (name: string) => send({ type: "model.ready", name, next: after("start") ?? "ready" })

  const keyReady = (result: PastedKey) => {
    modelReady(result.model.modelID)
  }

  createEffect(
    on([() => appState.flow.page, () => props.opening], () => {
      if (!props.opening) queueMicrotask(() => root.querySelector<HTMLElement>("h1")?.focus({ preventScroll: true }))
    }),
  )

  return (
    <Portal>
      <div
        ref={root}
        class="rb-app first-minute"
        data-component="first-minute"
        style={windowControls(platform)}
        data-theme={theme.mode() === "dark" ? "night" : "light"}
        data-opening={props.opening ? "" : undefined}
        data-floating-overlay
        role="region"
        aria-label={language.t("openrho.first.label")}
      >
        <Show when={!props.opening && appState.flow.page !== "welcome" && appState.flow.page !== "ready"}>
          <header class="first-bar">
            <button
              type="button"
              class="first-icon"
              aria-label={language.t("openrho.first.back")}
              disabled={appState.busy || !appState.flow.history.length}
              onClick={() => send({ type: "back" })}
            >
              <Glyph name="left" />
            </button>
            <Show when={intro()}>
              <ol class="first-dots" aria-hidden="true">
                <For each={INTRO_STEPS}>
                  {(_, index) => (
                    <li data-on={index() === at() ? "" : undefined} data-past={index() < at() ? "" : undefined} />
                  )}
                </For>
              </ol>
            </Show>
            <Show when={intro()}>
              <button
                type="button"
                class="first-link first-skip"
                disabled={appState.busy}
                onClick={() => send({ type: "skip" })}
              >
                {language.t("openrho.first.skip")}
              </button>
            </Show>
          </header>
        </Show>

        <Show when={server()} keyed>
          {(conn) => (
            <ServerProvider conn={conn}>
              <HarnessScan onFound={(rows) => setAppState("chats", rows)} />
            </ServerProvider>
          )}
        </Show>

        <div class="first-slide" inert={appState.busy || props.opening}>
          <Switch>
            <Match when={appState.flow.page === "welcome"}>
              <WelcomeSlide onShow={() => send({ type: "show" })} onSkip={() => send({ type: "skip" })} />
            </Match>
            <Match when={appState.flow.page === "work"}>
              <WorkSlide
                role={appState.draft.role === undefined ? props.role : appState.draft.role}
                onRole={(role) =>
                  setAppState("draft", {
                    role,
                    role_other: null,
                    answers: { ...appState.draft.answers, remember: true },
                  })
                }
                other={(appState.draft.role_other === undefined ? props.roleOther : appState.draft.role_other) ?? ""}
                onOther={(words) =>
                  setAppState("draft", {
                    role: words.trim() ? "other" : null,
                    role_other: words,
                    answers: { ...appState.draft.answers, remember: true },
                  })
                }
                onNext={next}
              />
            </Match>
            <Match when={appState.flow.page === "capabilities"}>
              <CapabilitiesSlide onNext={next} />
            </Match>
            <Match when={appState.flow.page === "models"}>
              <ModelsSlide onNext={next} />
            </Match>
            <Match when={appState.flow.page === "privacy"}>
              <PrivacySlide onNext={next} />
            </Match>
            <Match when={appState.flow.page === "home"}>
              <HomeSlide onNext={next} />
            </Match>
            <Match when={appState.flow.page === "ready"}>
              <ReadySlide model={appState.flow.model?.name} picked={appState.picked} onDone={() => void leave(false)} />
            </Match>
            <Match when={server()} keyed>
              {(conn) => (
                <ServerProvider conn={conn}>
                  <ModelsProvider>
                    <Switch>
                      <Match when={appState.flow.page === "hands"}>
                        <HandsSlide
                          role={appState.draft.role === undefined ? props.role : appState.draft.role}
                          onDone={(names) => {
                            setAppState("picked", names)
                            next()
                          }}
                        />
                      </Match>
                      <Match when={appState.flow.page === "start"}>
                        <StartSlide
                          signedIn={appState.flow.signedIn}
                          onGo={go}
                          onPaid={() => modelReady("RHOBEAR")}
                          onLook={() => void leave(true)}
                        />
                      </Match>
                      <Match when={appState.flow.page === "sign-in"}>
                        <SignInSlide onReady={() => send({ type: "account.ready" })} />
                      </Match>
                      <Match when={appState.flow.page === "credit"}>
                        <CreditSlide onReady={() => modelReady("RHOBEAR")} onBack={() => send({ type: "back" })} />
                      </Match>
                      <Match when={appState.flow.page === "gpt"}>
                        <ChatGPTSlide onReady={() => modelReady("ChatGPT")} onBack={() => send({ type: "back" })} />
                      </Match>
                      <Match when={appState.flow.page === "key"}>
                        <KeySlide onReady={keyReady} onBusy={(busy) => setAppState("busy", busy)} />
                      </Match>
                      <Match when={appState.flow.page === "local"}>
                        <LocalSlide onReady={modelReady} />
                      </Match>
                      <Match when={appState.flow.page === "bring"}>
                        <BringSlide found={appState.chats} onDone={next} />
                      </Match>
                      <Match when={appState.flow.page === "guard"}>
                        <GuardSlide onDone={next} />
                      </Match>
                    </Switch>
                  </ModelsProvider>
                </ServerProvider>
              )}
            </Match>
          </Switch>
        </div>

        <Show when={appState.flow.save.type === "failed"}>
          <div class="first-save-error" role="alert">
            <span>{language.t("openrho.first.saveFailed")}</span>
            <button type="button" class="first-link" onClick={() => void leave(leavingTo())}>
              {language.t("openrho.first.saveAgain")}
            </button>
            <button type="button" class="first-link" onClick={() => props.onClose(false, leavingTo())}>
              {language.t("openrho.first.leaveUnsaved")}
            </button>
          </div>
        </Show>
        <Show when={props.opening}>
          <Opening onEnd={props.onOpened} />
        </Show>
      </div>
    </Portal>
  )
}
