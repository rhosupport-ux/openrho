import { createEffect, createResource, createSignal, For, on, onCleanup, Show } from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import { useProviders } from "@/providers/catalog/providers"
import { ClawMark } from "@/openrho/brand"
import { onAccountChange, RHOBEAR, SignInButton } from "../account"
import { useBuy } from "../buy"
import { keysRevoked } from "../key-changes"
import { tokenAmount } from "../free-chat-model"
import { freeNow, setFreeNow } from "../free-chat-now"
import { Button, Chevron, Failed, Glyph, Hero, Line, List, Loading, Page, Picture, Section, Sheet, Tag } from "../kit"
import { accountMeter, API_URL, PLANS_URL } from "../model"
import { TOP_UPS } from "../model-prices"
import { firstCall, KEY_LIMIT, keyDetail, keyName, money, shortDate } from "../panel-model"
import { useCopy, useRhobear } from "../shared"
import { discardUnseen, keyTitle } from "../unseen-keys"
import { useT } from "../use-t"
import { SHARING } from "../share-words"
import { SharedPages } from "./shared-pages"
import core from "../../../vendor/rhobear-design/parts/place-signs/rb-sign-week.svg"
import ops from "../../../vendor/rhobear-design/parts/place-signs/rb-sign-automations.svg"

type Created = { id: string; label: string; token: string; baseUrl: string; account: string }

/** The RHOBEAR account's money: credit, what was spent, its own keys and its plan (screen credit). */
export function CreditPlace(props: { plans: () => void }) {
  const t = useT()
  const buy = useBuy()
  const platform = usePlatform()
  const rhobear = useRhobear()
  const providers = useProviders(() => undefined)
  const [credit, creditActions] = createResource(() => rhobear.credit())
  // The one place that shows both meters: this one is Chat's.
  const readFree = () => void rhobear.freeChat.get().then(setFreeNow, () => undefined)
  readFree()
  onAccountChange(readFree)
  const language = useLanguage()
  const meter = () => accountMeter(providers.all().get(RHOBEAR)?.name)
  onAccountChange(() => void creditActions.refetch())
  const again = () => void creditActions.refetch()
  const signedOut = () => !credit.error && credit.latest === null

  // A resource throws its error when read.
  const amount = () => {
    const value = credit.error ? undefined : credit.latest

    return value ? money(value.balanceUsd) : undefined
  }

  return (
    <Page>
      <Show
        when={!signedOut()}
        fallback={
          <Hero picture={<ClawMark class="rb-ic" />} title={t("openrho.credit.out")} text={t("openrho.credit.out.text")}>
            <SignInButton />
          </Hero>
        }
      >
        <div class="or-card or-money">
          <span class="rb-label">{t("openrho.api.credit")}</span>
          <div class="or-row">
            <strong class="or-price or-num rb-grow" role="status">
              {amount() ?? (credit.error ? "" : "…")}
            </strong>
            <For each={TOP_UPS}>
              {(value) => (
                <Button
                  label={t("openrho.api.addAmount", { amount: `$${value}` })}
                  onClick={() => buy("credit", undefined, again, value)}
                >
                  ${value}
                </Button>
              )}
            </For>
            <Button onClick={() => buy("credit", undefined, again)}>{t("openrho.credit.other")}</Button>
          </div>
          <p>{t("openrho.credit.about")}</p>
        </div>
        <Show when={credit.error}>
          <Failed text={t("openrho.api.creditFailed")} onRetry={again} />
        </Show>
        <Section label={t("openrho.credit.usage")}>
          <List>
            <Line
              icon={<Picture src={ops} />}
              title={t("openrho.credit.spent")}
              detail={t("openrho.credit.spent.where")}
              end={
                <Button small onClick={() => platform.openExternal(API_URL)}>
                  {t("openrho.credit.openUsage")} <Glyph name="out" small />
                </Button>
              }
            />
          </List>
        </Section>
        <Keys />
        <Show when={SHARING}>
          <SharedPages />
        </Show>
        <Show when={freeNow()}>
          {(now) => (
            <Section label={t("openrho.side.chat")}>
              <List>
                <Line
                  icon={<ClawMark class="rb-ic" />}
                  title={t("openrho.credit.freeChat")}
                  detail={
                    now().card === "none"
                      ? t("openrho.credit.freeChat.card", { limit: tokenAmount(now().limit, language.intl()) })
                      : t("openrho.credit.freeChat.left", {
                          left: tokenAmount(Math.max(0, now().limit - now().used), language.intl()),
                          limit: tokenAmount(now().limit, language.intl()),
                          day: shortDate(now().resetsAt, language.intl()) ?? "",
                        })
                  }
                />
              </List>
            </Section>
          )}
        </Show>
        <Section label={t("openrho.credit.plan")}>
          <List>
            <Show
              when={meter()?.kind === "plan" ? meter() : undefined}
              fallback={
                <Line
                  icon={<Picture src={core} />}
                  title={t("openrho.credit.noPlan")}
                  detail={t("openrho.credit.noPlan.text")}
                  end={
                    <Button small onClick={props.plans}>
                      {t("openrho.credit.plans")}
                    </Button>
                  }
                />
              }
            >
              {(plan) => (
                <Line
                  icon={<Picture src={core} />}
                  title={t("openrho.credit.onPlan")}
                  detail={t("openrho.meter.left", { credit: t("openrho.nav.plan.count", { credit: plan().credit }) })}
                  end={
                    <Button small onClick={() => platform.openExternal(PLANS_URL)}>
                      {t("openrho.credit.manage")} <Glyph name="out" small />
                    </Button>
                  }
                />
              )}
            </Show>
          </List>
        </Section>
      </Show>
    </Page>
  )
}

/** The account's own keys, for the person's other programs. A new one is shown once. */
function Keys() {
  const t = useT()
  const language = useLanguage()
  const rhobear = useRhobear()
  const providers = useProviders(() => undefined)
  const clipboard = useCopy()

  const example = (baseUrl: string) =>
    firstCall(baseUrl, Object.values(providers.all().get(RHOBEAR)?.models ?? {})[0]?.api.id)

  const [list, actions] = createResource(() => rhobear.keys.list())
  const [naming, setNaming] = createSignal(false)
  const [name, setName] = createSignal("")
  const [busy, setBusy] = createSignal(false)
  const [error, setError] = createSignal("")
  const [confirm, setConfirm] = createSignal<string>()
  const [created, setCreated] = createSignal<Created>()
  let open = true
  onCleanup(() => {
    open = false
  })
  const again = () => void actions.refetch()
  onAccountChange(again)
  // A key nobody saw that is revoked while the page is open leaves its list.
  createEffect(on(keysRevoked, again, { defer: true }))

  const make = async () => {
    const label = name().trim()

    if (busy() || !label) return
    setBusy(true)
    setError("")

    try {
      const result = await rhobear.keys.create({ label })

      // Its secret is shown once; made after the page was left, nobody will ever see it, so it is taken back.
      if (!open) {
        if (result) discardUnseen(rhobear, t, result.id, { label, account: result.account })

        return
      }

      if (!result) return void setError(t("openrho.panel.signedOut"))
      setCreated({ id: result.id, label, token: result.token, baseUrl: result.baseUrl, account: result.account })
      setNaming(false)
      setName("")
    } catch {
      if (open) setError(t("openrho.keys.failed.create"))
    } finally {
      if (open) {
        setBusy(false)
        again()
      }
    }
  }

  const revoke = async (id: string) => {
    if (busy()) return
    setBusy(true)
    setError("")

    try {
      const result = await rhobear.keys.revoke({ keyID: id })

      if (!open) return

      if (result === null) setError(t("openrho.panel.signedOut"))
      else if (!result.revoked) setError(t("openrho.keys.failed.revoke"))
      setConfirm(undefined)
      again()
    } catch {
      if (open) setError(t("openrho.keys.failed.revoke"))
    } finally {
      if (open) setBusy(false)
    }
  }

  const keys = () => (list.error ? undefined : list.latest)
  // Every sign-in makes a key of its own and they all read alike: this app's stands there, the older ones fold away.
  const [older, setOlder] = createSignal(false)

  type Key = NonNullable<ReturnType<typeof keys>>["keys"][number]

  const signIn = (key: Key) => "key" in keyName(key.label) && !!key.label
  const old = () => keys()?.keys.filter((key) => signIn(key) && !key.app) ?? []
  const shown = () => keys()?.keys.filter((key) => !signIn(key) || key.app) ?? []

  const line = (key: Key) => {
    const detail = () => keyDetail(key, Date.now(), language.intl())

    return (
      <Line
        icon={<Glyph name="key" />}
        title={keyTitle(t, key.label)}
        detail={
          confirm() === key.id
            ? t(signIn(key) ? "openrho.keys.confirm.signIn" : "openrho.keys.confirm.key")
            : t(detail().key, detail().params)
        }
        bad={confirm() === key.id}
        end={
          <Show when={!key.app} fallback={<Tag tone="violet">{t("openrho.keys.app")}</Tag>}>
            <Show
              when={confirm() === key.id}
              fallback={
                <Button small disabled={busy()} onClick={() => setConfirm(key.id)}>
                  {t("openrho.keys.revoke")}
                </Button>
              }
            >
              <Button small kind="danger" disabled={busy()} onClick={() => void revoke(key.id)}>
                {t("openrho.keys.confirm")}
              </Button>
              <Button small disabled={busy()} onClick={() => setConfirm(undefined)}>
                {t("openrho.keys.cancel")}
              </Button>
            </Show>
          </Show>
        }
      />
    )
  }

  return (
    <Section label={t("openrho.credit.keys")}>
      <Show when={!list.error} fallback={<Failed text={t("openrho.keys.failed.list")} onRetry={again} />}>
        <Show when={keys()} fallback={<Loading rows={2} />}>
          {(value) => (
            <List>
              <For each={shown()}>{line}</For>
              <Show when={old().length === 1 || older()}>
                <For each={old()}>{line}</For>
              </Show>
              <Show when={old().length > 1 && !older()}>
                <Line
                  icon={<Glyph name="key" />}
                  title={t("openrho.keys.older", { count: old().length })}
                  detail={t("openrho.keys.older.text")}
                  onOpen={() => setOlder(true)}
                  end={<Chevron />}
                />
              </Show>
              <Line
                icon={<Glyph name="plus" />}
                title={t("openrho.credit.newKey")}
                detail={
                  value().keys.length >= KEY_LIMIT
                    ? t("openrho.keys.count", { count: value().keys.length, limit: KEY_LIMIT })
                    : t("openrho.credit.newKey.text")
                }
                disabled={value().keys.length >= KEY_LIMIT}
                onOpen={() => {
                  setError("")
                  setNaming(true)
                }}
              />
            </List>
          )}
        </Show>
      </Show>
      <Show when={error() && !naming()}>
        <p class="or-lead or-bad" role="alert">
          {error()}
        </p>
      </Show>
      <Show when={naming()}>
        <Sheet title={t("openrho.credit.newKey")} onClose={() => setNaming(false)}>
          <form
            class="or-form"
            onSubmit={(event) => {
              event.preventDefault()
              void make()
            }}
          >
            <label>
              {t("openrho.keys.name")}
              <input
                class="rb-input"
                maxLength={80}
                disabled={busy()}
                value={name()}
                onInput={(event) => setName(event.currentTarget.value)}
              />
            </label>
            <Show when={error()}>
              <p class="or-bad" role="alert">
                {error()}
              </p>
            </Show>
            <div class="or-row">
              <Button type="submit" kind="primary" busy={busy()} disabled={!name().trim()}>
                {t("openrho.keys.create")}
              </Button>
              <Button onClick={() => setNaming(false)}>{t("openrho.keys.cancel")}</Button>
            </div>
          </form>
        </Sheet>
      </Show>
      <Show when={created()}>
        {(key) => (
          // Closed only by its own button: the key is shown this once.
          <Sheet title={t("openrho.keys.made")} onClose={() => undefined}>
            <p>{t("openrho.keys.once")}</p>
            <code class="rb-mono or-secret">{key().token}</code>
            <p>
              {t("openrho.keys.base")} <span class="rb-mono">{key().baseUrl}</span>
            </p>
            <p>{t("openrho.keys.first")}</p>
            <pre class="rb-codeblock">{example(key().baseUrl)}</pre>
            <div class="or-row">
              <Button kind="primary" onClick={() => void clipboard.copy(key().token)}>
                {t("openrho.keys.copy")}
              </Button>
              <Button onClick={() => void clipboard.copy(example(key().baseUrl))}>{t("openrho.keys.copyFirst")}</Button>
              <Button onClick={() => setCreated(undefined)}>{t("openrho.keys.done")}</Button>
              <span class="rb-note" role="status">
                {clipboard.message()}
              </span>
            </div>
          </Sheet>
        )}
      </Show>
    </Section>
  )
}
