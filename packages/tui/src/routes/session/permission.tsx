import { createStore } from "solid-js/store"
import { createMemo, For, Match, onCleanup, Show, Switch } from "solid-js"
import { Portal, usePaste, useRenderer, useTerminalDimensions, type JSX } from "@opentui/solid"
import { decodePasteBytes, stripAnsiSequences, type TextareaRenderable } from "@opentui/core"
import { useTheme, useThemes } from "../../context/theme"
import type { PermissionReply, PermissionRequest } from "@openrho/client"
import { SplitBorder } from "../../ui/border"
import { useData } from "../../context/data"
import { filetype } from "../../util/filetype"
import {
  permissionAlwaysLines,
  permissionChoices,
  permissionGuarded,
  permissionPresentation,
} from "../../util/permission"
import { getScrollAcceleration } from "../../util/scroll"
import { useConfig, useCursorStyle } from "../../config"
import { Keymap } from "../../context/keymap"
import { useInteractivity } from "../../context/interactivity"
import { usePathFormatter } from "../../context/path-format"
import { SimulationSemantics } from "../../simulation/semantics"
import { PatchDiff } from "../../component/patch-diff"
import { useToast } from "../../ui/toast"
import { usePromptRef } from "../../context/prompt"
import { useDialog } from "../../ui/dialog"
import { ANSWER_KEYS, createAnswerGuard, typedText, walkAnswers } from "../../util/answer-guard"

type PermissionStage = "permission" | "reject"

function EditBody(props: { file?: string; diff?: string; patch?: string }) {
  const theme = useTheme()
  const themes = useThemes()
  const syntax = themes.currentSyntax
  const config = useConfig().data
  const dimensions = useTerminalDimensions()

  const filepath = createMemo(() => props.file ?? "")
  const diff = createMemo(() => props.diff ?? "")

  const view = createMemo(() => {
    const diffView = config.diffs?.view
    if (diffView === "unified") return "unified"
    if (diffView === "split") return "split"
    return dimensions().width > 120 ? "split" : "unified"
  })

  const ft = createMemo(() => filetype(filepath()))
  const scrollAcceleration = createMemo(() => getScrollAcceleration(config))

  return (
    <box flexDirection="column" gap={1}>
      <Show when={diff()}>
        <scrollbox
          height="100%"
          scrollAcceleration={scrollAcceleration()}
          verticalScrollbarOptions={{
            trackOptions: {
              backgroundColor: theme.background.base,
              foregroundColor: theme.scrollbar.base,
            },
          }}
        >
          <PatchDiff
            diff={diff()}
            hunkFg={theme.diff.text.hunkHeader}
            view={view()}
            filetype={ft()}
            syntaxStyle={syntax()}
            showLineNumbers={true}
            width="100%"
            wrapMode="word"
            fg={theme.text.base}
            addedBg={theme.diff.background.added}
            removedBg={theme.diff.background.removed}
            contextBg={theme.diff.background.context}
            addedSignColor={theme.diff.highlight.added}
            removedSignColor={theme.diff.highlight.removed}
            lineNumberFg={theme.diff.lineNumber.text}
            lineNumberBg={theme.diff.background.context}
            addedLineNumberBg={theme.diff.lineNumber.background.added}
            removedLineNumberBg={theme.diff.lineNumber.background.removed}
          />
        </scrollbox>
      </Show>
      <Show when={!diff()}>
        <Show
          when={props.patch}
          fallback={
            <box paddingLeft={1}>
              <text fg={theme.text.muted}>No diff provided</text>
            </box>
          }
        >
          {(patch) => (
            <scrollbox
              height="100%"
              scrollAcceleration={scrollAcceleration()}
              verticalScrollbarOptions={{
                trackOptions: {
                  backgroundColor: theme.background.base,
                  foregroundColor: theme.scrollbar.base,
                },
              }}
            >
              <code
                filetype="diff"
                drawUnstyledText={false}
                streaming={true}
                syntaxStyle={syntax()}
                content={patch()}
                fg={theme.text.muted}
              />
            </scrollbox>
          )}
        </Show>
      </Show>
    </box>
  )
}

export function PermissionPrompt(props: { request: PermissionRequest; directory?: string }) {
  const data = useData()
  const toast = useToast()
  const [store, setStore] = createStore({
    stage: "permission" as PermissionStage,
  })
  const pathFormatter = usePathFormatter()
  const session = createMemo(() => data.session.get(props.request.sessionID))

  const source = createMemo(() => {
    const tool = props.request.source
    if (!tool) return { input: undefined, metadata: undefined }
    const message = data.session.message.get(props.request.sessionID, tool.messageID)
    if (message?.type !== "assistant") return { input: undefined, metadata: undefined }
    const part = message.content.find((part) => part.type === "tool" && part.id === tool.id)
    if (part?.type === "tool" && part.state.status !== "streaming") {
      return { input: part.state.input, metadata: part.state.metadata }
    }
    return { input: undefined, metadata: undefined }
  })

  const theme = useTheme()
  const promptRef = usePromptRef()

  const guarded = () => permissionGuarded(props.request)

  function reply(value: PermissionReply, message?: string) {
    void data.session.permission
      .reply({ sessionID: props.request.sessionID, requestID: props.request.id, decision: value, message })
      .catch((error: unknown) => toast.error(error))
  }

  return (
    <Switch>
      <Match when={store.stage === "reject"}>
        <RejectPrompt
          action={props.request.action}
          instance={props.request.id}
          onConfirm={(message) => {
            reply("reject", message || undefined)
          }}
          onCancel={() => {
            setStore("stage", "permission")
          }}
        />
      </Match>
      <Match when={store.stage === "permission"}>
        {(() => {
          const current = permissionPresentation(
            {
              action: props.request.action,
              resources: props.request.resources,
              metadata: props.request.metadata,
              input: source().input,
              toolMetadata: source().metadata,
            },
            pathFormatter.format,
          )
          const presentationBody = () =>
            props.request.action === "edit" && !guarded() ? (
              <EditBody file={current.file} diff={current.diff} patch={current.patch} />
            ) : props.request.action === "external_directory" ? (
              <Show when={current.lines.length > 0}>
                <box paddingLeft={1} gap={1}>
                  <text fg={theme.text.muted}>Patterns</text>
                  <box>
                    <For each={current.lines}>{(line) => <text fg={theme.text.base}>{line}</text>}</For>
                  </box>
                </box>
              </Show>
            ) : (
              <box paddingLeft={1}>
                <For each={current.lines}>
                  {(line) => (
                    <text
                      fg={
                        props.request.action === "shell" ||
                        props.request.action === "subagent" ||
                        props.request.action === "task"
                          ? theme.text.base
                          : theme.text.muted
                      }
                    >
                      {line}
                    </text>
                  )}
                </For>
              </box>
            )

          const header = () => (
            <box flexDirection="column" gap={0}>
              <box flexDirection="row" gap={1} flexShrink={0}>
                <text fg={theme.text.feedback.warning.base}>{"△"}</text>
                <text fg={theme.text.base}>Needs you</text>
              </box>
              <Show when={(props.request.action !== "shell" || guarded()) && current.title}>
                <box flexDirection="row" gap={1} paddingLeft={2} flexShrink={0}>
                  <text fg={theme.text.muted} flexShrink={0}>
                    {current.icon}
                  </text>
                  <text fg={theme.text.base}>{current.title}</text>
                </box>
              </Show>
            </box>
          )

          const body = (
            <SessionQuestion
              title="Permission required"
              semanticLabel={permissionSemanticLabel(props.request.action, current.title)}
              instance={props.request.id}
              header={header()}
              body={(option) => (
                <Show
                  when={option === "always"}
                  fallback={
                    <>
                      {presentationBody()}
                      <For
                        each={props.request.resources.filter(
                          (resource) =>
                            !current.lines.includes(resource) &&
                            !current.lines.includes(`$ ${resource}`) &&
                            !current.lines.includes(`- ${resource}`),
                        )}
                      >
                        {(resource) => (
                          <text fg={theme.text.base} wrapMode="word">
                            {resource}
                          </text>
                        )}
                      </For>
                    </>
                  }
                >
                  <box paddingLeft={1} gap={1}>
                    <For each={permissionAlwaysLines(props.request)}>
                      {(line, index) => <text fg={index() === 0 ? theme.text.muted : theme.text.base}>{line}</text>}
                    </For>
                  </box>
                </Show>
              )}
              options={
                Object.fromEntries(
                  permissionChoices(props.request).map((choice) => [choice.decision, choice.label]),
                ) as Record<PermissionReply, string>
              }
              escapeKey="reject"
              fullscreen
              // The message box waits under this card: what is typed goes on in it.
              onType={(text) => promptRef.current?.insert(text)}
              onSelect={(option) => {
                if (option === "always") {
                  reply("always")
                  return
                }
                if (option === "reject") {
                  if (session()?.parentID) {
                    setStore("stage", "reject")
                    return
                  }
                  reply("reject")
                  return
                }
                reply("once")
              }}
            />
          )

          return body
        })()}
      </Match>
    </Switch>
  )
}

/**
 * The keys of a question asked in an action card. The message box keeps the keyboard until an arrow or Tab goes to No;
 * Tab walks on to the other answers, Enter answers, and any other key goes back to the text.
 */
export function PermissionCardKeys(props: { request: PermissionRequest }) {
  const data = useData()
  const toast = useToast()
  const promptRef = usePromptRef()
  const keymap = Keymap.use()
  const dialog = useDialog()
  const enabled = useInteractivity()
  const guard = createAnswerGuard()
  const active = () =>
    enabled() && dialog.stack.length === 0 && (!!promptRef.answering || promptRef.current?.focused !== false)
  const leave = () => {
    promptRef.answer(undefined)
    promptRef.current?.focus()
  }
  // Only when the key has nothing to do in the text.
  const no = (free: boolean) => {
    if (!free && !promptRef.answering) return false
    if (guard.ready()) promptRef.answer({ chosen: "reject" })
  }
  const walk = (step: number) => {
    const answering = promptRef.answering
    if (!answering) return no(top())
    if (!guard.ready()) return
    const all = permissionChoices(props.request).map((choice) => choice.decision)
    promptRef.answer({ chosen: walkAnswers(all, answering.chosen, step) })
  }
  const empty = () => promptRef.current?.empty !== false
  const top = () => promptRef.current?.top !== false
  onCleanup(() => promptRef.answer(undefined))
  onCleanup(
    keymap.intercept("key", ({ event }) => {
      if (!active()) return guard.restart()
      guard.key(event)
      // The box is focused before the key reaches it, so a letter that leaves the answers is typed there.
      if (!promptRef.answering || !guard.letsGo(event)) return
      if (ANSWER_KEYS.has(event.name)) promptRef.answer({ chosen: "reject" })
      else leave()
    }),
  )
  usePaste(() => {
    if (active() && promptRef.answering) leave()
  })

  Keymap.createLayer(() => ({
    mode: "base",
    priority: 2,
    enabled: active,
    commands: [
      { bind: "up", title: "Go to No", run: () => no(top()) },
      { bind: "down", title: "Go to No", run: () => no(false) },
      { bind: "left,right", title: "Go to No", run: () => no(empty()) },
      { bind: "tab", title: "Next answer", run: () => walk(1) },
      { bind: "shift+tab", title: "Previous answer", run: () => (promptRef.answering ? walk(-1) : false) },
      {
        bind: "return",
        title: "Answer",
        run: () => {
          // The end of a sentence that was under way when the question came: it stays in the box, unsent.
          if (!promptRef.answering) return guard.settled() ? false : undefined
          const decision = promptRef.answering.chosen
          if (!guard.ready() || !decision) return
          void data.session.permission
            .reply({
              sessionID: props.request.sessionID,
              requestID: props.request.id,
              decision,
            })
            .catch((error: unknown) => toast.error(error))
        },
      },
    ].map((command) => ({ ...command, group: "Permission" })),
  }))
  return null
}

export function permissionSemanticLabel(action: string, title?: string) {
  return `Permission required: ${title ?? action}`
}

function RejectPrompt(props: {
  action: string
  instance: string
  onConfirm: (message: string) => void
  onCancel: () => void
}) {
  let input: TextareaRenderable
  const enabled = useInteractivity()
  const theme = useTheme()
  const cursorStyle = useCursorStyle()
  const dimensions = useTerminalDimensions()
  const narrow = createMemo(() => dimensions().width < 80)
  Keymap.createLayer(() => ({
    mode: "base",
    commands: [
      {
        id: "app.exit",
        title: "Cancel permission rejection",
        group: "Permission",
        run(_input, event) {
          if (event?.ctrl && event.name === "c" && input.plainText) {
            input.setText("")
            return
          }
          props.onCancel()
        },
      },
      { bind: "escape", title: "Cancel permission rejection", group: "Permission", run: () => props.onCancel() },
      {
        bind: "return",
        title: "Confirm permission rejection",
        group: "Permission",
        run: () => props.onConfirm(input.plainText),
      },
    ],
  }))

  return (
    <box
      id="session.permission.reject"
      ref={SimulationSemantics.bind(() => ({
        instance: props.instance,
        role: "dialog",
        label: `Reject permission: ${props.action}`,
      }))}
      backgroundColor={theme.background.raised.base}
      border={["left"]}
      borderColor={theme.text.feedback.error.base}
      customBorderChars={SplitBorder.customBorderChars}
    >
      <box gap={1} paddingLeft={1} paddingRight={3} paddingTop={1} paddingBottom={1}>
        <box flexDirection="row" gap={1} paddingLeft={1}>
          <text fg={theme.text.feedback.error.base}>{"△"}</text>
          <text fg={theme.text.base}>Reject permission</text>
        </box>
        <box paddingLeft={1}>
          <text fg={theme.text.muted}>Tell rho what to do differently</text>
        </box>
      </box>
      <box
        flexDirection={narrow() ? "column" : "row"}
        flexShrink={0}
        paddingTop={1}
        paddingLeft={2}
        paddingRight={3}
        paddingBottom={1}
        backgroundColor={theme.decrease(theme.background.raised.base)}
        justifyContent={narrow() ? "flex-start" : "space-between"}
        alignItems={narrow() ? "flex-start" : "center"}
        gap={1}
      >
        <textarea
          id="session.permission.reject.message"
          ref={(val: TextareaRenderable) => {
            input = val
            SimulationSemantics.bind(() => ({
              instance: props.instance,
              role: "textbox",
              label: "Rejection reason",
              focused: val.focused,
              disabled: false,
            }))(val)
            val.traits = { status: "REJECT" }
          }}
          focused={enabled()}
          textColor={theme.text.base}
          focusedTextColor={theme.text.base}
          cursorColor={theme.text.base}
          cursorStyle={cursorStyle()}
        />
        <box
          id="session.permission.reject.actions"
          ref={SimulationSemantics.bind(() => ({
            instance: props.instance,
            role: "group",
            label: "Rejection actions",
          }))}
          flexDirection="row"
          gap={2}
          flexShrink={0}
        >
          <box
            id="session.permission.reject.confirm"
            ref={SimulationSemantics.bind(() => ({
              instance: props.instance,
              role: "button",
              label: "Confirm rejection",
              disabled: false,
            }))}
            onMouseUp={() => props.onConfirm(input.plainText)}
          >
            <text fg={theme.text.base}>
              enter <span style={{ fg: theme.text.muted }}>confirm</span>
            </text>
          </box>
          <box
            id="session.permission.reject.cancel"
            ref={SimulationSemantics.bind(() => ({
              instance: props.instance,
              role: "button",
              label: "Cancel rejection",
              disabled: false,
            }))}
            onMouseUp={props.onCancel}
          >
            <text fg={theme.text.base}>
              esc <span style={{ fg: theme.text.muted }}>cancel</span>
            </text>
          </box>
        </box>
      </box>
    </box>
  )
}

export function SessionQuestion<const T extends Record<string, string>>(props: {
  title: string
  semanticLabel?: string
  instance: string
  id?: string
  group?: string
  choicesLabel?: string
  header?: JSX.Element
  body: JSX.Element | ((option: keyof T | undefined) => JSX.Element)
  options: T
  /** The answer Escape gives, and the one the card starts on. */
  escapeKey?: keyof T
  fullscreen?: boolean
  /** Takes what is typed or pasted while the card is open: no letter ever answers it. */
  onType?: (text: string) => void
  onSelect: (option: keyof T) => void
}) {
  const theme = useTheme()
  const dimensions = useTerminalDimensions()
  const keys = Object.keys(props.options) as (keyof T)[]
  const first = props.escapeKey ?? keys[0]
  const [store, setStore] = createStore({
    selected: first as keyof T | undefined,
    expanded: false,
  })
  const narrow = createMemo(() => dimensions().width < 80)
  const shortcuts = Keymap.useShortcuts()
  const id = () => props.id ?? "session.permission"
  const group = () => props.group ?? "Permission"
  const dismiss = () => {
    if (store.expanded) {
      setStore("expanded", false)
      return
    }
    if (props.escapeKey) props.onSelect(props.escapeKey)
  }

  const guard = createAnswerGuard()
  const keymap = Keymap.use()
  const enabled = useInteractivity()
  const dialog = useDialog()
  const renderer = useRenderer()
  const active = () => enabled() && dialog.stack.length === 0 && !renderer.currentFocusedEditor
  onCleanup(
    keymap.intercept("key", ({ event }) => {
      if (!active()) return guard.restart()
      guard.key(event)
      if (guard.letsGo(event)) setStore("selected", first)
      const text = typedText(event)
      if (text !== undefined) props.onType?.(text)
    }),
  )
  usePaste((event) => {
    if (!active()) return
    guard.restart()
    setStore("selected", first)
    props.onType?.(stripAnsiSequences(decodePasteBytes(event.bytes)).replace(/\r\n?/g, "\n"))
  })
  const choose = (option: keyof T | undefined) => {
    if (guard.ready()) setStore("selected", () => option)
  }
  const answer = (option: keyof T) => {
    if (guard.open()) props.onSelect(option)
  }

  Keymap.createLayer(() => ({
    mode: "base",
    enabled: active,
    commands: [
      ...(props.escapeKey
        ? [{ id: "app.exit", title: "Reject permission", group: group(), bind: false as const, run: dismiss }]
        : []),
      ...(props.fullscreen
        ? [
            {
              id: "permission.prompt.fullscreen",
              title: "Toggle permission fullscreen",
              group: group(),
              bind: false as const,
              run: () => setStore("expanded", (value) => !value),
            },
          ]
        : []),
      ...(keys.length > 1
        ? [
            { bind: "left,right,up,down", title: "First option", group: group(), run: () => choose(first) },
            {
              bind: "tab",
              title: "Next option",
              group: group(),
              run: () => choose(walkAnswers(keys, store.selected, 1)),
            },
            {
              bind: "shift+tab",
              title: "Previous option",
              group: group(),
              run: () => choose(walkAnswers(keys, store.selected, -1)),
            },
          ]
        : []),
      {
        bind: "return",
        title: "Select option",
        group: group(),
        run: () => {
          if (guard.ready() && store.selected !== undefined) props.onSelect(store.selected)
        },
      },
      ...(props.escapeKey
        ? [
            {
              bind: "escape",
              title: "Reject permission",
              group: group(),
              run: () => {
                if (guard.ready()) dismiss()
              },
            },
          ]
        : []),
    ],
    bindings: [...(props.escapeKey ? ["app.exit"] : []), ...(props.fullscreen ? ["permission.prompt.fullscreen"] : [])],
  }))

  const hint = createMemo(() => (store.expanded ? "minimize" : "fullscreen"))

  const content = () => (
    <box
      id={id()}
      ref={SimulationSemantics.bind(() => ({
        instance: props.instance,
        role: "dialog",
        label: props.semanticLabel ?? props.title,
        expanded: store.expanded,
      }))}
      backgroundColor={theme.background.raised.base}
      {...(store.expanded
        ? { top: dimensions().height * -1 + 1, bottom: 1, left: 2, right: 2, position: "absolute" }
        : {
            top: 0,
            maxHeight: 15,
            bottom: 0,
            left: 0,
            right: 0,
            position: "relative",
          })}
    >
      <box gap={1} paddingLeft={1} paddingRight={3} paddingTop={1} paddingBottom={1} flexGrow={1}>
        <Show
          when={props.header}
          fallback={
            <box flexDirection="row" gap={1} paddingLeft={1} flexShrink={0}>
              <text fg={theme.text.feedback.warning.base}>{"△"}</text>
              <text fg={theme.text.base}>{props.title}</text>
            </box>
          }
        >
          <box paddingLeft={1} flexShrink={0}>
            {props.header}
          </box>
        </Show>
        {typeof props.body === "function" ? props.body(store.selected) : props.body}
      </box>
      <box
        flexDirection={narrow() ? "column" : "row"}
        flexShrink={0}
        gap={1}
        paddingTop={1}
        paddingLeft={2}
        paddingRight={3}
        paddingBottom={1}
        backgroundColor={theme.decrease(theme.background.raised.base)}
        justifyContent={narrow() ? "flex-start" : "space-between"}
        alignItems={narrow() ? "flex-start" : "center"}
      >
        <box
          id={`${id()}.actions`}
          ref={SimulationSemantics.bind(() => ({
            instance: props.instance,
            role: "listbox",
            label: props.choicesLabel ?? "Permission choices",
          }))}
          flexDirection="row"
          gap={1}
          flexShrink={0}
        >
          <For each={keys}>
            {(option) => (
              <box
                id={`${id()}.action.${String(option)}`}
                ref={SimulationSemantics.bind(() => ({
                  instance: props.instance,
                  role: "option",
                  label: props.options[option],
                  focused: option === store.selected,
                  selected: option === store.selected,
                  disabled: false,
                }))}
                paddingLeft={1}
                paddingRight={1}
                backgroundColor={
                  option === store.selected
                    ? theme.background.action.primary.focused
                    : theme.background.action.primary.base
                }
                onMouseUp={() => answer(option)}
              >
                <text
                  fg={option === store.selected ? theme.text.action.primary.focused : theme.text.action.primary.base}
                >
                  {props.options[option]}
                </text>
              </box>
            )}
          </For>
        </box>
        <box flexDirection="row" gap={2} flexShrink={0}>
          <Show when={props.fullscreen}>
            <text fg={theme.text.base}>
              {shortcuts.get("permission.prompt.fullscreen")} <span style={{ fg: theme.text.muted }}>{hint()}</span>
            </text>
          </Show>
          <Show when={keys.length > 1}>
            <text fg={theme.text.base}>
              tab <span style={{ fg: theme.text.muted }}>next answer</span>
            </text>
          </Show>
          <text fg={theme.text.base}>
            enter <span style={{ fg: theme.text.muted }}>confirm</span>
          </text>
        </box>
      </box>
    </box>
  )

  return (
    <Show when={!store.expanded} fallback={<Portal>{content()}</Portal>}>
      {content()}
    </Show>
  )
}
