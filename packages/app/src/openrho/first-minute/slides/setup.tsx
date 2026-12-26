import { Loader } from "@openrho/ui/loader"
import { createEffect, createMemo, createResource, For, on, onCleanup, Show, untrack } from "solid-js"
import { createStore } from "solid-js/store"
import { useModels } from "@/providers/models/models"
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import key from "../../../../vendor/rhobear-design/parts/place-signs/rb-sign-keys.svg"
import machines from "../../../../vendor/rhobear-design/parts/place-signs/rb-sign-machines.svg"
import openai from "../../brand/openai.svg"
import lmstudio from "../../brand/lmstudio.svg"
import { PasteKey, type PastedKey } from "../../paste-key"
import { useIntegrations } from "@/providers/catalog/integrations"
import { useProviders } from "@/providers/catalog/providers"
import { useServerSDK } from "@/runtime/server/client"
import { formatServerError } from "@/runtime/server/errors"
import { RHOBEAR } from "../../account"
import { useBrowserSignIn } from "../../browser-sign-in"
import { watchPayment } from "../../buy-watch"
import { ON_THIS_COMPUTER } from "../../local-providers"
import { accountMeter } from "../../model"
import { TOP_UPS } from "../../model-prices"
import { pickLocal } from "../local-pick"
import type { Page } from "../machine"
import { CenterSlide, ChoiceRow } from "./shared"
import { SignInMark } from "./sign-in-mark"

export function StartSlide(props: {
  signedIn: boolean
  onGo: (page: Page) => void
  /** The account already has credit or a plan: there is nothing left to choose. */
  onPaid: () => void
  onLook: () => void
}) {
  const language = useLanguage()
  const providers = useProviders(() => undefined)
  const meter = createMemo(() => accountMeter(providers.all().get(RHOBEAR)?.name))
  const signedIn = () => props.signedIn || !!meter()

  createEffect(() => {
    if (meter() && !meter()?.empty) untrack(props.onPaid)
  })

  const rows = () =>
    signedIn()
      ? [
          {
            page: "credit" as const,
            claw: true,
            title: "openrho.first.setup.credit",
            body: "openrho.first.setup.creditBody",
          },
          { page: "gpt" as const, icon: openai, title: "openrho.first.setup.gpt", body: "openrho.first.setup.gptBody" },
          {
            page: "local" as const,
            icon: machines,
            title: "openrho.first.setup.local",
            body: "openrho.first.setup.localBody",
          },
          {
            page: "key" as const,
            icon: key,
            title: "openrho.first.setup.paste",
            body: "openrho.first.setup.pasteBody",
          },
        ]
      : [
          {
            page: "sign-in" as const,
            claw: true,
            title: "openrho.first.setup.rhobear",
            body: "openrho.first.setup.rhobearBody",
          },
          { page: "key" as const, icon: key, title: "openrho.first.setup.key", body: "openrho.first.setup.keyBody" },
          { page: "gpt" as const, icon: openai, title: "openrho.first.setup.gpt", body: "openrho.first.setup.gptBody" },
          {
            page: "local" as const,
            icon: machines,
            title: "openrho.first.setup.local",
            body: "openrho.first.setup.localBody",
          },
        ]

  return (
    <CenterSlide
      title={language.t(signedIn() ? "openrho.first.setup.signedTitle" : "openrho.first.setup.title")}
      lead={signedIn() ? language.t("openrho.first.setup.signedBody") : undefined}
      onAnother={props.onLook}
      another={language.t("openrho.first.setup.look")}
    >
      <div class="first-rows">
        <For each={rows()}>
          {(row) => (
            <ChoiceRow
              icon={"icon" in row ? row.icon : undefined}
              claw={"claw" in row}
              title={language.t(row.title)}
              body={language.t(row.body)}
              arrow
              onClick={() => props.onGo(row.page)}
            />
          )}
        </For>
      </div>
    </CenterSlide>
  )
}

type Way = "apple" | "google" | "github" | "email"

const MAKER = { apple: "Apple", google: "Google", github: "GitHub" } as const

/** The page is open in the browser: what to do there, and the ways on when it did not open or was closed. */
function WaitSlide(props: { title: string; lead: string; url?: string; another: string; onAnother: () => void }) {
  const language = useLanguage()
  const platform = usePlatform()

  return (
    <CenterSlide title={props.title} lead={props.lead} orb onAnother={props.onAnother} another={props.another}>
      <Show when={props.url}>
        {(url) => (
          <button type="button" class="first-link" onClick={() => platform.openExternal(url())}>
            {language.t("openrho.first.reopen")}
          </button>
        )}
      </Show>
    </CenterSlide>
  )
}

export function SignInSlide(props: { onReady: () => void }) {
  const language = useLanguage()
  const signIn = useBrowserSignIn(() => props.onReady())
  const [state, setState] = createStore<{ way?: Way; email: string }>({ email: "" })

  const problem = () => {
    const now = signIn.state()

    return now.at === "failed" ? now.error : undefined
  }

  const waiting = () => {
    const now = signIn.state()

    return now.at === "waiting" ? now : undefined
  }

  const begin = (way: Way) => {
    setState("way", way)

    // The link needs an address first.
    if (way === "email" && !state.email.trim()) return signIn.stop()
    void signIn.start({
      integrationID: RHOBEAR,
      methodID: way,
      answer: way === "email" ? { email: state.email.trim() } : undefined,
    })
  }

  const words = () => {
    const way = state.way

    if (!way || way === "email") {
      return {
        title: language.t("openrho.first.mail.title"),
        lead: language.t("openrho.first.mail.body", { email: state.email.trim() }),
      }
    }

    return {
      title: language.t("openrho.first.gpt.title"),
      lead: language.t("openrho.first.signin.wait", { maker: MAKER[way] }),
    }
  }

  return (
    <Show
      when={waiting()}
      fallback={
        <CenterSlide title={language.t("openrho.first.signin.title")} lead={language.t("openrho.first.signin.body")}>
          <div class="first-vertical-actions">
            <For each={["apple", "google", "github"] as const}>
              {(way) => (
                <button
                  type="button"
                  class="first-secondary"
                  disabled={signIn.state().at === "starting"}
                  onClick={() => begin(way)}
                >
                  <SignInMark of={way} />
                  {language.t(`openrho.first.signin.${way}`)}
                </button>
              )}
            </For>
            <Show
              when={state.way === "email"}
              fallback={
                <button
                  type="button"
                  class="first-secondary"
                  disabled={signIn.state().at === "starting"}
                  onClick={() => begin("email")}
                >
                  {language.t("openrho.first.signin.email")}
                </button>
              }
            >
              <form
                class="first-mail"
                onSubmit={(event) => {
                  event.preventDefault()
                  begin("email")
                }}
              >
                <input
                  type="email"
                  required
                  autocomplete="email"
                  aria-label={language.t("openrho.first.mail.label")}
                  placeholder={language.t("openrho.first.mail.label")}
                  value={state.email}
                  onInput={(event) => setState("email", event.currentTarget.value)}
                  ref={(el) => queueMicrotask(() => el.focus())}
                />
                <button
                  type="submit"
                  class="first-main rb-metal"
                  disabled={!state.email.trim() || signIn.state().at === "starting"}
                >
                  {language.t("openrho.first.signin.email")}
                </button>
              </form>
            </Show>
          </div>
          <Show when={problem()}>
            {(text) => (
              <p class="first-caption first-error" role="alert">
                {text()}
              </p>
            )}
          </Show>
        </CenterSlide>
      }
    >
      {(now) => (
        <WaitSlide
          title={words().title}
          lead={words().lead}
          url={now().url}
          another={language.t("openrho.first.gpt.another")}
          onAnother={() => {
            setState("way", undefined)
            signIn.stop()
          }}
        />
      )}
    </Show>
  )
}

export function ChatGPTSlide(props: { onReady: () => void; onBack: () => void }) {
  const language = useLanguage()
  const integrations = useIntegrations(() => undefined)
  const signIn = useBrowserSignIn(() => props.onReady())

  // The first of OpenAI's sign-ins is the one for OpenRho; the others are older ways the full list still offers.
  const method = createMemo(
    () =>
      integrations
        .list()
        .find((row) => row.id === "openai")
        ?.methods.find((row) => row.type === "oauth")?.id,
  )

  const begin = () => {
    const id = method()

    if (id) void signIn.start({ integrationID: "openai", methodID: id })
  }

  createEffect(on(method, (id) => id && untrack(() => signIn.state().at === "idle") && begin()))

  const now = () => {
    const state = signIn.state()

    return state.at === "failed" ? { problem: state.error } : { url: state.at === "waiting" ? state.url : undefined }
  }

  return (
    <Show
      when={now().problem}
      fallback={
        <WaitSlide
          title={language.t("openrho.first.gpt.title")}
          lead={language.t("openrho.first.gpt.body")}
          url={now().url}
          another={language.t("openrho.first.gpt.another")}
          onAnother={props.onBack}
        />
      }
    >
      {(problem) => (
        <CenterSlide
          title={language.t("openrho.first.setup.gpt")}
          lead={problem()}
          onAnother={props.onBack}
          another={language.t("openrho.first.gpt.another")}
        >
          <div class="first-vertical-actions">
            <button type="button" class="first-main rb-metal" onClick={begin}>
              {language.t("openrho.first.saveAgain")}
            </button>
          </div>
        </CenterSlide>
      )}
    </Show>
  )
}

/** Credit: how much is said here, because the payment page is made for one amount. */
export function CreditSlide(props: { onReady: () => void; onBack: () => void }) {
  const language = useLanguage()
  const platform = usePlatform()
  const rhobear = useServerSDK().api.experimental.rhobear

  const [state, setState] = createStore<{ other: string; starting: boolean; failed: boolean; url?: string }>({
    other: "",
    starting: false,
    failed: false,
  })

  let watching: AbortController | undefined
  onCleanup(() => watching?.abort())

  const other = () => {
    const value = Number(state.other)

    return Number.isInteger(value) && value >= 10 && value <= 1000 ? value : undefined
  }

  const pay = async (amount: number) => {
    setState({ starting: true, failed: false })
    watching?.abort()
    const mine = new AbortController()
    watching = mine

    try {
      const before = await rhobear.owned({ item: "credit" })
      const checkout = before && (await rhobear.checkout({ item: "credit", amount }))

      if (mine.signal.aborted) return

      if (!before || !checkout?.url) return setState({ starting: false, failed: true })
      platform.openExternal(checkout.url)
      setState({ starting: false, url: checkout.url })

      const value = await watchPayment({
        before: before.value,
        signal: mine.signal,
        read: async () => (await rhobear.owned({ item: "credit" }))?.value ?? before.value,
      })

      if (value === undefined || mine.signal.aborted) return
      void platform.comeForward?.()
      props.onReady()
    } catch (error) {
      console.error("OpenRho: the payment did not start", error)

      if (!mine.signal.aborted) setState({ starting: false, failed: true })
    }
  }

  return (
    <Show
      when={state.url}
      fallback={
        <CenterSlide
          title={language.t("openrho.first.credit.choose")}
          lead={language.t("openrho.first.credit.chooseBody")}
          onAnother={props.onBack}
          another={language.t("openrho.first.credit.another")}
        >
          <div class="first-amounts">
            <For each={TOP_UPS}>
              {(amount) => (
                <button
                  type="button"
                  class="first-secondary"
                  disabled={state.starting}
                  aria-label={language.t("openrho.api.addAmount", { amount: `$${amount}` })}
                  onClick={() => void pay(amount)}
                >
                  ${amount}
                </button>
              )}
            </For>
          </div>
          <form
            class="first-mail"
            onSubmit={(event) => {
              event.preventDefault()
              const amount = other()

              if (amount) void pay(amount)
            }}
          >
            <input
              inputmode="numeric"
              aria-label={language.t("openrho.buy.amount")}
              placeholder={language.t("openrho.buy.amount")}
              value={state.other}
              onInput={(event) => setState("other", event.currentTarget.value)}
            />
            <Show when={other()}>
              <button type="submit" class="first-main rb-metal" disabled={state.starting}>
                {language.t("openrho.meter.add")}
              </button>
            </Show>
          </form>
          <Show when={state.failed}>
            <p class="first-caption first-error" role="alert">
              {language.t("openrho.buy.failed")}
            </p>
          </Show>
        </CenterSlide>
      }
    >
      {(url) => (
        <WaitSlide
          title={language.t("openrho.first.credit.title")}
          lead={language.t("openrho.first.credit.body")}
          url={url()}
          another={language.t("openrho.first.credit.another")}
          onAnother={props.onBack}
        />
      )}
    </Show>
  )
}

export function KeySlide(props: { onReady: (result: PastedKey) => void; onBusy: (busy: boolean) => void }) {
  const language = useLanguage()
  const models = useModels()

  return (
    <CenterSlide title={language.t("openrho.first.apiKey.title")} lead={language.t("openrho.first.apiKey.body")}>
      <PasteKey
        first
        autofocus
        class="first-key-form"
        placeholder={language.t("openrho.first.apiKey.placeholder")}
        submitLabel="openrho.first.apiKey.check"
        onBusy={props.onBusy}
        onDone={(result) => {
          models.recent.push(result.model)
          props.onReady(result)
        }}
      />
    </CenterSlide>
  )
}

const LOCAL = [
  { id: "lmstudio", name: "LM Studio", site: "lmstudio.ai", url: "https://lmstudio.ai/download", icon: lmstudio },
  { id: "ollama", name: "Ollama", site: "ollama.com", url: "https://ollama.com/download" },
] as const

export function LocalSlide(props: { onReady: (name: string) => void }) {
  const language = useLanguage()
  const platform = usePlatform()
  const models = useModels()

  const [state, setState] = createStore<{
    waiting?: "LM Studio" | "Ollama"
    /** OpenRho's own was pressed: its models are offered here. */
    ours?: boolean
    getting?: { name: string; percent: number }
    trouble?: string
  }>({})

  const local = useServerSDK().api.experimental.localModel
  let looking: ReturnType<typeof setInterval> | undefined
  onCleanup(() => clearInterval(looking))

  const [here] = createResource(() => local.get().catch(() => undefined))
  const own = () => here.latest?.runners.find((item) => item.id === "openrho")

  const gigabytes = (value: number) =>
    language.t("openrho.local.gb", {
      size: (value / 1e9).toLocaleString(language.intl(), { maximumFractionDigits: 1 }),
    })

  const ownBody = () => {
    const size = own()?.bytes
    const about = language.t("openrho.first.local.ours")

    return size ? `${about} ${language.t("openrho.local.mb", { size: Math.round(size / 1e6) })}` : about
  }

  // Nothing found and nothing answered are two different things: null is the second.
  const [fitting, { refetch }] = createResource(
    () => state.ours,
    () => pickLocal((input) => local.search(input)).catch(() => null),
  )

  const take = async (row: { model: string; name: string }) => {
    setState({ trouble: undefined, getting: { name: row.name, percent: 0 } })
    clearInterval(looking)

    try {
      const size = (await local.versions({ model: row.model })).find((item) => item.best)

      if (!size) throw new Error(language.t("openrho.local.tooBig", { name: row.name }))
      const job = await local.download({ runner: "openrho", model: row.model, size: size.size })
      looking = setInterval(
        () =>
          void local.get().then(
            (now) => {
              const found = now.downloads.find((item) => item.id === job.id)

              if (!found) return

              if (found.state === "running")
                return setState("getting", {
                  name: row.name,
                  percent: found.total ? Math.floor((found.done / found.total) * 100) : 0,
                })
              clearInterval(looking)

              if (found.state === "done") return
              setState({ getting: undefined, trouble: found.reason ?? language.t("openrho.local.broke") })
            },
            () => undefined,
          ),
        1_000,
      )
    } catch (error) {
      setState({ getting: undefined, trouble: formatServerError(error, language.t) })
    }
  }

  // Already here but not running: started. Not here: its page, where it is got.
  const get = async (row: (typeof LOCAL)[number]) => {
    setState("waiting", row.name)
    clearInterval(looking)
    looking = setInterval(() => void local.get().catch(() => undefined), 3_000)
    const runner = (await local.get().catch(() => undefined))?.runners.find((item) => item.id === row.id)

    if (runner?.state === "running" && runner.models) return

    const started =
      runner?.state === "stopped" &&
      (await local.start({ runner: row.id }).then(
        () => true,
        () => false,
      ))

    if (!started) platform.openExternal(row.url)
  }

  const installed = (id: string) => models.list().filter((row) => row.provider.id === id)

  createEffect(() => {
    const current = state.waiting ? LOCAL.find((row) => row.name === state.waiting) : undefined

    const found = current
      ? installed(current.id)[0]
      : models.list().find((row) => ON_THIS_COMPUTER.has(row.provider.id))

    if (!found) return
    models.recent.push({ providerID: found.provider.id, modelID: found.id })
    props.onReady(found.name)
  })

  return (
    <CenterSlide title={language.t("openrho.first.local.title")} lead={language.t("openrho.first.local.body")}>
      <div class="first-rows">
        <Show when={own() && (own()!.state !== "missing" || own()!.bytes)}>
          <ChoiceRow
            letter="OpenRho"
            title="OpenRho"
            body={ownBody()}
            pressed={state.ours}
            arrow
            onClick={() => {
              clearInterval(looking)
              if (fitting.latest === null) void refetch()
              setState({ ours: true, waiting: undefined })
            }}
          />
        </Show>
        <Show when={state.ours && !state.getting}>
          <p class="first-caption" role="status">
            {language.t(
              fitting.loading
                ? "openrho.first.local.looking"
                : fitting.latest === null
                  ? "openrho.first.local.unreachable"
                  : fitting.latest?.length
                    ? "openrho.first.local.pick"
                    : "openrho.first.local.none",
            )}
          </p>
          <Show when={own()?.card === "cpu"}>
            <p class="first-caption">{language.t("openrho.local.slowNoCard")}</p>
          </Show>
          <For each={fitting.latest}>
            {(row) => (
              <ChoiceRow
                letter={row.maker}
                title={row.name}
                body={row.bytes ? gigabytes(row.bytes) : row.by}
                onClick={() => void take(row)}
              />
            )}
          </For>
        </Show>
        <For each={LOCAL}>
          {(row) => (
            <ChoiceRow
              icon={"icon" in row ? row.icon : undefined}
              letter={row.name}
              title={row.name}
              body={language.t("openrho.first.local.opens", { site: row.site })}
              out
              onClick={() => void get(row)}
            />
          )}
        </For>
      </div>
      <Show when={state.trouble}>
        {(words) => (
          <p class="first-caption" role="alert">
            {words()}
          </p>
        )}
      </Show>
      <Show when={state.getting}>
        {(getting) => (
          <p class="first-caption first-wait" role="status">
            <Loader />
            {language.t("openrho.first.local.getting", getting())}
          </p>
        )}
      </Show>
      <Show when={state.waiting} fallback={<p class="first-caption">{language.t("openrho.first.local.speed")}</p>}>
        {(app) => (
          <p class="first-caption first-wait" role="status">
            <Loader />
            {language.t("openrho.first.local.waiting", { app: app() })}
          </p>
        )}
      </Show>
    </CenterSlide>
  )
}
