import { createSignal, For, Match, Show, Switch } from "solid-js"
import { createStore } from "solid-js/store"
import { createKeyed, usePlugin } from "@openrho/plugin/gui"
import { Dialog, DialogBody, DialogFooter, DialogHeader, DialogTitleGroup } from "@openrho/ui/dialog"
import { showToast } from "@openrho/ui/toast"
import { Glyph } from "../choices"
import { displayHost } from "../host-display"
import type definition from "../index"
import { Muted, Note } from "../settings"
import { BrowserPasswords, type PasswordItem } from "./ipc"

/** Settings › Browser › Passwords and passkeys: the choices, then every saved sign-in, without its password. */
export function PasswordsSection() {
  const ctx = usePlugin<typeof definition>()
  const ui = ctx.ui
  const live = ctx.use(BrowserPasswords)

  const client = () => {
    const current = live()

    return current.status === "active" ? current.value : undefined
  }

  const state = () => client()?.state()
  const ready = () => state()?.safe === "ready"
  const [sure, setSure] = createSignal(false)
  const [message, setMessage] = createSignal<{ readonly text: string; readonly file?: boolean; readonly error?: boolean }>()
  const failed = () => showToast({ title: ctx.t("settings.passwords.failed") })
  const site = (origin: string) => displayHost(origin) || origin

  createKeyed(client, (passwords) => void passwords.prepare().catch(failed))

  const bring = async () => {
    const [file] = (await ctx.desktop?.pick({ title: ctx.t("settings.passwords.bring.pick"), extensions: ["csv"] })) ?? []
    const result = file ? await client()?.importFile({ path: file }).catch(() => ({ type: "failed", reason: "safe" }) as const) : undefined

    if (!result) return

    if (result.type === "failed") return setMessage({ text: ctx.t(`settings.passwords.bring.failed.${result.reason}`), error: true })
    setMessage({ text: ctx.t("settings.passwords.bring.done", { added: result.added, known: result.known, skipped: result.skipped }), file: true })
  }

  const discard = () =>
    void client()
      ?.discardFile()
      .then(() => setMessage({ text: ctx.t("settings.passwords.bring.discarded") }), failed)

  /** A password goes for good, so the person says it twice. */
  const remove = async (item: PasswordItem) => {
    const yes = await ctx.dialogs.confirm({
      title: ctx.t("settings.passwords.remove.ask", { site: site(item.site) }),
      description: ctx.t("settings.passwords.remove.text", { name: item.username || ctx.t("settings.passwords.unnamed") }),
      confirm: ctx.t("settings.passwords.remove.sure"),
      danger: true,
    })

    if (yes) await client()?.remove({ id: item.id }).catch(failed)
  }

  const add = () => ctx.dialogs.open((dialog) => <AddPassword close={() => dialog.close()} />)

  return (
    <ui.SettingsSection title={ctx.t("settings.passwords.title")} footer={<Note>{ctx.t("settings.passwords.note")}</Note>}>
      <Show when={state()?.safe === "missing" || state()?.safe === "locked"}>
        <ui.SettingsRow
          title={<Muted>{ctx.t(state()?.safe === "locked" ? "settings.passwords.locked" : "settings.passwords.missing")}</Muted>}
        />
      </Show>
      <ui.SettingsRow
        id="settings-browser-passwords"
        title={ctx.t("settings.passwords.offer.title")}
        description={
          <Show when={state()?.quiet} fallback={ctx.t("settings.passwords.offer.description")}>
            {(count) => <>{ctx.plural("settings.passwords.quiet", count())}</>}
          </Show>
        }
      >
        <div class="flex items-center gap-2">
          <Show when={state()?.quiet}>
            <ui.Button size="small" variant="ghost" onClick={() => void client()?.ask().catch(failed)}>
              {ctx.t("settings.passwords.quiet.reset")}
            </ui.Button>
          </Show>
          <ui.Switch
            label={ctx.t("settings.passwords.offer.title")}
            hideLabel
            checked={ready() && !!state()?.offer}
            disabled={!ready()}
            onChange={(offer) => void client()?.settings({ offer }).catch(failed)}
          />
        </div>
      </ui.SettingsRow>
      <ui.SettingsRow
        id="settings-browser-passwords-agent"
        title={ctx.t("settings.passwords.agent.title")}
        description={ctx.t("settings.passwords.agent.description")}
      >
        <ui.Select
          label={ctx.t("settings.passwords.agent.title")}
          options={[
            { value: "ask", label: ctx.t("settings.passwords.agent.ask") },
            { value: "never", label: ctx.t("settings.passwords.agent.never") },
          ]}
          value={state()?.agent ?? "ask"}
          disabled={!ready()}
          onChange={(agent) => void client()?.settings({ agent }).catch(failed)}
        />
      </ui.SettingsRow>
      <ui.SettingsRow
        id="settings-browser-passkeys"
        title={ctx.t("settings.passwords.passkeys.title")}
        description={ctx.t(state()?.passkeysHere === false ? "settings.passwords.passkeys.missing" : "settings.passwords.passkeys.description")}
      >
        <Show when={state()?.passkeysHere}>
          <ui.Switch
            label={ctx.t("settings.passwords.passkeys.title")}
            hideLabel
            checked={!!state()?.passkeys}
            disabled={!ready()}
            onChange={(passkeys) => void client()?.settings({ passkeys }).catch(failed)}
          />
        </Show>
      </ui.SettingsRow>
      <ui.SettingsRow
        id="settings-browser-passwords-bring"
        title={ctx.t("settings.passwords.bring.title")}
        description={
          <Show when={message()} fallback={ctx.t("settings.passwords.bring.description")}>
            {(said) => (
              <span role={said().error ? "alert" : "status"} classList={{ "text-v2-state-fg-danger": said().error }}>
                {said().text}
                <Show when={said().file}> {ctx.t("settings.passwords.bring.discard")}</Show>
              </span>
            )}
          </Show>
        }
      >
        <div class="flex items-center gap-2">
          <Show when={message()?.file} fallback={
            <>
              <ui.Button size="small" disabled={!ready()} onClick={() => void bring()}>
                {ctx.t("settings.passwords.bring.action")}
              </ui.Button>
              <ui.Button size="small" icon="plus" disabled={!ready()} onClick={add}>
                {ctx.t("settings.passwords.add")}
              </ui.Button>
            </>
          }>
            <ui.Button size="small" variant="danger" onClick={discard}>
              {ctx.t("settings.passwords.bring.discard.action")}
            </ui.Button>
          </Show>
        </div>
      </ui.SettingsRow>
      <For each={state()?.items} fallback={<Show when={ready()}><ui.SettingsRow title={<Muted>{ctx.t("settings.passwords.none")}</Muted>} /></Show>}>
        {(item) => (
          <ui.SettingsRow
            title={
              <span class="flex min-w-0 items-center gap-3">
                <Glyph fallback="outline-globe" />
                <span class="flex min-w-0 flex-col gap-1">
                  <span dir="ltr" class="[overflow-wrap:anywhere]">
                    {site(item.site)}
                  </span>
                  <Muted>
                    <span class="[overflow-wrap:anywhere]">{item.username || ctx.t("settings.passwords.unnamed")}</span>
                    <Show when={item.agent}> · {ctx.t("settings.passwords.standing")}</Show>
                  </Muted>
                </span>
              </span>
            }
          >
            <div class="flex items-center gap-2">
              <Show when={item.agent}>
                <ui.Button size="small" variant="ghost" onClick={() => void client()?.allow({ id: item.id, agent: false }).catch(failed)}>
                  {ctx.t("settings.passwords.standing.end")}
                </ui.Button>
              </Show>
              <ui.Tooltip value={ctx.t("settings.passwords.copy", { site: site(item.site) })}>
                <ui.IconButton
                  icon="outline-copy"
                  label={ctx.t("settings.passwords.copy", { site: site(item.site) })}
                  onClick={() =>
                    void client()
                      ?.copy({ id: item.id })
                      .then((said) => said === "copied" && showToast({ title: ctx.t("settings.passwords.copy.done") }), failed)
                  }
                />
              </ui.Tooltip>
              <ui.Tooltip value={ctx.t("settings.passwords.remove", { site: site(item.site) })}>
                <ui.IconButton
                  icon="outline-trash"
                  label={ctx.t("settings.passwords.remove", { site: site(item.site) })}
                  onClick={() => void remove(item)}
                />
              </ui.Tooltip>
            </div>
          </ui.SettingsRow>
        )}
      </For>
      <Show when={state()?.items.length || state()?.safe === "locked"}>
        <ui.SettingsRow title={ctx.t("settings.passwords.clear.title")}>
          <div class="flex items-center gap-2">
            <Switch>
              <Match when={sure()}>
                <ui.Button size="small" variant="ghost" onClick={() => setSure(false)}>
                  {ctx.t("prompt.cancel")}
                </ui.Button>
                <ui.Button
                  size="small"
                  variant="danger"
                  onClick={() => {
                    setSure(false)
                    void client()?.clear().catch(failed)
                  }}
                >
                  {ctx.t("settings.passwords.clear.sure")}
                </ui.Button>
              </Match>
              <Match when={!sure()}>
                <ui.Button size="small" variant="danger" onClick={() => setSure(true)}>
                  {ctx.t("settings.passwords.clear")}
                </ui.Button>
              </Match>
            </Switch>
          </div>
        </ui.SettingsRow>
      </Show>
    </ui.SettingsSection>
  )
}

/** A sign-in typed by hand. The password lives in this form only until it is saved or closed. */
function AddPassword(props: { close: () => void }) {
  const ctx = usePlugin<typeof definition>()
  const ui = ctx.ui
  const live = ctx.use(BrowserPasswords)
  const [form, setForm] = createStore({ site: "", username: "", password: "" })
  const [error, setError] = createSignal<string>()

  const save = async () => {
    const current = live()

    if (current.status !== "active" || !form.site.trim() || !form.password) return
    const said = await current.value.save({ ...form }).catch(() => "safe" as const)

    if (said === "saved") {
      setForm({ site: "", username: "", password: "" })

      return props.close()
    }

    setError(ctx.t(`settings.passwords.add.failed.${said}`))
  }

  return (
    <Dialog fit size="normal" containerClass="!bg-v2-background-bg-base">
      <DialogHeader>
        <DialogTitleGroup title={ctx.t("settings.passwords.add.title")} />
      </DialogHeader>
      <DialogBody class="flex flex-col gap-3 px-4 py-1">
        <ui.TextInput label={ctx.t("settings.passwords.add.site")} placeholder="https://example.com" type="url" size="large" autofocus value={form.site} onInput={(site) => setForm("site", site)} onSubmit={() => void save()} />
        <ui.TextInput label={ctx.t("settings.passwords.add.username")} placeholder={ctx.t("settings.passwords.add.username")} size="large" value={form.username} onInput={(username) => setForm("username", username)} onSubmit={() => void save()} />
        <ui.TextInput label={ctx.t("settings.passwords.add.password")} placeholder={ctx.t("settings.passwords.add.password")} type="password" size="large" value={form.password} onInput={(password) => setForm("password", password)} onSubmit={() => void save()} />
        <Show when={error()}>
          {(text) => (
            <p role="alert" class="text-[13px] leading-[var(--line-height-base)] text-v2-state-fg-danger">
              {text()}
            </p>
          )}
        </Show>
      </DialogBody>
      <DialogFooter>
        <ui.Button size="large" variant="ghost" onClick={props.close}>
          {ctx.t("prompt.cancel")}
        </ui.Button>
        <ui.Button size="large" disabled={!form.site.trim() || !form.password} onClick={() => void save()}>
          {ctx.t("settings.passwords.add.save")}
        </ui.Button>
      </DialogFooter>
    </Dialog>
  )
}
