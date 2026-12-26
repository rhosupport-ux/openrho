import { createSignal, onMount, Show } from "solid-js"
import { roles, work, type Fields } from "@openrho/schema/rho-profile"
import { useAboutYou } from "@/openrho/about-you-context"
import { fieldsFor } from "@/openrho/about-you-model"
import { onAccountChange, RHOBEAR, SignInButton } from "@/openrho/account"
import { goTo } from "@/openrho/go"
import { Button, Choose, Line, List, Section, Sheet, Toggle } from "@/openrho/kit"
import { LocalAccount, useRhobear } from "@/openrho/shared"
import { useT } from "@/openrho/use-t"
import { useIntegrations } from "@/providers/catalog/integrations"
import { useLanguage } from "@/runtime/i18n/language"
import { useProviderAccountActions } from "@/settings/providers/account-actions"
import { identityAccount, providerAccounts } from "@/settings/providers/accounts"
import { useSettings, type ThinkingMode } from "@/settings/model"
import { useSettingsSurface } from "@/settings/surface"
import { ThemePicker } from "@/settings/appearance/theme-picker"
import { createAppearanceSettingsController } from "./controllers"
import "@/openrho/screens.css"

const NONE = "none"

/** Object.keys of a closed table keeps its keys' type. */
const keysOf = <K extends string>(table: Readonly<Record<K, string>>) =>
  // SAFETY: the tables are closed literals without other keys.
  Object.keys(table) as K[]

/** Settings > Preferences, its first half: who is signed in, what OpenRho knows about them, how it looks, their phone. */
export function YouSettings() {
  return (
    <div class="rb-app or-you" data-component="openrho-you">
      <LocalAccount own>
        <Account />
      </LocalAccount>
      <You />
      <Looks />
      <LocalAccount own>
        <Phone />
      </LocalAccount>
      <Again />
    </div>
  )
}

function Account() {
  const t = useT()
  const rhobear = useRhobear()
  const integrations = useIntegrations(() => undefined)
  const actions = useProviderAccountActions(() => undefined)
  // Not a resource: a page of settings never waits for the account.
  const [who, setWho] = createSignal<Awaited<ReturnType<typeof rhobear.account>>>()
  const [asked, setAsked] = createSignal(false)
  const [leaving, setLeaving] = createSignal(false)
  const [busy, setBusy] = createSignal(false)

  const read = () =>
    void rhobear
      .account()
      .then(
        (value) => setWho(() => value),
        () => undefined,
      )
      .finally(() => setAsked(true))

  onMount(read)
  onAccountChange(read)

  const credential = () => {
    const accounts = providerAccounts(integrations.list().find((item) => item.id === RHOBEAR))

    return identityAccount(accounts) ?? accounts[0]
  }

  const signOut = async () => {
    const account = credential()

    if (!account) return setLeaving(false)
    setBusy(true)
    await actions.remove({ integrationID: RHOBEAR, provider: "RHOBEAR", account, final: true })
    setBusy(false)
    setLeaving(false)
  }

  return (
    <>
      <List>
        <Show
          when={who()}
          fallback={
            <Line
              title={t(asked() ? "openrho.you.out" : "openrho.you.asking")}
              detail={t("openrho.you.out.text")}
              end={
                <Show when={asked()}>
                  <SignInButton />
                </Show>
              }
            />
          }
        >
          {(account) => (
            <Line
              icon={
                <span class="rb-avatar openrho-avatar" aria-hidden="true">
                  {account().email.slice(0, 1).toUpperCase()}
                </span>
              }
              title={account().email.split("@")[0] || account().email}
              detail={t("openrho.you.stay", { email: account().email })}
              end={
                <Show when={credential()}>
                  <Button small onClick={() => setLeaving(true)}>
                    {t("openrho.you.signOut")}
                  </Button>
                </Show>
              }
            />
          )}
        </Show>
      </List>
      <Show when={leaving()}>
        <Sheet label={t("openrho.you.signOut")} onClose={() => setLeaving(false)}>
          <h2>{t("openrho.you.signOut.ask")}</h2>
          <p>{t("openrho.you.signOut.text")}</p>
          <div class="or-half">
            <Button onClick={() => setLeaving(false)}>{t("openrho.you.signOut.stay")}</Button>
            <Button kind="primary" busy={busy()} onClick={() => void signOut()}>
              {t("openrho.you.signOut")}
            </Button>
          </div>
        </Sheet>
      </Show>
    </>
  )
}

function You() {
  const t = useT()
  const profile = useAboutYou()
  const settings = useSettings()
  const [trouble, setTrouble] = createSignal<"answers" | "thinking">()
  const answers = () => fieldsFor(profile.snapshot()?.profile ?? null)
  const known = () => !!profile.snapshot()

  const any = () => {
    const { role, view_mode, answers: more } = answers()

    return !!role || !!view_mode || more?.work != null || more?.remember != null
  }

  const save = async (fields: Fields | null) => {
    const current = profile.snapshot()

    if (!current) return
    setTrouble(undefined)

    await profile
      .save(current, fields && { ...fields, answers: { ...fields.answers, completed: true } })
      .catch(() => setTrouble("answers"))
  }

  return (
    <Section label={t("openrho.you")}>
      <List>
        <Line
          title={t("openrho.you.role")}
          detail={t("openrho.you.role.text")}
          end={
            <Choose
              label={t("openrho.you.role")}
              value={answers().role ?? NONE}
              disabled={!known()}
              options={[
                { value: NONE, label: t("openrho.you.unsaid") },
                ...keysOf(roles).map((value) => ({ value, label: roles[value] })),
              ]}
              onChange={(role) => void save({ role: role === NONE ? null : role, role_other: null })}
            />
          }
        />
        <Show when={answers().role === "other"}>
          <Line
            title={t("openrho.you.other")}
            detail={t("openrho.you.other.text")}
            end={
              <input
                class="rb-input"
                aria-label={t("openrho.you.other")}
                maxlength={80}
                autocomplete="off"
                value={answers().role_other ?? ""}
                onChange={(event) => void save({ role: "other", role_other: event.currentTarget.value })}
              />
            }
          />
        </Show>
        <Line
          title={t("openrho.you.work")}
          end={
            <Choose
              label={t("openrho.you.work")}
              value={answers().answers?.work ?? NONE}
              disabled={!known()}
              options={[
                { value: NONE, label: t("openrho.you.unsaid") },
                ...keysOf(work).map((value) => ({ value, label: work[value] })),
              ]}
              onChange={(value) => void save({ answers: { work: value === NONE ? null : value } })}
            />
          }
        />
        <Line
          title={t("openrho.you.tell")}
          detail={t("openrho.you.tell.text")}
          end={
            <Toggle
              label={t("openrho.you.tell")}
              on={answers().answers?.remember === true}
              disabled={!known()}
              onChange={(remember) => void save({ answers: { remember } })}
            />
          }
        />
        <Line
          title={t("openrho.you.view")}
          detail={t("openrho.you.view.text")}
          end={
            <Choose
              label={t("openrho.you.view")}
              value={answers().view_mode ?? NONE}
              disabled={!known()}
              options={[
                { value: NONE, label: t("openrho.you.view.steps") },
                { value: "builder", label: t("openrho.you.view.builder") },
                { value: "results", label: t("openrho.you.view.results") },
              ]}
              onChange={(value) => void save({ view_mode: value === NONE ? null : value })}
            />
          }
        />
        <Line
          id="settings-thinking"
          title={t("openrho.thinking.title")}
          detail={t(trouble() === "thinking" ? "openrho.thinking.unsaved" : "openrho.thinking.description")}
          bad={trouble() === "thinking"}
          end={
            <Choose<ThinkingMode>
              label={t("openrho.thinking.title")}
              value={settings.general.thinking()}
              options={[
                { value: "folded", label: t("openrho.thinking.folded") },
                { value: "open", label: t("openrho.thinking.open") },
                { value: "hidden", label: t("openrho.thinking.hidden") },
              ]}
              onChange={(value) => {
                setTrouble(undefined)
                void profile.setThinking(value).catch(() => setTrouble("thinking"))
              }}
            />
          }
        />
      </List>
      <Show when={trouble() === "answers" || profile.error()}>
        <p class="rb-note" role="alert">
          {t("openrho.you.unsaved")}{" "}
          <button type="button" class="rb-link" onClick={profile.refresh}>
            {t("openrho.you.again")}
          </button>
        </p>
      </Show>
      <p class="rb-note">
        {t(profile.snapshot()?.account ? "openrho.you.kept.account" : "openrho.you.kept.here")}{" "}
        <Show when={any()}>
          <button type="button" class="rb-link" onClick={() => void save(null)}>
            {t("openrho.you.forget")}
          </button>
        </Show>
      </p>
    </Section>
  )
}

function Looks() {
  const t = useT()
  const language = useLanguage()
  const surface = useSettingsSurface()
  const { scheme, theme } = createAppearanceSettingsController()

  return (
    <Section label={t("openrho.look")}>
      <List>
        <Line
          title={t("openrho.you.colours")}
          end={
            <Choose
              label={t("openrho.you.colours")}
              value={scheme.current()}
              options={[
                { value: "system", label: t("openrho.you.colours.system") },
                { value: "light", label: t("openrho.you.colours.light") },
                { value: "dark", label: t("openrho.you.colours.dark") },
              ]}
              onChange={scheme.select}
            />
          }
        />
        <Line title={language.t("settings.general.row.theme.title")} end={<ThemePicker theme={theme} />} />
        <Line
          id="settings-language"
          title={language.t("settings.general.row.language.title")}
          end={
            <Choose
              label={language.t("settings.general.row.language.title")}
              value={language.locale()}
              options={language.locales.map((value) => ({ value, label: language.label(value) }))}
              onChange={(value) => language.setLocale(value)}
            />
          }
        />
        <Line
          title={t("openrho.you.picture")}
          detail={t("openrho.you.picture.text")}
          end={
            <Button small onClick={() => surface.open("appearance")}>
              {t("openrho.you.picture.open")}
            </Button>
          }
        />
      </List>
    </Section>
  )
}

function Phone() {
  const t = useT()
  const rhobear = useRhobear()
  const [on, setOn] = createSignal<boolean>()

  onMount(() => {
    void rhobear.remote.get().then(
      (remote) => setOn(remote?.enabled ?? false),
      () => undefined,
    )
  })

  return (
    <Section label={t("openrho.you.phone")}>
      <List>
        <Line
          title={t("openrho.you.phone.reach")}
          detail={t(
            on() === undefined ? "openrho.you.phone.where" : on() ? "openrho.you.phone.on" : "openrho.you.phone.off",
          )}
          end={
            <Button small onClick={() => goTo("machines")}>
              {t("openrho.you.phone.open")}
            </Button>
          }
        />
        <Line
          title={t("openrho.you.phone.pair")}
          detail={t("openrho.you.phone.pair.text")}
          end={
            <Button small onClick={() => goTo("machines", "pair")}>
              {t("openrho.you.phone.pair.go")}
            </Button>
          }
        />
      </List>
    </Section>
  )
}

/** The walk from the first start, once more. */
export function Again() {
  const t = useT()
  const profile = useAboutYou()

  return (
    <Section label={t("openrho.you.start")}>
      <List>
        <Line
          title={t("openrho.you.start.see")}
          detail={t("openrho.you.start.text")}
          end={
            <Button small onClick={() => profile.setReplaying(true)}>
              {t("openrho.you.start.show")}
            </Button>
          }
        />
      </List>
    </Section>
  )
}
