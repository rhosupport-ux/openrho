import { Button } from "@openrho/ui/button"
import { Dialog, DialogBody, DialogFooter, DialogHeader, DialogTitleGroup } from "@openrho/ui/dialog"
import { useDialog } from "@openrho/ui/context/dialog"
import { createSignal, Show } from "solid-js"
import { formatServerError } from "@/runtime/server/errors"
import { useLanguage } from "@/runtime/i18n/language"
import { showToast } from "@/shell/notifications/toast"
import { useT } from "@/openrho/use-t"
import { goOnIn, type GoOnApi } from "./flow"
import { transition, type State } from "./machine"
import { shouldAsk, type GoOnProgram } from "./model"
import { rememberProgram, saidPrograms } from "./said"

export type GoOnStartInput = {
  program: GoOnProgram
  sessionID: string
  cwd: string
  api: GoOnApi
}

/** Starts a chat in another program, after the one sentence about that program's own rules the first time. */
export function useGoOnStart() {
  const dialog = useDialog()
  const language = useLanguage()
  const t = useT()

  const tell = (input: GoOnStartInput, clipboard: boolean) =>
    showToast({
      title: t("openrho.goOn.said", { name: input.program.name }),
      description: clipboard ? t("openrho.goOn.clipboard", { name: input.program.name }) : undefined,
    })

  const run = async (input: GoOnStartInput) => {
    const result = await goOnIn(input.api, {
      sessionID: input.sessionID,
      cwd: input.cwd,
      program: input.program,
    })

    if (!result.ok) {
      showToast({
        variant: "error",
        title: t("openrho.goOn.failed", { name: input.program.name }),
        description: formatServerError(result.error, language.t),
      })

      return
    }

    tell(input, result.clipboard)
  }

  return (input: GoOnStartInput) => {
    if (!shouldAsk(input.program.id, saidPrograms())) {
      void run(input)

      return
    }

    const id = "openrho-go-on-" + input.program.id

    void dialog.show(
      () => (
        <GoOnFirstStart
          input={input}
          onDone={(clipboard) => {
            dialog.close(id)
            tell(input, clipboard)
          }}
        />
      ),
      undefined,
      id,
    )
  }
}

function GoOnFirstStart(props: { input: GoOnStartInput; onDone: (clipboard: boolean) => void }) {
  const t = useT()
  const language = useLanguage()
  const [state, setState] = createSignal<State>({ type: "asking", program: props.input.program })
  const program = () => props.input.program
  const working = () => state().type === "working"

  const failure = () => {
    const value = state()

    return value.type === "failed" ? value : undefined
  }

  const start = async () => {
    if (working()) return

    rememberProgram(program().id)
    setState(transition(state(), { type: "confirm" }))

    const result = await goOnIn(props.input.api, {
      sessionID: props.input.sessionID,
      cwd: props.input.cwd,
      program: program(),
      onWrote: () => setState(transition(state(), { type: "wrote" })),
    })

    if (!result.ok) {
      setState(transition(state(), { type: "failed", message: formatServerError(result.error, language.t) }))

      return
    }

    setState(transition(state(), { type: "started", clipboard: result.clipboard }))
    props.onDone(result.clipboard)
  }

  return (
    <Dialog fit>
      <DialogHeader closeLabel={language.t("common.close")}>
        <DialogTitleGroup title={t("openrho.goOn.command", { name: program().name })} />
      </DialogHeader>
      <DialogBody class="px-4 pb-2">
        <p>{t("openrho.goOn.rules", { name: program().name })}</p>
        <Show when={failure()}>
          {(value) => (
            <p role="alert" class="rb-note">
              {value().message}
            </p>
          )}
        </Show>
      </DialogBody>
      <DialogFooter>
        <Button variant={working() ? "loading" : "contrast"} disabled={working()} onClick={() => void start()}>
          {t(working() ? "openrho.goOn.trying" : "openrho.goOn.go")}
        </Button>
      </DialogFooter>
    </Dialog>
  )
}
