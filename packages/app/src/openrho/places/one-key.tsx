import type { ProviderOneKey } from "@openrho/client/promise"
import { createResource, createSignal, For, Show } from "solid-js"
import { useServerSDK } from "@/runtime/server/client"
import { onAccountChange, SignInButton } from "../account"
import { Button, Failed, Lead, Line, List, Loading, Section, Toggle } from "../kit"
import { Logo } from "../logo"
import { costWords, type Joining, joinWords } from "../one-key-model"
import { useT } from "../use-t"

type Provider = ProviderOneKey["providers"][number]

/**
 * One RHOBEAR key for all of the person's providers: which keys go into the account, what that costs, and the way out
 * again. Nothing leaves this computer before the button that says so.
 */
export function OneKeyPlace(props: {
  location: () => { directory: string } | undefined
  /** The names of connected providers whose keys can't go in yet, out of all that have a key here. */
  others: (known: readonly string[]) => string[]
  keys: () => void
}) {
  const t = useT()
  const api = useServerSDK().api.experimental.provider

  const [read, actions] = createResource(
    () => ({ location: props.location() }),
    (at) => api.oneKey(at),
  )

  const [left, setLeft] = createSignal<readonly string[]>([])
  const [busy, setBusy] = createSignal<string>()
  const [said, setSaid] = createSignal<Record<string, Joining>>({})
  const again = () => void actions.refetch()
  onAccountChange(() => {
    setSaid({})
    again()
  })

  // A resource that failed throws at whoever reads it.
  const state = () => (read.state === "errored" ? undefined : read.latest)
  const ready = (item: Provider) => !item.joined && item.here === "yes"
  const going = () => state()?.providers.filter((item) => ready(item) && !left().includes(item.id)) ?? []
  const joined = () => state()?.providers.filter((item) => item.joined) ?? []

  /** Names the account by the e-mail that came with its id, never by another read: the keys go to that id. */
  const goesTo = () => {
    const email = state()?.email

    return email ? t("openrho.oneKey.happens.account", { email }) : t("openrho.oneKey.happens.yours")
  }

  const join = async () => {
    const account = state()?.account

    if (busy() || !account) return
    setSaid({})

    for (const item of going()) {
      setBusy(item.id)

      const answer = await api
        .oneKeyJoin({ providerID: item.id, account, location: props.location() })
        .catch(() => ({ result: "failed" as const }))

      setSaid((now) => ({ ...now, [item.id]: answer?.result ?? "signed out" }))

      // Another account, or none: the rest was agreed for the one that was here.
      if (!answer || answer.result === "other account") break
    }

    await actions.refetch()
    // Its answer was lost on the way, and it did go in.
    const inside = new Set(joined().map((item) => item.id))
    setSaid((now) => Object.fromEntries(Object.entries(now).filter(([id]) => !inside.has(id))))
    setBusy(undefined)
  }

  const leave = async (item: Provider) => {
    const account = state()?.account

    if (busy() || !account) return
    setBusy(item.id)
    setSaid({})
    const answer = await api.oneKeyLeave({ providerID: item.id, account }).catch(() => undefined)

    if (!answer?.out) setSaid({ [item.id]: answer === undefined ? "still in" : "other account" })
    await actions.refetch()
    setBusy(undefined)
  }

  const detail = (item: Provider) => {
    const words = joinWords(said()[item.id], item.name, t)

    if (words) return words

    if (item.joined) return item.tail ? t("openrho.oneKey.in.tail", { tail: item.tail }) : t("openrho.oneKey.in")

    if (item.here === "own address") return t("openrho.oneKey.ownAddress")

    return t(item.here === "yes" ? "openrho.oneKey.here" : "openrho.oneKey.none")
  }

  return (
    <Show when={read.state !== "errored"} fallback={<Failed text={t("openrho.oneKey.failed")} onRetry={again} />}>
      <Lead>{t("openrho.oneKey.about")}</Lead>
      <Show when={state() !== undefined} fallback={<Loading rows={3} />}>
        <Show when={state()} fallback={<SignInButton />}>
          {(value) => (
            <Show when={value().readable} fallback={<Failed text={t("openrho.oneKey.notYet")} onRetry={again} />}>
              <Section label={t("openrho.oneKey.keys")}>
                <List>
                  <For each={value().providers}>
                    {(item) => (
                      <Line
                        icon={<Logo name={item.name} />}
                        title={item.name}
                        detail={detail(item)}
                        bad={!!joinWords(said()[item.id], item.name, t)}
                        end={
                          <>
                            <Show when={item.joined}>
                              <Button
                                small
                                label={t("openrho.oneKey.out.label", { name: item.name })}
                                busy={busy() === item.id}
                                disabled={!!busy()}
                                onClick={() => void leave(item)}
                              >
                                {t("openrho.oneKey.out")}
                              </Button>
                            </Show>
                            <Show when={ready(item)}>
                              <Toggle
                                on={!left().includes(item.id)}
                                label={item.name}
                                disabled={!!busy()}
                                onChange={(on) =>
                                  setLeft((now) => (on ? now.filter((id) => id !== item.id) : [...now, item.id]))
                                }
                              />
                            </Show>
                          </>
                        }
                      />
                    )}
                  </For>
                </List>
                <Show when={props.others(value().providers.map((item) => item.id)).join(", ")}>
                  {(names) => <p class="rb-note">{t("openrho.oneKey.others", { names: names() })}</p>}
                </Show>
              </Section>
              <Show when={going().length}>
                <div class="or-card">
                  <b>{t("openrho.oneKey.happens")}</b>
                  <p>{goesTo()}</p>
                  <p>{costWords(value().fee, t)}</p>
                  <div class="or-row">
                    <Button kind="primary" busy={!!busy()} onClick={() => void join()}>
                      {t.count("openrho.oneKey.agree", going().length)}
                    </Button>
                  </div>
                </div>
              </Show>
              <Show when={joined().length}>
                <List>
                  <Line
                    icon={<Logo name="RHOBEAR" />}
                    title={t("openrho.oneKey.make")}
                    detail={t.count("openrho.oneKey.make.text", joined().length)}
                    end={
                      <Button small disabled={!!busy()} onClick={() => props.keys()}>
                        {t("openrho.credit.newKey")}
                      </Button>
                    }
                  />
                </List>
                <Show when={!going().length}>
                  <p class="rb-note">{costWords(value().fee, t)}</p>
                </Show>
              </Show>
            </Show>
          )}
        </Show>
      </Show>
    </Show>
  )
}
