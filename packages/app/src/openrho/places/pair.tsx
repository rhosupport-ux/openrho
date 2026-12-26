import { createEffect, createResource, createSignal, on, onCleanup, Show } from "solid-js"
import { PluginSettingsPage } from "@/runtime/plugin/settings-page-view"
import { useServerSDK } from "@/runtime/server/client"
import { Button, Glyph } from "../kit"
import { ConnectedMark } from "../moment"
import { Pool, type PoolHandle } from "../pool"
import { useT } from "../use-t"
import { PairAccount } from "./pair-account"

const LOOK_MS = 1_500

/**
 * The pool with our orb, and beside it the way through the RHOBEAR account, or the code of one of the person's own ways;
 * back leads from those to the account again. When the phone is in, a ring runs from the code across the
 * water.
 */
export function PairPlace(props: { back: () => void; onDone?: () => void }) {
  const t = useT()
  const sdk = useServerSDK()
  const [paired, actions] = createResource(() => sdk.api.server.paired().catch(() => undefined))
  const [name, setName] = createSignal<string>()
  const [own, setOwn] = createSignal<"tailscale" | "address">()
  const clock = setInterval(() => name() || paired.loading || void actions.refetch(), LOOK_MS)
  onCleanup(() => clearInterval(clock))
  let pool: PoolHandle | undefined
  let place!: HTMLDivElement
  let known: Set<string> | undefined

  // The phone that was not there when the page opened is the one that scanned the code.
  createEffect(
    on(
      () => paired.latest?.devices,
      (devices) => {
        if (!devices) return
        const fresh = known && devices.find((device) => !known!.has(device.id))
        known = new Set(devices.map((device) => device.id))

        if (!fresh || name()) return
        const code = place.querySelector(".or-pair-code")?.getBoundingClientRect()

        if (code) pool?.ring(code.left + code.width / 2, code.top + code.height / 2)
        setName(fresh.name)
      },
    ),
  )

  return (
    <div class="or-pair" ref={place} classList={{ "or-paired": !!name() }}>
      <Pool x={0.36} ref={(handle) => (pool = handle)} />
      <button
        type="button"
        class="or-act or-pair-back"
        aria-label={t(own() ? "openrho.phone.pair" : "openrho.panel.machines")}
        onClick={() => (own() && !name() ? setOwn(undefined) : props.back())}
      >
        <Glyph name="left" />
      </button>
      <div class="or-pair-say" aria-live="polite">
        <Show
          when={name()}
          fallback={
            <>
              <h1>{t("openrho.phone.pair")}</h1>
              <p>{t(own() ? "openrho.pair.text" : "openrho.pair.account.text")}</p>
            </>
          }
        >
          {(who) => (
            <>
              <h1>{t("openrho.pair.done", { name: who() })}</h1>
              <p>{t("openrho.pair.done.text")}</p>
              <div class="or-row">
                <Button kind="primary" onClick={props.onDone ?? props.back}>
                  {t("openrho.pair.ok")}
                </Button>
              </div>
            </>
          )}
        </Show>
      </div>
      <Show
        when={name()}
        fallback={
          <Show when={own()} keyed fallback={<PairAccount other={setOwn} />}>
            {(way) => <PluginSettingsPage id="pairing" target={`pair-${way}`} />}
          </Show>
        }
      >
        {/* Where the code stood, the circle closes. */}
        <div class="or-pair-mark">
          <ConnectedMark kind="phone" />
        </div>
      </Show>
    </div>
  )
}
