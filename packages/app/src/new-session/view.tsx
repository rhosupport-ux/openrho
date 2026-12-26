import { useAboutYou } from "@/openrho/about-you-context"
import { inOrbBar } from "@/runtime/orb-bar"
import { OrbChats } from "@/runtime/orb-chats"
import { ChatWith, useChatAgent } from "@/openrho/chat-agent"
import { EmptyChat } from "@/openrho/box/empty"
import { FirstAsk, useNeverChatted } from "@/openrho/box/first-ask"
import { NextAsks } from "@/openrho/box/next-asks"
import { useNextAsks } from "@/openrho/box/next-asks-model"
import { GuardFirst } from "@/openrho/guard/sign"
import { ReachQuestion } from "@/openrho/reach"
import { PlaceChip } from "@/openrho/box/place-chip"
import { PlaceLine } from "@/openrho/box/place-line"
import { usePlaceWords } from "@/openrho/use-place"
import { WhereRow } from "@/openrho/box/where"
import { useServers } from "@/runtime/server/registry"
import { Tooltip } from "@openrho/ui/tooltip"
import { Icon } from "@openrho/ui/icon"
import { Keybind } from "@openrho/ui/keybind"
import { useCommand } from "@/shell/commands/command"
import {
  For,
  Match,
  Show,
  Switch,
  createComputed,
  createEffect,
  createMemo,
  createSignal,
  on,
  onCleanup,
  untrack,
} from "solid-js"
import { createStore } from "solid-js/store"
import { createResizeObserver } from "@solid-primitives/resize-observer"
import {
  displayName,
  getProjectAvatarGenerated,
  getProjectAvatarSource,
  getProjectAvatarVariant,
  ProjectAvatar,
} from "@openrho/ui/project-avatar"
import { Schema } from "effect"
import { Composer } from "@/composer/composer"
import { ComposerDropzone } from "@/composer/dropzone"
import type { ComposerModel } from "@/composer/model"
import {
  PromptProjectAddButton,
  type PromptProject,
  type PromptProjectController,
} from "@/new-session/project/selector"
import type { useNewSessionLocationDialog } from "@/new-session/location/dialog"
import { useLanguage } from "@/runtime/i18n/language"
import { useWorkspaceLocation } from "@/workspaces/location"
import { createProviderTip, ProviderTip } from "@/providers/connect/tip"
import { useProviders } from "@/providers/catalog/providers"
import { firstRun } from "@/openrho/first-run"
import { useMachineName, useOpenRhoFrame } from "@/openrho/frame"
import { useServer } from "@/runtime/server/current"
import { RefusedNotice } from "@/openrho/refused-notice"
import { OpenRhoSignIn } from "@/openrho/sign-in"
import { LookAround } from "@/openrho/look-around"
import { useLocal } from "@/providers/models/selection"
import { NEW_SESSION_CONTENT_WIDTH } from "@/new-session/layout"
import { Persist, persisted } from "@/runtime/persistence/storage"
import { Persistence } from "@/runtime/persistence/schema"
import type { NewSessionWorkspaceController } from "./workspace/controller"
import {
  CHECKOUT_PLACEHOLDER_DELAY_MS,
  INITIAL_CHECKOUT_LABEL_STATE,
  selectCheckoutSkeleton,
  transitionCheckoutLabel,
  type CheckoutLabelEvent,
} from "./workspace/checkout-machine"
import { BaseBranchPicker } from "./workspace/selector"

/** How long a folder that was just picked may take to say which models it has. */
const LIST_FILLS_MS = 4_000

/**
 * Three good first things to ask in Chat. The last one puts its words in the box and opens the picker, so the letter
 * goes with them; the rest ask themselves.
 */
const CHAT_ASKS = [
  { key: "openrho.chat.ask.cook", file: false },
  { key: "openrho.chat.ask.remind", file: false },
  { key: "openrho.chat.ask.letter", file: true },
] as const

export const WorkspaceOnboardingSchema = Persistence.struct({
  used: Schema.Boolean,
})

export function NewSessionView(props: {
  composer: ComposerModel
  project: PromptProjectController
  workspace: NewSessionWorkspaceController
  /** A chat of the Chat side: one big box and three good first asks, with no word of code or folders anywhere. */
  chat?: boolean
  /** Moves this new chat to a folder. */
  select: (directory: string) => void
  location: ReturnType<typeof useNewSessionLocationDialog>
}) {
  const [onboarding, setOnboarding, , onboardingReady] = persisted(
    Persist.global("workspace-onboarding"),
    WorkspaceOnboardingSchema,
    { used: false },
  )

  const aboutYou = useAboutYou()
  const local = useLocal()
  const place = useWorkspaceLocation()
  const providers = useProviders(() => place().directory)
  // OpenRho: a fresh install signs in to RHOBEAR here; its catalog then gives the composer its default model. Until
  // the catalogs answer (or if they never do) it is the usual new chat, never a blank screen.
  // A key being tried is already a connection, so the start screen stays until it has answered.
  const [trying, setTrying] = createSignal(false)
  const known = createMemo(() => (trying() ? "sign-in" : firstRun(providers.anyConnection(), aboutYou.looking())))
  // A folder picked just now has no models for a moment: the chat stays, and only then is it a start without a model.
  const [stage, setStage] = createSignal(untrack(known))

  createEffect(
    on(known, (next) => {
      if (next !== "sign-in" || trying() || untrack(stage) !== "chat") return setStage(next)
      const timer = setTimeout(() => setStage(next), LIST_FILLS_MS)
      onCleanup(() => clearTimeout(timer))
    }),
  )

  const neverChatted = useNeverChatted()
  /** The first chat ever, with a model that can answer. */
  const fresh = () => neverChatted() && stage() === "chat" && !!props.composer.model.selection.current()
  const language = useLanguage()
  const openrho = useOpenRhoFrame()
  const server = useServer()
  const servers = useServers()
  const machine = useMachineName()
  const chatAgent = useChatAgent()
  const words = usePlaceWords()

  // The asks kept for this side of the app, made from the last chat there. Only in OpenRho's own start page.
  // Every Chat chat has a folder of its own, so Chat asks without one.
  const nextAsks = useNextAsks(
    () => (openrho() ? (props.chat ? "chat" : "code") : undefined),
    createMemo(() => (props.chat ? undefined : place().directory)),
  )

  // The machine is named only when it is not the one the person sits at.
  const who = () => {
    const agent = props.composer.startIn?.current()?.name ?? chatAgent.name(local.agent.current()?.name)

    return servers.current(server.conn)
      ? agent
      : language.t("openrho.agentOn", { agent, machine: machine(server.conn) })
  }

  const location = (project?: PromptProject) =>
    props.location({
      project,
      onWorkspace: (value) => {
        if (value !== "main") setOnboarding("used", true)
      },
    })

  /** The folder the chat will start in: the chosen worktree, else the project's own. */
  const startsIn = () => {
    const chosen = props.workspace.selection.value()

    return chosen === "main" || chosen === "create" ? props.workspace.project.root() : chosen
  }

  const gone = () => !!place().missing

  /** Puts a first ask in the box; the letter's also opens the picker, so the file goes with it. */
  const ask = (text: string, withFile = false) => {
    props.composer.dictation.replace(0, props.composer.value().length, text)

    if (withFile) return props.composer.attach()

    props.composer.view.submit.onSubmit()
  }

  /** Puts a suggestion in the box with the caret after it, and sends nothing. */
  const fill = (text: string) => props.composer.fill(text)

  return (
    <div class="@container relative flex flex-col min-h-0 h-full flex-1">
      <div
        data-component="new-session"
        data-openrho={openrho() ? "" : undefined}
        data-focus-scope
        class="relative isolate flex-1 min-h-0 overflow-hidden rounded-[10px] bg-v2-background-bg-base shadow-[var(--v2-elevation-raised)]"
      >
        <ComposerDropzone
          active={props.composer.state.drag === "active"}
          input={props.composer.model.selection.current()?.capabilities.input}
        />
        <Show when={stage() === "look" && openrho()}>
          <LookAround onStart={() => aboutYou.setLooking(false)} />
        </Show>
        <Show when={stage() === "sign-in"}>
          <OpenRhoSignIn
            directory={place().directory}
            selection={props.composer.model.selection}
            onBusy={setTrying}
            onDone={() => {
              aboutYou.refresh()
              props.composer.restoreFocus()
            }}
          />
        </Show>
        <Show
          when={!openrho()}
          fallback={
            <div class="rb-app or-new" classList={{ hidden: stage() === "sign-in" || stage() === "look" }}>
              <EmptyChat
                title={
                  props.chat
                    ? language.t("openrho.chat.title")
                    : fresh()
                      ? language.t("openrho.first.ask.title")
                      : undefined
                }
                // A Chat chat keeps no folder.
                place={
                  <Show when={!props.chat && startsIn()}>
                    <PlaceLine directory={startsIn()} gone={gone()} />
                  </Show>
                }
                ready={
                  // Only once a model can answer.
                  stage() === "chat" && props.composer.model.selection.current()
                    ? language.t("openrho.hero.ready", { agent: who() })
                    : undefined
                }
              >
                {/* Chat asks three everyday things first; Code asks the one thing a builder came to do. The kept
                    asks from the last chat of that side stand in their place when there are any. */}
                <Show
                  when={props.chat}
                  fallback={
                    <Show when={!props.composer.value().trim()}>
                      <Show
                        when={nextAsks().length > 0}
                        fallback={
                          <Show when={fresh()}>
                            <FirstAsk text={language.t("openrho.first.ask.suggestion")} onAsk={(text) => ask(text)} />
                          </Show>
                        }
                      >
                        <NextAsks asks={nextAsks()} fill={fill} />
                      </Show>
                    </Show>
                  }
                >
                  <Show when={stage() === "chat"}>
                    <ChatWith />
                  </Show>
                  <Show when={!props.composer.value().trim()}>
                    <Show
                      when={nextAsks().length > 0}
                      fallback={
                        <For each={CHAT_ASKS}>
                          {(item) => <FirstAsk text={language.t(item.key)} onAsk={(text) => ask(text, !!item.file)} />}
                        </For>
                      }
                    >
                      <NextAsks asks={nextAsks()} fill={fill} />
                    </Show>
                  </Show>
                </Show>
              </EmptyChat>
              <div class="or-dock">
                <RefusedNotice
                  directory={place().directory}
                  provider={props.composer.model.selection.current()?.provider}
                  selection={props.composer.model.selection}
                  reason={local.refused.reason}
                />
                <div data-slot="new-session-composer">
                  <Composer
                    model={props.composer}
                    // A Chat chat keeps no folder, so there is none to pick and no branch or copy to choose.
                    lead={
                      <Show when={!props.chat}>
                        <PlaceChip
                          project={props.project}
                          directory={startsIn()}
                          gone={gone()}
                          select={props.select}
                          onClose={props.composer.restoreFocus}
                        />
                      </Show>
                    }
                  />
                </div>
                <Show when={inOrbBar}>
                  <OrbChats />
                </Show>
                <Show when={!props.chat}>
                  <WhereRow workspace={props.workspace} onClose={props.composer.restoreFocus} />
                </Show>
              </div>
              {/* About this computer, so not while the window works on another one; and never in Chat. */}
              <Show when={!props.chat && stage() === "chat" && servers.current(server.conn)}>
                <GuardFirst sdk={server.ctx.sdk}>
                  <ReachQuestion />
                </GuardFirst>
              </Show>
            </div>
          }
        >
          <div
            class="absolute inset-x-0 top-[25.375%] flex justify-center px-6"
            classList={{ hidden: stage() === "sign-in" }}
          >
            <div class={NEW_SESSION_CONTENT_WIDTH}>
              <div class="mt-8 flex flex-col gap-3">
                <RefusedNotice
                  directory={place().directory}
                  provider={props.composer.model.selection.current()?.provider}
                  selection={props.composer.model.selection}
                  reason={local.refused.reason}
                />
                <div data-slot="new-session-composer" class="flex flex-col gap-1">
                  <div class="relative z-10">
                    <Composer model={props.composer} />
                  </div>
                  <Show when={props.project.selected()}>
                    {(project) => (
                      <NewSessionLocation
                        project={project()}
                        workspace={props.workspace}
                        onDone={props.composer.restoreFocus}
                        onboarding={onboardingReady() && !onboarding.used && props.workspace.bar.visible()}
                        onProjects={() => location()}
                        onWorktree={
                          props.workspace.bar.visible() && project().id && project().vcs === "git"
                            ? () => location(project())
                            : undefined
                        }
                      />
                    )}
                  </Show>
                  {/* A phone's window shows a folder by name only, and two folders can have one name. */}
                  <Show when={!props.chat && startsIn()}>
                    <div class="or-place-narrow">
                      <PlaceLine
                        directory={startsIn()}
                        gone={gone()}
                        lead={words.home(server, startsIn()) ? language.t("openrho.where.home") : undefined}
                        letters={30}
                      />
                    </div>
                  </Show>
                </div>
                <Show when={props.project.empty()}>
                  <PromptProjectAddButton controller={props.project} />
                </Show>
              </div>
            </div>
          </div>
        </Show>
        <Show when={stage() !== "sign-in" && !openrho()}>
          <NewSessionTips selection={props.composer.model.selection} onDone={props.composer.restoreFocus} />
        </Show>
      </div>
    </div>
  )
}

function NewSessionTips(props: { selection: ComposerModel["model"]["selection"]; onDone: () => void }) {
  const sdk = useWorkspaceLocation()
  const tip = createProviderTip(() => sdk().directory)

  return <ProviderTip tip={tip} selection={props.selection} onDone={props.onDone} />
}

// Keeps as many leading segments as fit, then "…/", then the last two segments. The cut always lands on a slash.
function fitPath(value: string, width: number, font: string) {
  const separator = value.includes("/") ? "/" : "\\"
  const parts = value.split(separator)
  const context = document.createElement("canvas").getContext("2d")

  if (!context) return { text: value, minimum: 0 }
  context.font = font
  const fits = (text: string) => context.measureText(text).width <= width
  const first = parts[0] === "" ? 2 : 1

  const candidates = Array.from({ length: Math.max(0, parts.length - 2 - first) }, (_, index) =>
    [...parts.slice(0, parts.length - 3 - index), "…", ...parts.slice(-2)].join(separator),
  )

  const minimum = candidates.at(-1) ?? value

  return {
    text: !width || fits(value) ? value : (candidates.find(fits) ?? minimum),
    minimum: context.measureText(minimum).width,
  }
}

const TRIGGER =
  "flex h-7 items-center gap-1.5 rounded-[4px] text-start ps-1.5 pe-2 text-v2-text-text-muted transition-[background-color,color] hover:bg-v2-overlay-simple-overlay-hover hover:text-v2-text-text-base"

function NewSessionLocation(props: {
  project: PromptProject
  workspace: NewSessionWorkspaceController
  onDone: () => void
  onboarding: boolean
  onProjects: () => void
  onWorktree?: () => void
}) {
  const language = useLanguage()
  const command = useCommand()
  const [layout, setLayout] = createStore({ width: 0, font: "" })

  command.register("new-session-worktree", () => [
    {
      id: "session.location.select",
      title: language.t("session.location.worktree"),
      category: language.t("command.category.workspace"),
      keybind: "mod+alt+o",
      disabled: !props.onWorktree,
      onSelect: props.onWorktree,
    },
  ])

  const [checkoutLabel, setCheckoutLabel] = createSignal(INITIAL_CHECKOUT_LABEL_STATE)

  const timers = new Map<number, ReturnType<typeof setTimeout>>()

  const dispatchCheckout = (event: CheckoutLabelEvent) =>
    untrack(() => {
      const next = transitionCheckoutLabel(checkoutLabel(), event)
      setCheckoutLabel(next.state)
      next.effects.forEach((effect) => {
        if (effect.type === "delay.stop") {
          clearTimeout(timers.get(effect.attempt))
          timers.delete(effect.attempt)

          return
        }

        timers.set(
          effect.attempt,
          setTimeout(
            () => dispatchCheckout({ type: "delay.elapsed", attempt: effect.attempt }),
            CHECKOUT_PLACEHOLDER_DELAY_MS,
          ),
        )
      })
    })

  const path = () => {
    const selection = props.workspace.selection.value()

    if (selection === "create") return

    return selection === "main" ? props.workspace.project.root() : selection
  }

  createComputed(() =>
    dispatchCheckout({
      type: "checkout.changed",
      directory: path() ?? props.workspace.project.root(),
      loaded: props.workspace.bar.checkout() !== undefined,
    }),
  )

  onCleanup(() => dispatchCheckout({ type: "disposed" }))

  const label = () => {
    const checkout = props.workspace.bar.checkout()

    return checkout && (checkout.branch || language.t("session.location.noBranch"))
  }

  const fitted = createMemo(() => fitPath(path() ?? "", layout.width, layout.font))

  return (
    <div class="relative flex min-h-9 min-w-0 items-center gap-3 ps-2 pe-1.5 text-[13px] font-[440] leading-[var(--line-height-compact)] tracking-[-0.04px]">
      <div class="flex min-w-0 max-w-full flex-wrap items-center gap-x-0 gap-y-1 py-1.5">
        <div class="flex min-w-0 max-w-full items-center">
          <Tooltip
            placement="top"
            openDelay={800}
            value={
              <span class="flex items-center gap-2">
                {language.t("session.new.project.trigger.tooltip")}
                <Show when={command.keybindParts("project.select").length}>
                  <Keybind keys={command.keybindParts("project.select")} variant="neutral" />
                </Show>
              </span>
            }
            class="flex min-w-0"
          >
            <button
              type="button"
              data-action="prompt-project"
              aria-haspopup="dialog"
              aria-description={language.t("session.new.project.trigger.tooltip")}
              class={`${TRIGGER} min-w-0`}
              onClick={props.onProjects}
            >
              <ProjectAvatar
                class="shrink-0"
                fallback={displayName(props.project)}
                src={getProjectAvatarSource(props.project.id, props.project.icon)}
                variant={getProjectAvatarVariant(props.project.icon?.color)}
                generated={getProjectAvatarGenerated(props.project)}
              />
              <span class="min-w-0 truncate">{displayName(props.project)}</span>
              <Icon name="chevron-down" class="shrink-0 text-v2-icon-icon-muted" />
            </button>
          </Tooltip>
          <Show when={props.onWorktree}>
            {(onWorktree) => (
              <Show
                when={props.workspace.selection.value() !== "create"}
                fallback={<BaseBranchPicker workspace={props.workspace} onDone={props.onDone} />}
              >
                <Tooltip
                  appearance={props.onboarding ? "large" : undefined}
                  placement="top"
                  openDelay={800}
                  value={
                    <div class="flex flex-col gap-1 text-start">
                      <Show when={props.onboarding}>
                        <div class="flex items-center gap-1.5 font-[530] text-v2-text-text-base">
                          <Icon name="outline-worktree" class="shrink-0 text-v2-text-text-accent" />
                          <span>{language.t("workspace.onboarding.title")}</span>
                        </div>
                        <span class="font-[440] text-v2-text-text-muted">
                          {language.t("workspace.onboarding.description")}
                        </span>
                      </Show>
                      <span
                        class="flex items-center justify-between gap-2"
                        classList={{ "font-[440] text-v2-text-text-muted": props.onboarding }}
                      >
                        {language.t("session.location.worktree")}
                        <Show when={command.keybindParts("session.location.select").length}>
                          <Keybind keys={command.keybindParts("session.location.select")} variant="neutral" />
                        </Show>
                      </span>
                    </div>
                  }
                  contentClass={props.onboarding ? "max-w-[280px]" : undefined}
                  class="flex min-w-0 max-w-[220px]"
                >
                  <button
                    type="button"
                    data-action="prompt-worktree"
                    aria-haspopup="dialog"
                    aria-label={label() ?? language.t("session.location.worktree")}
                    aria-busy={selectCheckoutSkeleton(checkoutLabel())}
                    aria-description={language.t("session.location.worktree")}
                    class={`${TRIGGER} min-w-0`}
                    onClick={onWorktree()}
                  >
                    <Icon name="branch" size="normal" class="shrink-0 text-v2-icon-icon-muted" />
                    <Switch>
                      <Match when={label()}>
                        {(label) => (
                          <span dir="auto" class="min-w-0 truncate">
                            {label()}
                          </span>
                        )}
                      </Match>
                      <Match when={selectCheckoutSkeleton(checkoutLabel())}>
                        <span aria-hidden="true" class="h-2 w-12 shrink-0 rounded-full bg-v2-background-bg-layer-02" />
                      </Match>
                    </Switch>
                    <Show when={props.onboarding}>
                      <span
                        data-slot="workspace-onboarding-dot"
                        aria-hidden="true"
                        class="size-1.5 shrink-0 rounded-full bg-v2-text-text-accent"
                      />
                    </Show>
                  </button>
                </Tooltip>
              </Show>
            )}
          </Show>
        </div>
      </div>
      {/* An open tooltip can outlive this row; keep its path instead of a stale Show accessor. */}
      <Show when={path()} keyed>
        {(directory) => (
          <div
            class="flex min-w-0 flex-1 justify-end pe-1.5 @max-[560px]:hidden"
            style={{ "min-width": `min(50%, ${Math.ceil(fitted().minimum) + 6}px)` }}
          >
            <Tooltip
              placement="top"
              value={directory}
              disabled={fitted().text === directory && fitted().minimum <= layout.width}
              class="flex min-w-0 flex-1"
              contentClass="max-w-[calc(100vw-32px)] break-all"
            >
              <span
                ref={(row) =>
                  createResizeObserver(row, () =>
                    setLayout({
                      width: row.clientWidth,
                      font: getComputedStyle(row).font,
                    }),
                  )
                }
                class="flex min-w-0 flex-1 items-center justify-end"
                dir="ltr"
              >
                <span
                  data-slot="new-session-location-path"
                  class="min-w-0 cursor-text select-text overflow-hidden whitespace-nowrap text-v2-text-text-faint [direction:rtl] [text-align:end]"
                  onCopy={(event) => {
                    if (!event.clipboardData || window.getSelection()?.toString() !== fitted().text) return
                    event.clipboardData.setData("text/plain", directory)
                    event.preventDefault()
                  }}
                >
                  <bdi dir="ltr">{fitted().text}</bdi>
                </span>
              </span>
            </Tooltip>
          </div>
        )}
      </Show>
    </div>
  )
}
