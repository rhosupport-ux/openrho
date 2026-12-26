import { createEffect, createMemo, createResource, createSignal, Match, onCleanup, Show, Switch } from "solid-js"
import { createSettingsPages } from "@/runtime/plugin/settings-pages"
import { arrived } from "../arrived"
import { onAccountChange, SignInButton } from "../account"
import { Button } from "../kit"
import { phoneWay } from "../panel-model"
import { useRhobear } from "../shared"
import { useT } from "../use-t"

/** The page a phone is paired on by an own address is the pairing plugin's; its settings stay in Settings. */
const PAIRING = "pairing"

const LOOK_MS = 2_000

/** After this long the card says that our server is the one that does not answer. As long as the CLI waits. */
const SLOW_MS = 30_000

/**
 * The first way in: the person's RHOBEAR account. No code: the phone signs in with the same account and this computer
 * is in its list. Nothing is switched on before the press, and the card says who carries it.
 */
export function PairAccount(props: { other: (way: "tailscale" | "address") => void }) {
  const t = useT()
  const rhobear = useRhobear()
  const pages = createSettingsPages()
  const own = () => pages.pages().some((item) => item.value.id === PAIRING)
  const [failed, setFailed] = createSignal(false)
  const [busy, setBusy] = createSignal(false)

  const [remote, actions] = createResource(() =>
    rhobear.remote.get().then(
      (read) => {
        setFailed(false)

        return read
      },
      () => {
        setFailed(true)

        return undefined
      },
    ),
  )

  // For a person who comes here before the card on the start page told them. Seen here once is told.
  const [old] = createResource(() => rhobear.remote.old.get().catch(() => ({ gone: false })))
  createEffect(() => arrived(old)?.gone && void rhobear.remote.old.told().catch(() => undefined))

  onAccountChange(() => void actions.refetch())
  const way = createMemo(() => phoneWay(remote.latest, failed()))

  // Our server knows this computer a moment after the yes. A sign-in that failed to read is tried again by the press.
  // One look at a time: a newer one drops the answer of the one before, and a slow line would never get through.
  const clock = setInterval(() => way() === "connecting" && !remote.loading && void actions.refetch(), LOOK_MS)
  onCleanup(() => clearInterval(clock))

  const [slow, setSlow] = createSignal(false)

  createEffect(() => {
    setSlow(false)

    if (way() !== "connecting") return
    const timer = setTimeout(() => setSlow(true), SLOW_MS)
    onCleanup(() => clearTimeout(timer))
  })

  const letIn = async () => {
    setBusy(true)
    await rhobear.remote.update({ enabled: true }).then(actions.mutate, () => setFailed(true))
    setBusy(false)
  }

  return (
    <>
      <div class="or-pair-code">
        <div class="or-pair-instead" role="status">
          <Show when={arrived(old)?.gone}>
            <p>{t("openrho.reach.old")}</p>
          </Show>
          <Switch>
            <Match when={way() === "signed-out"}>
              <b>{t("openrho.pair.signedOut")}</b>
              <p>{t("openrho.pair.server")}</p>
              <SignInButton class="rb-btn rb-primary" label={t("openrho.pair.signIn")} />
            </Match>
            <Match when={way() === "ask"}>
              <b>{t("openrho.pair.ask")}</b>
              <p>{t("openrho.pair.server")}</p>
              <Show when={failed()}>
                <p class="or-bad" role="alert">
                  {t("openrho.pair.failed")}
                </p>
              </Show>
              <Button kind="primary" disabled={busy()} onClick={() => void letIn()}>
                {t("openrho.pair.yes")}
              </Button>
            </Match>
            <Match when={way() === "ready"}>
              <b>{t("openrho.pair.ready")}</b>
              <p>{t("openrho.pair.ready.as", { name: remote.latest?.machine?.name ?? "" })}</p>
              <p>{t("openrho.pair.server")}</p>
            </Match>
            <Match when={way() === "failed"}>
              <b>{t("openrho.pair.failed")}</b>
              <Button kind="primary" onClick={() => void actions.refetch()}>
                {t("openrho.pair.again")}
              </Button>
            </Match>
            <Match when={true}>
              <b>{t(slow() ? "openrho.pair.slow" : "openrho.pair.connecting")}</b>
            </Match>
          </Switch>
        </div>
      </div>
      {/* The person's own ways are the desktop app's: a browser has no way to set them up. */}
      <Show when={own()}>
        <div class="or-pair-acts">
          <div class="or-pair-other">
            <button type="button" class="rb-btn rb-plain rb-small rb-link" onClick={() => props.other("tailscale")}>
              {t("openrho.pair.tailscale")}
            </button>
            <button type="button" class="rb-btn rb-plain rb-small rb-link" onClick={() => props.other("address")}>
              {t("openrho.pair.address")}
            </button>
          </div>
        </div>
      </Show>
    </>
  )
}
