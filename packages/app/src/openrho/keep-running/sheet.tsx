import { Dialog, DialogBody, DialogFooter, DialogHeader, DialogTitleGroup } from "@openrho/ui/dialog"
import { useDialog } from "@openrho/ui/context/dialog"
import { Checkbox } from "@openrho/ui/checkbox"
import { createResource, createSignal, For, Match, Show, Switch } from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"
import { ServerProvider } from "@/runtime/server/current"
import { formatServerError } from "@/runtime/server/errors"
import { useServers } from "@/runtime/server/registry"
import { arrived } from "../arrived"
import { goTo } from "../go"
import { Button, Choose, Failed, Loading } from "../kit"
import { SignedOut } from "../shared"
import { useT } from "../use-t"
import { forgetWish, placeOf, toLookAt, wish, type KeepServer } from "./model"
import { Standing } from "./standing"
import { useMoves } from "./use"
import { bytesWords, names, paidWords } from "./words"
import "./keep.css"

const SHEET = "openrho-keep-running"

/** Opens the sheet of one chat: what comes along and where to, or, once it moved, where it is and the way back. */
export function useKeepSheet() {
  const dialog = useDialog()
  const servers = useServers()

  // The left bar belongs to no computer, and what the sheet opens, as the sign-in, asks for one: this one.
  return (chat: { sessionID: string; title: string }) =>
    void dialog.show(
      () => (
        <Show when={servers.list.find((conn) => servers.current(conn))}>
          {(conn) => (
            <ServerProvider conn={conn()}>
              <KeepSheet {...chat} close={() => dialog.close(SHEET)} />
            </ServerProvider>
          )}
        </Show>
      ),
      undefined,
      SHEET,
    )
}

function KeepSheet(props: { sessionID: string; title: string; close: () => void }) {
  const t = useT()
  const language = useLanguage()
  const moves = useMoves()
  const moved = () => moves.of(props.sessionID)

  return (
    <Dialog fit>
      <DialogHeader closeLabel={language.t("common.close")}>
        <DialogTitleGroup title={t("openrho.keep.title")} description={props.title} />
      </DialogHeader>
      <Show
        when={placeOf(moved()) === "here"}
        fallback={
          <DialogBody class="rb-app openrho-keep">
            <Show when={moved()}>{(now) => <Standing moved={now()} moves={moves} onOpen={props.close} />}</Show>
          </DialogBody>
        }
      >
        <Before sessionID={props.sessionID} moves={moves} close={props.close} />
      </Show>
    </Dialog>
  )
}

/** Before the first press: nothing is sent or held until the person says so. */
function Before(props: { sessionID: string; moves: ReturnType<typeof useMoves>; close: () => void }) {
  const t = useT()
  const language = useLanguage()
  const [servers, serversActions] = createResource(async () => props.moves.api()!.servers())
  const [looked, lookedActions] = createResource(async () => props.moves.api()!.look({ sessionID: props.sessionID }))
  const [picked, setPicked] = createSignal<string>()
  const [keys, setKeys] = createSignal<ReadonlySet<string>>(new Set())
  const [busy, setBusy] = createSignal(false)
  const [problem, setProblem] = createSignal<string>()
  const all = () => arrived(servers) ?? []
  const ready = () => all().filter((server) => server.state === "ready")
  const server = (): KeepServer | undefined => ready().find((item) => item.id === picked()) ?? ready()[0]
  const locale = () => language.intl()

  const go = ({ id, name }: KeepServer) => ({ sessionID: props.sessionID, machine: { id, name } })

  const start = async () => {
    const machine = server()

    if (!machine || busy()) return
    setBusy(true)
    setProblem(undefined)
    await props.moves
      .press((keep) => (keys().size ? keep.goWithKeys({ ...go(machine), keys: [...keys()] }) : keep.go(go(machine))))
      .then(forgetWish, (error) => setProblem(formatServerError(error, language.t)))
    setBusy(false)
  }

  const shop = () => {
    // Asked about again as soon as there is a server for it.
    wish(props.sessionID)
    props.close()
    goTo("always-on")
  }

  return (
    <>
      <DialogBody class="rb-app openrho-keep">
        <Show when={props.moves.of(props.sessionID)}>
          {(moved) => (
            <Show when={toLookAt(moved().brought) || moved().error}>
              <div class="rb-card rb-pad">
                <Standing moved={moved()} moves={props.moves} />
              </div>
            </Show>
          )}
        </Show>
        <p>{t("openrho.keep.what")}</p>
        <Switch>
          <Match when={servers.error}>
            <Failed text={t("openrho.keep.servers.failed")} onRetry={() => void serversActions.refetch()} />
          </Match>
          <Match when={servers.state === "ready" && servers.latest === null}>
            <SignedOut text={t("openrho.keep.signedOut")} />
          </Match>
          <Match when={arrived(servers) && !ready().length}>
            <div class="rb-card rb-pad openrho-keep-none">
              <b>{t(all().length ? "openrho.keep.none.ready" : "openrho.keep.none")}</b>
              <Show when={all().length} fallback={<p>{t("openrho.keep.none.text")}</p>}>
                <For each={all()}>{(item) => <p>{t(`openrho.keep.server.${item.state}`, { name: item.name })}</p>}</For>
              </Show>
            </div>
          </Match>
          <Match when={server()}>
            {(now) => (
              <div class="openrho-keep-where">
                <Show when={ready().length > 1} fallback={<b>{now().name}</b>}>
                  <Choose
                    label={t("openrho.keep.where")}
                    value={now().id}
                    options={ready().map((item) => ({ value: item.id, label: item.name }))}
                    onChange={setPicked}
                  />
                </Show>
                <Show when={paidWords(now(), t, locale())}>{(words) => <small>{words()}</small>}</Show>
              </div>
            )}
          </Match>
          <Match when={true}>
            <Loading rows={1} />
          </Match>
        </Switch>
        <Switch>
          <Match when={looked.error}>
            <Failed text={formatServerError(looked.error, language.t)} onRetry={() => void lookedActions.refetch()} />
          </Match>
          <Match when={arrived(looked)}>
            {(look) => (
              <>
                <section>
                  <h3>{t("openrho.keep.along")}</h3>
                  <ul>
                    <li>
                      {look().helpers
                        ? t.count("openrho.keep.along.helpers", look().helpers)
                        : t("openrho.keep.along.chat")}
                    </li>
                    <li>
                      {t.count("openrho.keep.along.files", look().files, {
                        size: bytesWords(look().bytes, locale()),
                      })}
                    </li>
                    <For each={look().timers}>
                      {(timer) => <li>{t("openrho.keep.along.timer", { name: timer.name })}</li>}
                    </For>
                  </ul>
                </section>
                <section>
                  <h3>{t("openrho.keep.stays")}</h3>
                  <ul>
                    <li>{t("openrho.keep.stays.yes")}</li>
                    <li>{t("openrho.keep.stays.history")}</li>
                    <Show when={look().left.length}>
                      <li>
                        {t.count("openrho.keep.stays.left", look().left.length, {
                          names: names(
                            look().left.map((item) => item.path),
                            t,
                          ),
                        })}
                      </li>
                    </Show>
                    <Show when={look().timers.some((timer) => timer.command)}>
                      <li>{t("openrho.keep.stays.command")}</li>
                    </Show>
                  </ul>
                </section>
                <Show when={look().keys.length}>
                  <section class="openrho-keep-keys">
                    <h3>{t("openrho.keep.keys")}</h3>
                    <p>{t("openrho.keep.keys.text")}</p>
                    <For each={look().keys}>
                      {(file) => (
                        <Checkbox
                          checked={keys().has(file)}
                          onChange={(on) =>
                            setKeys((now) => new Set(on ? [...now, file] : [...now].filter((item) => item !== file)))
                          }
                        >
                          {file}
                        </Checkbox>
                      )}
                    </For>
                  </section>
                </Show>
              </>
            )}
          </Match>
          <Match when={true}>
            <Loading rows={3} />
          </Match>
        </Switch>
        <Show when={problem()}>
          {(text) => (
            <p class="or-bad" role="alert">
              {text()}
            </p>
          )}
        </Show>
      </DialogBody>
      <DialogFooter>
        <Show
          when={server()}
          fallback={
            <Show when={arrived(servers) && !ready().length}>
              <Button kind="primary" onClick={shop}>
                {t(all().length ? "openrho.keep.see" : "openrho.keep.get")}
              </Button>
            </Show>
          }
        >
          {(now) => (
            <Button kind="primary" busy={busy()} disabled={busy() || !arrived(looked)} onClick={() => void start()}>
              {t("openrho.keep.go", { name: now().name })}
            </Button>
          )}
        </Show>
      </DialogFooter>
    </>
  )
}
