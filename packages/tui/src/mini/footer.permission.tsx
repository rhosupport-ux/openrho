// Permission UI body for the direct-mode footer.
//
// Renders inside the footer when the reducer pushes a FooterView of type
// "permission". Uses a three-stage state machine (permission.shared.ts):
//
//   permission → shows the request with Allow once / Always / Reject buttons
//   always     → confirmation step before granting permanent access
//   reject     → text field for the rejection message
//
// Keyboard: arrows go to No, tab walks to the other answers, enter to confirm, esc to reject.
// The diff view (when available) uses the same diff component as scrollback
// tool snapshots.
/** @jsxImportSource @opentui/solid */
import {
  TextAttributes,
  decodePasteBytes,
  measureEditText,
  stripAnsiSequences,
  type ScrollBoxRenderable,
  type TextareaRenderable,
} from "@opentui/core"
import { useKeyboard, usePaste, useRenderer, useTerminalDimensions } from "@opentui/solid"
import { For, Match, Show, Switch, createEffect, createMemo, createSignal } from "solid-js"
import { ANSWER_KEYS, createAnswerGuard, typedText } from "../util/answer-guard"
import {
  createPermissionBodyState,
  permissionAlways,
  permissionAlwaysLines,
  permissionCancel,
  permissionEscape,
  permissionGuarded,
  permissionInfo,
  permissionLabel,
  permissionOptions,
  permissionReject,
  permissionRun,
  permissionShift,
  type PermissionOption,
} from "./permission.shared"
import { stringWidth } from "../util/string-width"
import { toolFiletype } from "./tool"
import { transparent, type RunBlockTheme, type RunFooterTheme } from "./theme"
import type { MiniPermissionRequest, PermissionReply } from "./types"
import { PatchDiff } from "../component/patch-diff"

function buttons(
  list: PermissionOption[],
  selected: PermissionOption | undefined,
  theme: RunFooterTheme,
  disabled: boolean,
  onSelect: (option: PermissionOption) => void,
  mono: boolean,
  guarded = false,
) {
  return (
    <box width="100%" flexDirection="row" flexWrap="wrap" columnGap={1} flexShrink={0}>
      <For each={list}>
        {(option) => (
          <box
            width={stringWidth(permissionLabel(option, guarded)) + 2}
            height={1}
            flexShrink={0}
            paddingLeft={1}
            paddingRight={1}
            backgroundColor={option === selected ? theme.actionFocusedBg : transparent}
            onMouseUp={() => {
              if (!disabled) onSelect(option)
            }}
          >
            <text
              wrapMode="none"
              fg={option === selected ? theme.actionFocusedText : theme.actionSecondaryText}
              attributes={option === selected && mono ? TextAttributes.INVERSE : undefined}
            >
              {permissionLabel(option, guarded)}
            </text>
          </box>
        )}
      </For>
    </box>
  )
}

/** @internal Exported to test managed textarea submission without permission navigation. */
export function RejectField(props: {
  theme: RunFooterTheme
  text: string
  disabled: boolean
  onChange: (text: string) => void
  onConfirm: () => void
  onCancel: () => void
}) {
  const renderer = useRenderer()
  let area: TextareaRenderable | undefined

  createEffect(() => {
    if (!area || area.isDestroyed) {
      return
    }

    if (area.plainText !== props.text) {
      area.setText(props.text)
      area.cursorOffset = measureEditText(props.text, { widthMethod: renderer.widthMethod })
    }

    queueMicrotask(() => {
      if (!area || area.isDestroyed || props.disabled) {
        return
      }
      area.focus()
    })
  })

  return (
    <textarea
      width="100%"
      minHeight={1}
      maxHeight={3}
      wrapMode="word"
      placeholder="Tell OpenRho what to do differently"
      placeholderColor={props.theme.muted}
      textColor={props.theme.formfieldText}
      focusedTextColor={props.theme.formfieldFocusedText}
      backgroundColor={props.theme.surface}
      focusedBackgroundColor={props.theme.formfieldFocusedBg}
      cursorColor={props.theme.formfieldFocusedText}
      focused={!props.disabled}
      onSubmit={props.onConfirm}
      onContentChange={() => {
        if (!area || area.isDestroyed) {
          return
        }
        props.onChange(area.plainText)
      }}
      onKeyDown={(event) => {
        if (event.name === "escape") {
          event.preventDefault()
          props.onCancel()
          return
        }
      }}
      ref={(item) => {
        area = item
      }}
    />
  )
}

export function RunPermissionBody(props: {
  request: MiniPermissionRequest
  directory?: () => string
  theme: RunFooterTheme
  block: RunBlockTheme
  onReply: (input: PermissionReply) => void | Promise<void>
  /** Takes what is typed or pasted while the card is open: no letter ever answers it. */
  onType?: (text: string) => void
  mono?: boolean
}) {
  const guard = createAnswerGuard()
  const dims = useTerminalDimensions()
  const [size, setSize] = createSignal(dims())
  const width = () => size().width
  const compact = () => width() < 56 || size().height < 12
  const [state, setState] = createSignal(createPermissionBodyState(props.request))
  const stage = createMemo(() => state().stage)
  const info = createMemo(() => permissionInfo(props.request, props.directory?.(), props.mono))
  const ft = createMemo(() => toolFiletype(info().file))
  let scroll: ScrollBoxRenderable | undefined
  const scrollbar = createMemo(() => ({
    visible: !props.mono,
    trackOptions: {
      backgroundColor: props.theme.surface,
      foregroundColor: props.theme.line,
    },
  }))
  const opts = createMemo(() =>
    permissionOptions(stage()).filter((option) => option !== "always" || permissionAlways(props.request)),
  )
  const busy = createMemo(() => state().submitting)
  const controlsWidth = () =>
    opts().reduce(
      (total, option) => total + stringWidth(permissionLabel(option, permissionGuarded(props.request))) + 3,
      -1,
    )
  const hint = () =>
    compact() && width() < 56
      ? "pgup/pgdn scroll"
      : `tab next answer  enter confirm  esc ${stage() === "always" ? "cancel" : "reject"}`
  const inlineControls = () => controlsWidth() + stringWidth(hint()) + 1 <= width() - (compact() ? 0 : 5)
  const title = createMemo(() => {
    if (stage() === "always") {
      return "Always allow"
    }

    if (stage() === "reject") {
      return width() < 24 ? "Reject" : "Reject permission"
    }

    return width() < 24 ? "Permission" : "Permission required"
  })

  createEffect(() => {
    const id = props.request.id
    if (state().requestID === id) {
      return
    }

    guard.restart()
    setState(createPermissionBodyState(props.request))
  })

  const shift = (dir: -1 | 1) => {
    setState((prev) => permissionShift(prev, dir, opts()))
  }

  createEffect(() => {
    stage()
    props.request.id
    if (scroll && !scroll.isDestroyed) scroll.scrollTo(0)
  })

  const submit = async (next: PermissionReply) => {
    setState((prev) => ({
      ...prev,
      submitting: true,
    }))

    try {
      await props.onReply(next)
    } catch {
      setState((prev) => ({
        ...prev,
        submitting: false,
      }))
    }
  }

  const run = (option: PermissionOption) => {
    const cur = state()
    const next = permissionRun(cur, props.request.id, option)
    if (next.state !== cur) {
      setState(next.state)
    }

    if (!next.reply) {
      return
    }

    void submit(next.reply)
  }

  const reject = () => {
    const next = permissionReject(state(), props.request.id)
    if (!next) {
      return
    }

    void submit(next)
  }

  const cancelReject = () => {
    setState((prev) => permissionCancel(prev))
  }

  const letGo = () =>
    setState((prev) =>
      prev.submitting ? prev : { ...prev, selected: prev.stage === "always" ? ("cancel" as const) : ("reject" as const) },
    )

  usePaste((event) => {
    if (state().stage === "reject") return
    guard.restart()
    letGo()
    props.onType?.(stripAnsiSequences(decodePasteBytes(event.bytes)).replace(/\r\n?/g, "\n"))
  })

  useKeyboard((event) => {
    const cur = state()
    if (cur.stage === "reject") {
      return
    }

    guard.key(event)
    if (guard.letsGo(event)) letGo()
    const text = typedText(event)
    if (text !== undefined) {
      props.onType?.(text)
      event.preventDefault()
      return
    }

    if (event.name === "pageup" || event.name === "pagedown") {
      scroll?.scrollBy(event.name === "pageup" ? -1 : 1, "viewport")
      event.preventDefault()
      return
    }

    if (cur.submitting) {
      if (["left", "right", "tab", "return", "escape"].includes(event.name)) {
        event.preventDefault()
      }
      return
    }

    if ([...ANSWER_KEYS, "escape"].includes(event.name) && !guard.ready()) {
      event.preventDefault()
      return
    }

    if (event.name === "tab") {
      shift(event.shift ? -1 : 1)
      event.preventDefault()
      return
    }

    if (["left", "right", "up", "down"].includes(event.name)) {
      letGo()
      event.preventDefault()
      return
    }

    if (event.name === "return") {
      const selected = state().selected
      if (selected) run(selected)
      event.preventDefault()
      return
    }

    if (event.name !== "escape") {
      return
    }

    setState((prev) => permissionEscape(prev))
    event.preventDefault()
  })

  return (
    <box
      width="100%"
      height="100%"
      minHeight={0}
      flexDirection="column"
      backgroundColor={props.theme.surface}
      onSizeChange={function () {
        setSize({ width: this.width, height: this.height })
      }}
    >
      <box
        paddingLeft={compact() ? 0 : 2}
        paddingRight={compact() ? 0 : 3}
        paddingTop={compact() ? 0 : 1}
        paddingBottom={compact() ? 0 : 1}
        gap={compact() ? 0 : 1}
        flexShrink={0}
      >
        <text height={1} fg={props.theme.text} wrapMode="none" truncate>
          <span style={{ fg: props.theme.permission }}>{props.mono ? "! " : "△ "}</span>
          {title()}
        </text>
        <Show when={!compact() && stage() === "reject"}>
          <text fg={props.theme.muted}>Tell OpenRho what to do differently</text>
        </Show>
      </box>

      <Show
        when={stage() !== "reject"}
        fallback={
          <box width="100%" flexGrow={1} minHeight={0} justifyContent="flex-end">
            <box
              backgroundColor={props.theme.line}
              flexDirection={width() >= 80 ? "row" : "column"}
              alignItems={width() >= 80 ? "center" : "stretch"}
              justifyContent="space-between"
              paddingLeft={compact() ? 0 : 2}
              paddingRight={compact() ? 0 : 3}
              paddingTop={compact() ? 0 : 1}
              paddingBottom={compact() ? 0 : 1}
              gap={compact() ? 0 : 1}
              flexShrink={0}
            >
              <box width={width() >= 80 ? undefined : "100%"} flexGrow={1} flexShrink={1} minWidth={0}>
                <RejectField
                  theme={props.theme}
                  text={state().message}
                  disabled={busy()}
                  onChange={(text) => {
                    setState((prev) => ({
                      ...prev,
                      message: text,
                    }))
                  }}
                  onConfirm={reject}
                  onCancel={cancelReject}
                />
              </box>
              <Show
                when={!busy()}
                fallback={
                  <text fg={props.theme.running} height={1} wrapMode="none" truncate flexShrink={0}>
                    {compact() ? "Waiting…" : "Waiting for permission event…"}
                  </text>
                }
              >
                <box flexDirection="row" flexWrap="wrap" columnGap={compact() ? 1 : 2} flexShrink={0}>
                  <text fg={props.theme.text} height={1} wrapMode="none" flexShrink={0}>
                    enter <span style={{ fg: props.theme.muted }}>{compact() ? "reject" : "confirm"}</span>
                  </text>
                  <text fg={props.theme.text} height={1} wrapMode="none" flexShrink={0}>
                    esc <span style={{ fg: props.theme.muted }}>{compact() ? "back" : "cancel"}</span>
                  </text>
                </box>
              </Show>
            </box>
          </box>
        }
      >
        <box
          width="100%"
          flexGrow={1}
          minHeight={0}
          paddingLeft={compact() ? 0 : 1}
          paddingRight={compact() ? 0 : 3}
          paddingBottom={compact() ? 0 : 1}
        >
          <scrollbox
            width="100%"
            flexGrow={1}
            minHeight={0}
            viewportOptions={{
              paddingLeft: compact() ? 0 : 1,
              paddingRight: props.mono ? 0 : 1,
            }}
            verticalScrollbarOptions={scrollbar()}
            ref={(item) => {
              scroll = item
            }}
          >
            <Switch>
              <Match when={stage() === "permission"}>
                <box width="100%" flexDirection="column" flexShrink={0} gap={compact() ? 0 : 1}>
                  <box width="100%" paddingLeft={compact() ? 0 : 1} flexShrink={0}>
                    <text width="100%" fg={props.theme.text} wrapMode="word" flexShrink={0}>
                      <span style={{ fg: props.theme.muted }}>{info().icon} </span>
                      {info().title}
                    </text>
                  </box>
                  <Show
                    when={info().diff}
                    fallback={
                      <Show
                        when={info().patch}
                        fallback={
                          <box width="100%" flexDirection="column" flexShrink={0} gap={compact() ? 0 : 1}>
                            <For each={info().lines}>
                              {(line) => (
                                <text width="100%" fg={props.theme.text} wrapMode="word" flexShrink={0}>
                                  {line}
                                </text>
                              )}
                            </For>
                          </box>
                        }
                      >
                        {(patch) => (
                          <Show
                            when={props.block.syntax}
                            fallback={
                              <text width="100%" fg={props.theme.muted} wrapMode="word" flexShrink={0}>
                                {patch()}
                              </text>
                            }
                          >
                            {(syntax) => (
                              <code
                                width="100%"
                                flexShrink={0}
                                wrapMode="word"
                                filetype="diff"
                                drawUnstyledText={false}
                                streaming={true}
                                syntaxStyle={syntax()}
                                content={patch()}
                                fg={props.theme.muted}
                              />
                            )}
                          </Show>
                        )}
                      </Show>
                    }
                  >
                    <Show
                      when={width() >= 40}
                      fallback={
                        <text width="100%" fg={props.theme.text} wrapMode="word" flexShrink={0}>
                          {info().diff}
                        </text>
                      }
                    >
                      <PatchDiff
                        diff={info().diff!}
                        hunkFg={props.block.diffLineNumber}
                        view="unified"
                        filetype={ft()}
                        syntaxStyle={props.block.syntax}
                        showLineNumbers={true}
                        width="100%"
                        flexShrink={0}
                        wrapMode="word"
                        fg={props.theme.text}
                        addedBg={props.block.diffAddedBg}
                        removedBg={props.block.diffRemovedBg}
                        contextBg={props.block.diffContextBg}
                        addedSignColor={props.block.diffHighlightAdded}
                        removedSignColor={props.block.diffHighlightRemoved}
                        lineNumberFg={props.block.diffLineNumber}
                        lineNumberBg={props.block.diffContextBg}
                        addedLineNumberBg={props.block.diffAddedLineNumberBg}
                        removedLineNumberBg={props.block.diffRemovedLineNumberBg}
                      />
                    </Show>
                  </Show>
                  <Show when={!info().diff && !info().patch && info().lines.length === 0}>
                    <text width="100%" fg={props.theme.muted} flexShrink={0}>
                      No diff provided
                    </text>
                  </Show>
                </box>
              </Match>
              <Match when={true}>
                <box width="100%" flexDirection="column" flexShrink={0} gap={compact() ? 0 : 1}>
                  <For each={permissionAlwaysLines(props.request)}>
                    {(line) => (
                      <text width="100%" fg={props.theme.text} wrapMode="word" flexShrink={0}>
                        {line}
                      </text>
                    )}
                  </For>
                </box>
              </Match>
            </Switch>
          </scrollbox>
        </box>

        <box
          width="100%"
          flexDirection={inlineControls() ? "row" : "column"}
          justifyContent="space-between"
          gap={compact() ? 0 : 1}
          paddingLeft={compact() ? 0 : 2}
          paddingRight={compact() ? 0 : 3}
          paddingTop={compact() ? 0 : 1}
          paddingBottom={compact() ? 0 : 1}
          flexShrink={0}
          backgroundColor={props.theme.pane}
        >
          <box width={inlineControls() ? controlsWidth() : "100%"} flexShrink={0}>
            {buttons(
              opts(),
              state().selected,
              props.theme,
              busy(),
              (option) => {
                if (guard.open()) run(option)
              },
              props.mono ?? false,
              permissionGuarded(props.request),
            )}
          </box>
          <Show
            when={!busy()}
            fallback={
              <text fg={props.theme.running} height={1} wrapMode="none" truncate flexShrink={0}>
                {compact() ? "Waiting…" : "Waiting for permission event…"}
              </text>
            }
          >
            <text fg={props.theme.text} height={1} wrapMode="none" flexShrink={0}>
              <Show
                when={compact() && width() < 56}
                fallback={
                  <>
                    tab<span style={{ fg: props.theme.muted }}>{" next answer  "}</span>
                    enter<span style={{ fg: props.theme.muted }}>{" confirm  "}</span>
                    esc<span style={{ fg: props.theme.muted }}> {stage() === "always" ? "cancel" : "reject"}</span>
                  </>
                }
              >
                pgup/pgdn<span style={{ fg: props.theme.muted }}> scroll</span>
              </Show>
            </text>
          </Show>
        </box>
      </Show>
    </box>
  )
}
