import { Show, createEffect, createMemo, createSignal, on, onCleanup, untrack, type JSX } from "solid-js"
import { makeEventListener } from "@solid-primitives/event-listener"
import { inOrbBar } from "@/runtime/orb-bar"
import { createMediaQuery } from "@solid-primitives/media"
import { Badge } from "@openrho/ui/badge"
import { Button } from "@openrho/ui/button"
import { useDialog } from "@openrho/ui/context/dialog"
import { Icon } from "@openrho/ui/icon"
import { Keybind } from "@openrho/ui/keybind"
import { Slash } from "@openrho/ui/slash"
import { Tooltip } from "@openrho/ui/tooltip"
import { ComposerEditor } from "./editor/editor"
import { DialogSelectModel, ModelSelectorDrawer } from "@/providers/models/select-dialog"
import { DialogSelectModelUnpaid } from "@/providers/models/unpaid"
import { ModelPresetControl } from "@/providers/models/preset-menu"
import { useSettings } from "@/settings/model"
import { useArrivingModels } from "@/openrho/arriving-models"
import { AllRefusedNotice } from "@/openrho/refused-notice"
import { NoModelNotice } from "@/openrho/no-model-notice"
import { formatKeybind, useCommand } from "@/shell/commands/command"
import { useLanguage } from "@/runtime/i18n/language"
import type { ModelBadge } from "./adapter"
import { composerSecrets, secretScopeKey } from "@/secrets/composer-secret-state"
import { InlineSecretBar } from "@/secrets/inline-secret-bar"
import { SecretNoticeLine } from "@/secrets/notice"
import { PrivateCard } from "@/secrets/private-card"
import { useSessionLayout } from "@/session/session-layout"
import { createEnvSecretsEnabled } from "@/secrets/enabled"
import { useData } from "@/runtime/server/current"
import { useWorkspaceLocation } from "@/workspaces/location"
import { InstructionsNotice } from "@/openrho/instructions-notice"
import { ConnectorsPill } from "@/openrho/chat-connectors"
import { FreeChatLine } from "@/openrho/free-chat"
import { CHAT_AGENT } from "@/openrho/chat-side-model"
import { SettingsProblemNotice } from "@/openrho/settings-problem-notice"
import { MemoryNotice } from "@/openrho/memory-notice"
import { DictationButton, DictationStatus, useDictation } from "@/dictation/control"
import { EarStatusLine } from "@/voice/ear"
import { useChatAgent } from "@/openrho/chat-agent"
import { useLocal } from "@/providers/models/selection"
import { BoxPills, onTheMonth } from "@/openrho/box/pills"
import { useOpenRhoFrame } from "@/openrho/frame"
import type { ComposerModel } from "./model"
import { useVoiceBox } from "./voice-box"
import { useTalk } from "@/voice/composer"
import { ReadAloudButton } from "@/openrho/box/read-aloud"
import { useSilence } from "@/voice-read/session"
import type { ComposerModelLabel } from "./model-label"
import {
  createModelChipState,
  selectModelChipPending,
  transitionModelChip,
  type ModelChipEvent,
} from "./model-chip-machine"

/** A model that did not come within this time after the list arrived is not available. */
const MODEL_GONE_MS = 6_000

export function Composer(props: {
  class?: string
  model: ComposerModel
  borderUnderlay?: boolean
  readOnly?: boolean
  suggestionBoundary?: () => HTMLElement | undefined
  /** A pill in front of the box's others, there from the first moment. */
  lead?: JSX.Element
}) {
  const dialog = useDialog()
  const command = useCommand()
  const language = useLanguage()
  const data = useData()
  const workspace = useWorkspaceLocation()

  const envSecrets = createEnvSecretsEnabled(
    () => data,
    () => workspace().directory,
  )

  const layout = useSessionLayout()
  const secretScope = () => secretScopeKey(layout.params.id, workspace().directory)

  const settings = useSettings()
  const models = useArrivingModels(() => workspace().directory)
  const mobile = createMediaQuery("(max-width: 767px)")
  const openrho = useOpenRhoFrame()
  const local = useLocal()
  const chatAgent = useChatAgent()
  const silence = useSilence()

  // The preset menu (Settings › Experimental) stands in for the model dialog on wider screens, once the catalog has
  // loaded and for accounts that can choose a model.
  const dictation = useDictation(props.model, silence)
  const talk = useTalk(props.model)
  useVoiceBox({ model: props.model, dictation, sessionID: () => layout.params.id })

  const presetMenu = () =>
    settings.general.modelPresets() !== "off" && !mobile() && !props.model.model.loading && props.model.model.paid

  // Right after a start the list of models fills up provider by provider: one that is not there yet is not gone.
  const [gone, setGone] = createSignal(false)

  createEffect(
    on(
      () => {
        const selection = props.model.model.selection
        const key = selection.key()

        return key && !selection.current() && !props.model.model.loading
          ? `${key.providerID}/${key.modelID}`
          : undefined
      },
      (missing) => {
        setGone(false)

        if (!missing) return
        const timer = setTimeout(() => setGone(true), MODEL_GONE_MS)
        onCleanup(() => clearTimeout(timer))
      },
    ),
  )

  const holds = () => {
    const model = props.model.model.selection.current()

    return model && { name: model.name, context: model.limit.context }
  }

  const modelName = () => {
    const preview = props.model.model.preview

    if (preview) return preview.model
    const selection = props.model.model.selection
    // The speed shows beside the name, so the name is the model's own.
    const model = selection.standard?.() ?? selection.current()

    if (model) return model.name
    const key = selection.key()

    if (key && gone()) return language.t("dialog.model.unavailable", { model: key.modelID })

    if (key) return language.t("openrho.model.arriving")

    if (models.arriving()) return language.t("openrho.model.arriving")

    return language.t("dialog.model.select.title")
  }

  // While the default's key is being tried no model is named: which one answers is what is being found out.
  const checking = () => !!props.model.model.selection.trying?.()

  const modelLabel = () => {
    if (checking()) return { model: language.t("openrho.model.checking") }

    const preview = props.model.model.preview
    const label = preview ? preview.label : props.model.model.label

    if (label) return label

    return { provider: preview ? preview.provider : props.model.model.providerName, model: modelName() }
  }

  return (
    <div class="relative flex flex-col gap-3">
      <Show
        when={!checking() && !props.model.model.loading && props.model.model.selection.refused?.().length}
        fallback={
          <Show when={props.model.needsModel?.()}>
            <NoModelNotice directory={workspace().directory} selection={props.model.model.selection} />
          </Show>
        }
      >
        <AllRefusedNotice
          directory={workspace().directory}
          selection={props.model.model.selection}
          refused={props.model.model.selection.refused?.() ?? []}
          held={!!props.model.needsModel?.()}
        />
      </Show>
      <Show when={props.model.unanswered?.()}>
        <p class="rb-app rb-card rb-pad openrho-refused" data-component="openrho-unanswered" role="status">
          {language.t("openrho.model.unanswered", { model: modelName() })}
        </p>
      </Show>
      <Show when={openrho()}>
        <SettingsProblemNotice />
        <InstructionsNotice sessionID={layout.params.id} model={holds()} />
        <MemoryNotice />
      </Show>
      <DictationStatus dictation={dictation} />
      <Show when={props.model.privateHold}>{(hold) => <PrivateCard hold={hold()} />}</Show>
      <EarStatusLine />
      <ComposerEditor
        controller={props.model}
        dictation={
          <>
            <Show when={openrho()}>
              <ReadAloudButton />
            </Show>
            <DictationButton dictation={dictation} />
          </>
        }
        onStop={silence}
        onTalk={props.readOnly ? undefined : talk()}
        borderUnderlay={props.borderUnderlay}
        readOnly={props.readOnly}
        class={props.class}
        leadControl={props.lead}
        modelControlsVisible={!props.model.model.loading || !!props.model.model.preview}
        modelControlTunes={presetMenu()}
        attachKeybind={command.keybindParts("file.attach")}
        attachShortcut={command.keybind("file.attach")}
        alternateKeybind={[formatKeybind("mod", language.t), "↵"]}
        queueFirstKeybind={[formatKeybind("alt", language.t), "↵"]}
        queueFirstLabel={language.t("session.queue.first")}
        exitShellKeybind={[formatKeybind("esc", language.t)]}
        suggestionBoundary={props.suggestionBoundary}
        secrets={envSecrets() ? composerSecrets.attached(secretScope()) : undefined}
        secretLabel={language.t("settings.secrets.action.add")}
        onAddSecret={envSecrets() ? () => composerSecrets.open(secretScope()) : undefined}
        onSecretClick={(secret) =>
          composerSecrets.open(secretScope(), {
            mode: "rotate",
            name: secret.name,
            scope: secret.scope,
            projectID: secret.projectID,
          })
        }
        onSecretRemove={(name) => composerSecrets.detach(secretScope(), name)}
        secretEditor={
          // Only while a draft is open: the editor wraps whatever it gets in padding, so an empty element would still show.
          envSecrets() && composerSecrets.draft(secretScope()) ? (
            <Show when={composerSecrets.draft(secretScope())} keyed>
              {(draft) => (
                <InlineSecretBar
                  mode={draft.mode}
                  initialName={draft.name}
                  initialScope={draft.scope}
                  projectID={draft.mode === "rotate" ? draft.projectID : workspace().current?.project.id}
                  onSaved={(saved) => {
                    composerSecrets.attach(secretScope(), saved)
                    composerSecrets.close(secretScope())
                    props.model.restoreFocus()
                  }}
                  onCancel={() => {
                    composerSecrets.close(secretScope())
                    props.model.restoreFocus()
                  }}
                />
              )}
            </Show>
          ) : undefined
        }
        placeholder={() =>
          inOrbBar
            ? language.t("orb.bar.ask")
            : openrho()
              ? language.t(
                props.model.view.submit.stopping() ? "openrho.composer.working" : "openrho.composer.placeholder",
                { agent: props.model.startIn?.current()?.name ?? chatAgent.name(local.agent.current()?.name) },
              )
            : undefined
        }
        modelControl={
          <Show
            when={!openrho()}
            fallback={<BoxPills model={props.model} name={modelLabel().model} busy={checking()} />}
          >
            <ComposerModelControl
              presets={presetMenu()}
              loading={props.model.model.loading}
              preview={!!props.model.model.preview}
              paid={props.model.model.paid}
              badge={checking() ? undefined : (props.model.model.preview ?? props.model.model).badge}
              title={language.t("command.model.choose")}
              keybind={command.keybindParts("model.choose")}
              model={props.model.model.selection}
              label={modelLabel()}
              onClose={props.model.restoreFocus}
              onUnpaidClick={() => dialog.show(() => <DialogSelectModelUnpaid model={props.model.model.selection} />)}
            />
          </Show>
        }
      />
      <Show when={props.model.secretPaste}>{(paste) => <SecretNoticeLine paste={paste()} />}</Show>
      {/* In a narrow window too: who pays, and what this chat may use, is never left unsaid. */}
      <Show when={local.agent.current()?.name === CHAT_AGENT}>
        <Show when={!openrho()}>
          <div class="rb-app or-free">
            <ConnectorsPill
              working={props.model.view.submit.stopping()}
              month={onTheMonth(props.model.model.selection.current())}
              onClose={props.model.restoreFocus}
            />
          </div>
        </Show>
        <FreeChatLine
          working={!!layout.params.id && data.session.status(layout.params.id) === "running"}
          directory={workspace().directory}
          selection={props.model.model.selection}
        />
      </Show>
    </div>
  )
}

function ComposerModelControl(props: {
  presets: boolean
  loading: boolean
  preview: boolean
  paid: boolean
  badge?: ModelBadge
  title: string
  keybind: string[]
  model: ComposerModel["model"]["selection"]
  label: ComposerModelLabel
  onClose: () => void
  onUnpaidClick: () => void
}) {
  // A preview paints the chip in its resting state, and the loaded names replace it in place.
  const shouldAnimate = createMemo<boolean>((previous) => previous ?? (props.loading && !props.preview))
  const mobile = createMediaQuery("(max-width: 767px)")
  const dialog = useDialog()
  const language = useLanguage()

  const badge = () => {
    const value = props.badge

    if (!value) return

    return { label: language.t("model.tag.free"), danger: false }
  }

  const open = (detail: number) => {
    if (!props.paid) return props.onUnpaidClick()
    // A pointer open keeps focus in the composer, so the dialog returns it to the caret. A keyboard open
    // (a click with no pointer presses) returns focus to this trigger instead of moving it to the editor.
    void dialog.show(() => <DialogSelectModel model={props.model} />, detail === 0 ? undefined : props.onClose)
  }

  // A previewed chip is visible before the catalog loads, so a click on it opens the dialog once loading finishes,
  // unless the user moved on first.
  const [chip, setChip] = createSignal(createModelChipState())
  const pending = createMemo(() => selectModelChipPending(chip()))
  let timer: ReturnType<typeof setTimeout> | undefined
  let trigger: HTMLButtonElement | undefined

  const dispatch = (event: ModelChipEvent) => {
    const next = transitionModelChip(chip(), event)
    setChip(next.state)
    next.effects.forEach((effect) => {
      if (effect.type === "open") return open(effect.detail)
      clearTimeout(timer)

      if (effect.type === "timer.start")
        timer = setTimeout(() => dispatch({ type: "timed-out", attempt: effect.attempt }), effect.delayMs)
    })
  }

  createEffect(() => {
    if (!props.loading) untrack(() => dispatch({ type: "loaded", mobile: mobile(), dialogOpen: !!dialog.active }))
  })

  createEffect(() => {
    if (mobile() || dialog.active) untrack(() => dispatch({ type: "cancelled" }))
  })

  // Any other press, key or window switch means the user moved on, so the late catalog must not pop the dialog.
  createEffect(() => {
    if (!pending()) return
    const cancel = () => dispatch({ type: "cancelled" })
    makeEventListener(
      document,
      "pointerdown",
      (event) => {
        if (!(event.target instanceof Node && trigger?.contains(event.target))) cancel()
      },
      { capture: true },
    )
    makeEventListener(document, "keydown", cancel, { capture: true })
    makeEventListener(window, "blur", cancel)
  })

  onCleanup(() => dispatch({ type: "disposed" }))

  const content = () => (
    <>
      <span class="flex min-w-0 whitespace-nowrap leading-4">
        <Show when={props.label.provider}>
          {(name) => (
            <>
              <bdi class="min-w-0 shrink-[2] truncate text-v2-text-text-faint">{name()}</bdi>
              <Slash />
              <span class="sr-only">{" / "}</span>
            </>
          )}
        </Show>
        <bdi class="min-w-0 truncate">{props.label.model}</bdi>
      </span>
      <Show when={badge()}>
        {(item) => (
          <Badge class="shrink-0" variant={item().danger ? "danger" : "neutral"}>
            {item().label}
          </Badge>
        )}
      </Show>
      <span class="-ml-0.5 -mr-1 flex shrink-0">
        <Icon name="chevron-down" />
      </span>
    </>
  )

  return (
    <Show when={!props.loading || props.preview}>
      <Show when={props.presets} fallback={chipControl()}>
        <ModelPresetControl model={props.model} title={props.title} keybind={props.keybind} onClose={props.onClose} />
      </Show>
    </Show>
  )

  function chipControl() {
    return (
      <Tooltip
        inactive={mobile()}
        placement="top"
        value={
          <>
            {props.title}
            <Keybind keys={props.keybind} variant="neutral" />
          </>
        }
      >
        {/* While loading, the drawer would open on a catalog that isn't there yet, so the inert chip stands in. */}
        <Show
          when={mobile() && !props.loading}
          fallback={
            <Button
              ref={trigger}
              data-action="composer-model"
              data-control-type="dialog"
              variant="ghost-muted"
              size="normal"
              class="min-w-0 max-w-[60cqw] justify-start ![font-weight:440]"
              classList={{ "animate-in fade-in": shouldAnimate() }}
              style={{ height: "28px" }}
              aria-busy={pending() || undefined}
              onMouseDown={(event: MouseEvent) => event.preventDefault()}
              onClick={(event: MouseEvent) =>
                dispatch({
                  type: "clicked",
                  detail: event.detail,
                  loading: props.loading,
                  mobile: mobile(),
                  dialogOpen: !!dialog.active,
                })
              }
            >
              {content()}
            </Button>
          }
        >
          <ModelSelectorDrawer
            model={props.model}
            trigger={(triggerProps) => (
              <Button
                {...triggerProps}
                variant="ghost-muted"
                size="normal"
                style={{ height: "28px" }}
                class="min-w-0 max-w-[60cqw] justify-start ![font-weight:440]"
                classList={{ "animate-in fade-in": shouldAnimate() }}
                data-action="composer-model"
                data-control-type="drawer"
              >
                {content()}
              </Button>
            )}
            onClose={props.onClose}
          />
        </Show>
      </Tooltip>
    )
  }
}
