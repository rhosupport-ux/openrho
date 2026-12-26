import { createEffect, createMemo, createSignal, Show, type JSX } from "solid-js"
import { SessionElicitationDock } from "@/session/requests/session-elicitation-dock"
import { SessionSecretDock } from "@/session/requests/session-secret-dock"
import { GuardCard } from "@/openrho/guard/card"
import { ConnectorSignIn, connectorOf } from "@/openrho/guard/connector-sign-in"
import { SessionQuestionDock } from "@/session/requests/session-question-dock"
import { SessionSignInDock } from "@/session/requests/session-signin-dock"
import { SessionWebSearchDock } from "@/session/requests/session-websearch-dock"
import { useCommand } from "@/shell/commands/command"
import type { SessionComposerRegionController } from "./session-composer-region-controller"
import { ComposerMorph, Grow } from "./spring-height"

type SessionComposerRegionState = Pick<
  SessionComposerRegionController["state"],
  | "questionRequest"
  | "secretRequest"
  | "elicitationRequest"
  | "websearch"
  | "signInRequest"
  | "permissionRequest"
  | "permissionResponding"
  | "decide"
  | "blocked"
>

export type SessionComposerRegionViewController = Pick<
  SessionComposerRegionController,
  "centered" | "onResponseSubmit" | "setDockRef" | "child" | "showComposer"
> &
  Partial<Pick<SessionComposerRegionController, "computer">> & { state: SessionComposerRegionState }

export function SessionComposerRegion(props: {
  controller: SessionComposerRegionViewController
  above?: JSX.Element
  composer: JSX.Element
  subagent: JSX.Element
}) {
  const controller = props.controller
  const commands = useCommand()

  const face = createMemo(() => {
    const websearch = controller.state.websearch.request()
    const signin = controller.state.signInRequest()
    const question = controller.state.questionRequest()
    const secret = controller.state.secretRequest()
    const elicitation = controller.state.elicitationRequest()
    const permission = controller.state.permissionRequest()
    const composer = controller.showComposer() && !controller.child() && !controller.state.blocked()

    return { key: composer ? "composer" : "docks", websearch, signin, question, secret, elicitation, permission, composer }
  })

  // The list of models hangs on the message box, which is away while a card asks: it opens once the box is back.
  const [wantsModel, setWantsModel] = createSignal(false)

  createEffect(() => {
    if (!wantsModel() || !face().composer) return

    setWantsModel(false)
    queueMicrotask(() => commands.trigger("model.choose"))
  })

  return (
    <div
      ref={controller.setDockRef}
      data-component="session-composer-dock"
      data-focus-scope
      class="w-full shrink-0 flex flex-col justify-center items-center pb-3 pointer-events-none"
    >
      {/* Only the docks and composer take the pointer; the gaps beside them belong to the timeline underneath. */}
      <div
        classList={{
          "w-full px-session *:pointer-events-auto": true,
          "md:max-w-session md:mx-auto": controller.centered(),
        }}
      >
        <div class="relative z-[70] flex flex-col">
          {props.above}
          <ComposerMorph face={face()} instant={(face) => !!face.question}>
            {(current) => (
              <div class="flex flex-col">
                <Grow when={current().websearch} fade card class={controller.child() ? "mb-2" : undefined}>
                  <SessionWebSearchDock model={controller.state.websearch} onSubmit={controller.onResponseSubmit} />
                </Grow>
                <Grow when={current().signin} fade card class={controller.child() ? "mb-2" : undefined}>
                  {(request) => <SessionSignInDock request={request} />}
                </Grow>
                <Grow when={current().question} instant fade card class={controller.child() ? "mb-2" : undefined}>
                  {(request) => <SessionQuestionDock request={request} onSubmit={controller.onResponseSubmit} />}
                </Grow>

                <Grow when={current().secret} fade card class={controller.child() ? "mb-2" : undefined}>
                  {(request) => <SessionSecretDock request={request} onSubmit={controller.onResponseSubmit} />}
                </Grow>

                <Grow when={current().elicitation} fade card class={controller.child() ? "mb-2" : undefined}>
                  {(request) => (
                    <Show
                      when={connectorOf(request)}
                      fallback={<SessionElicitationDock request={request} onSubmit={controller.onResponseSubmit} />}
                    >
                      {(name) => (
                        <ConnectorSignIn request={request} name={name()} onSubmit={controller.onResponseSubmit} />
                      )}
                    </Show>
                  )}
                </Grow>

                <Grow when={current().permission} fade card class={controller.child() ? "mb-2" : undefined}>
                  {(request) => (
                    <GuardCard
                      request={request}
                      computer={controller.computer?.()}
                      responding={controller.state.permissionResponding()}
                      onReply={(answer) => {
                        setWantsModel(false)
                        controller.onResponseSubmit()
                        controller.state.decide(answer)
                      }}
                      onChooseModel={() => setWantsModel(true)}
                    />
                  )}
                </Grow>

                <Show when={current().composer}>
                  <div
                    classList={{
                      "relative z-[70]": true,
                    }}
                  >
                    {props.composer}
                  </div>
                </Show>
              </div>
            )}
          </ComposerMorph>
          <Show when={controller.showComposer() && controller.child()}>{props.subagent}</Show>
        </div>
      </div>
    </div>
  )
}
