import { createSignal, For, Match, Show, Switch } from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"
import { Progress } from "@openrho/ui/progress"
import { formatServerError } from "@/runtime/server/errors"
import { Button } from "../kit"
import { shortDate } from "../panel-model"
import { useT } from "../use-t"
import { names } from "./words"
import { busyKey, percent, placeOf, toLookAt, waits, type Moved } from "./model"
import type { Moves } from "./use"
import "./keep.css"

/**
 * Where a chat that moved stands now, and what can be pressed: in its sheet, in place of the message box, and on its
 * card; `inIt` when that card is seen in the chat on the server itself.
 */
export function Standing(props: { moved: Moved; moves: Moves; inIt?: boolean; onOpen?: () => void }) {
  const t = useT()
  const language = useLanguage()
  const [pressed, setPressed] = createSignal(false)
  const [sure, setSure] = createSignal(false)
  const [problem, setProblem] = createSignal<string>()
  const place = () => placeOf(props.moved)
  const name = () => props.moved.machine.name
  const done = () => percent(props.moved.bytes)
  const copied = () =>
    props.moved.copied && shortDate(new Date(props.moved.copied).toISOString(), language.intl(), true)

  const press = async (what: "go" | "back" | "giveUp" | "runHere") => {
    if (pressed()) return
    setPressed(true)
    setProblem(undefined)
    setSure(false)
    const { sessionID, machine } = props.moved
    await props.moves
      .press((keep) => (what === "go" ? keep.go({ sessionID, machine }) : keep[what]({ sessionID })))
      .catch((error) => setProblem(formatServerError(error, language.t)))
    setPressed(false)
  }

  const title = () =>
    place() === "here" && toLookAt(props.moved.brought)
      ? t("openrho.keep.brought.title", { name: name() })
      : t(`openrho.keep.${place()}`, { name: name() })

  return (
    <div class="openrho-keep-standing" data-place={place()}>
      <div role="status">
        <b>{title()}</b>
        <Switch>
          <Match when={props.moved.busy?.length}>
            <p>
              {t("openrho.keep.waits", {
                what: props.moved
                  .busy!.map((item) => t(busyKey(item)))
                  .filter((item, index, all) => all.indexOf(item) === index)
                  .join(", "),
              })}
            </p>
          </Match>
          <Match when={place() === "there"}>
            <p>{t(props.inIt ? "openrho.keep.there.inIt" : "openrho.keep.there.text")}</p>
            <Show when={copied()}>{(at) => <p>{t("openrho.keep.copied", { time: at() })}</p>}</Show>
          </Match>
          <Match when={place() === "nobody"}>
            <p>
              {t(props.moved.stopped ? "openrho.keep.nobody.stopped" : "openrho.keep.nobody.text", { name: name() })}
            </p>
          </Match>
          <Match when={place() === "going"}>
            <p>{t("openrho.keep.going.text")}</p>
          </Match>
          <Match when={place() === "coming"}>
            <p>{t("openrho.keep.coming.text")}</p>
          </Match>
          <Match when={place() === "here" && props.moved.brought}>
            {(brought) => <Brought brought={brought()} server={name()} />}
          </Match>
        </Switch>
      </div>
      <Show when={(place() === "going" || place() === "coming") && done() !== undefined}>
        <Progress value={done()} hideLabel>
          {t("openrho.keep.progress")}
        </Progress>
      </Show>
      <Show when={props.moved.error}>{(error) => <p class="or-bad">{error()}</p>}</Show>
      <Show when={problem()}>
        {(text) => (
          <p class="or-bad" role="alert">
            {text()}
          </p>
        )}
      </Show>
      <Show
        when={!sure()}
        fallback={
          <div class="openrho-keep-sure">
            <p>
              {t(props.moved.stopped ? "openrho.keep.runHere.stopped" : "openrho.keep.runHere.gone", { name: name() })}{" "}
              {copied() ? t("openrho.keep.runHere.copied", { time: copied()! }) : t("openrho.keep.runHere.none")}{" "}
              {t("openrho.keep.runHere.both")}
            </p>
            <div class="or-row">
              <Button onClick={() => setSure(false)}>{language.t("common.cancel")}</Button>
              <Button kind="danger" busy={pressed()} onClick={() => void press("runHere")}>
                {t("openrho.keep.runHere")}
              </Button>
            </div>
          </div>
        }
      >
        <div class="or-row">
          <Show when={place() === "there"}>
            <Show when={!props.inIt && props.moves.reachable(props.moved)}>
              <Button
                kind="primary"
                onClick={() => {
                  props.onOpen?.()
                  props.moves.open(props.moved)
                }}
              >
                {t("openrho.keep.open")}
              </Button>
            </Show>
            <Button busy={pressed()} onClick={() => void press("back")}>
              {t("openrho.keep.back")}
            </Button>
          </Show>
          <Show when={place() === "nobody"}>
            <Button
              kind="primary"
              busy={pressed()}
              onClick={() => void press(props.moved.step === "returning" ? "back" : "go")}
            >
              {t("openrho.keep.again")}
            </Button>
          </Show>
          <Show when={place() === "going"}>
            <Button busy={pressed()} onClick={() => void press("giveUp")}>
              {t("openrho.keep.stop")}
            </Button>
          </Show>
          <Show when={place() === "coming" && waits(props.moved)}>
            <Button busy={pressed()} onClick={() => void press("giveUp")}>
              {t("openrho.keep.stay")}
            </Button>
          </Show>
          {/* Only once the server did not answer or refused: while it does, Bring It Back loses nothing. */}
          <Show when={place() === "nobody" || (props.moved.step === "there" && props.moved.error)}>
            <Button kind="plain" onClick={() => setSure(true)}>
              {t(props.moved.stopped ? "openrho.keep.runHere.other" : "openrho.keep.runHere.ask")}
            </Button>
          </Show>
        </div>
      </Show>
    </div>
  )
}

/** What the person has to look at after the way back; nothing when everything simply came. */
function Brought(props: { brought: NonNullable<Moved["brought"]>; server: string }) {
  const t = useT()
  const lines = () =>
    [
      ["paused", props.brought.paused],
      ["removed", props.brought.removed],
      ["branches", props.brought.branches],
      ["stayed", props.brought.stayed],
      ["refused", [...props.brought.refused, ...props.brought.unfit]],
    ] as const

  return (
    <>
      <Show when={props.brought.lost}>
        {(why) => <p>{t("openrho.keep.brought.lost", { name: props.server, why: why() })}</p>}
      </Show>
      <Show when={props.brought.beside.length}>
        <p>{t("openrho.keep.brought.beside", { name: props.server })}</p>
        <ul>
          <For each={props.brought.beside}>
            {(file) => <li>{t("openrho.keep.brought.file", { path: file.path, as: file.as })}</li>}
          </For>
        </ul>
      </Show>
      <Show when={props.brought.branch}>
        {(branch) => <p>{t("openrho.keep.brought.branch", { branch: branch() })}</p>}
      </Show>
      <For each={lines().filter(([, all]) => all.length)}>
        {([what, all]) => <p>{t(`openrho.keep.brought.${what}`, { names: names(all, t), name: props.server })}</p>}
      </For>
      <Show when={props.brought.kept}>{(path) => <p>{t("openrho.keep.brought.kept", { path: path() })}</p>}</Show>
    </>
  )
}
