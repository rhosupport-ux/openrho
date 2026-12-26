import { createSignal, For, Show } from "solid-js"
import { createStore } from "solid-js/store"
import { formatServerError } from "@/runtime/server/errors"
import { useLanguage } from "@/runtime/i18n/language"
import { Button, Sheet, Tabs } from "../kit"
import { useT } from "../use-t"
import type { Plugins } from "./connectors"
import { connectorID, words, type Config } from "./yours"

type Way = "address" | "command"

// How many of its tools the answer names before it says "and 3 more".
const NAMED = 3

/** A connector of the person's own: an address on the web, or a program on this computer (conn-own, conn-cmd). */
export function OwnConnector(props: {
  plugins: Plugins
  taken: (id: string) => boolean
  add: (name: string, id: string, config: Config) => void
  onClose: () => void
}) {
  const t = useT()
  const language = useLanguage()
  const [way, setWay] = createSignal<Way>("address")
  const [name, setName] = createSignal("")
  const [address, setAddress] = createSignal("")
  const [command, setCommand] = createSignal("")
  const [pairs, setPairs] = createStore([{ name: "", value: "" }])
  const [testing, setTesting] = createSignal(false)
  const [answer, setAnswer] = createSignal<{ good: boolean; lead: string; text?: string; raw?: string }>()
  const id = () => connectorID(name())

  const config = (): Config | undefined => {
    const given = Object.fromEntries(
      pairs.flatMap((pair) => (pair.name.trim() ? [[pair.name.trim(), pair.value]] : [])),
    )

    const some = Object.keys(given).length > 0

    if (way() === "address") {
      const url = address().trim()

      return /^https?:\/\/[^\s]+$/.test(url) && URL.canParse(url)
        ? { type: "remote", url, ...(some ? { headers: given } : {}) }
        : undefined
    }

    const [program, ...rest] = words(command())

    return program ? { type: "local", command: [program, ...rest], ...(some ? { environment: given } : {}) } : undefined
  }

  const change = (run: () => void) => {
    run()
    setAnswer(undefined)
  }

  const test = async () => {
    const wanted = config()

    if (!wanted) return
    setTesting(true)
    setAnswer(undefined)

    try {
      const said = await props.plugins.sdk.api.experimental.mcp.probe({ config: wanted })

      if (said.type === "sign-in") return setAnswer({ good: true, lead: t("openrho.conn.own.signIn") })

      if (said.type === "failed") return setAnswer({ good: false, lead: t("openrho.conn.own.bad"), raw: said.message })
      const names = said.tools.slice(0, NAMED).map((tool) => tool.replaceAll("_", " "))
      const more = said.tools.length - names.length

      setAnswer({
        good: true,
        lead: t.count("openrho.conn.own.good", said.tools.length),
        text: more > 0 ? t("openrho.conn.own.andMore", { names: names.join(", "), count: more }) : names.join(", "),
      })
    } catch (error) {
      setAnswer({ good: false, lead: t("openrho.conn.own.bad"), raw: formatServerError(error, language.t) })
    } finally {
      setTesting(false)
    }
  }

  const clash = () => !!id() && props.taken(id())
  const ready = () => !!id() && !clash() && !!config()

  return (
    <Sheet title={t("openrho.conn.own")} onClose={props.onClose} wide>
      <Tabs
        label={t("openrho.conn.own")}
        value={way()}
        options={[
          { value: "address", label: t("openrho.conn.own.address") },
          { value: "command", label: t("openrho.conn.own.command") },
        ]}
        onChange={(next) =>
          change(() => {
            setWay(next)
            setPairs([{ name: "", value: "" }])
          })
        }
      />
      <form
        class="or-form"
        onSubmit={(event) => {
          event.preventDefault()
          const wanted = config()

          if (ready() && wanted) props.add(name().trim(), id(), wanted)
        }}
      >
        <label>
          {t("openrho.conn.own.name")}
          <input
            class="rb-input"
            value={name()}
            placeholder={t("openrho.conn.own.name.example")}
            onInput={(event) => setName(event.currentTarget.value)}
          />
        </label>
        <Show
          when={way() === "address"}
          fallback={
            <label>
              {t("openrho.conn.own.command.label")}
              <input
                class="rb-input rb-mono"
                value={command()}
                placeholder="npx -y my-mcp-server"
                spellcheck={false}
                autocapitalize="off"
                onInput={(event) => change(() => setCommand(event.currentTarget.value))}
              />
            </label>
          }
        >
          <label>
            {t("openrho.conn.own.address.label")}
            <input
              class="rb-input"
              value={address()}
              placeholder="https://mcp.example.com/mcp"
              spellcheck={false}
              autocapitalize="off"
              onInput={(event) => change(() => setAddress(event.currentTarget.value))}
            />
          </label>
        </Show>
        <div class="or-field">
          <span>{t(way() === "address" ? "openrho.conn.own.headers" : "openrho.conn.own.settings")}</span>
          <For each={pairs}>
            {(pair, index) => (
              <span class="or-row or-nowrap">
                <input
                  class="rb-input"
                  value={pair.name}
                  aria-label={t("openrho.conn.own.pair.name")}
                  placeholder={way() === "address" ? "Authorization" : "NAME"}
                  spellcheck={false}
                  onInput={(event) =>
                    change(() => {
                      setPairs(index(), "name", event.currentTarget.value)

                      // The last one filled in brings the next empty one.
                      if (event.currentTarget.value && index() === pairs.length - 1)
                        setPairs(pairs.length, { name: "", value: "" })
                    })
                  }
                />
                <input
                  class="rb-input"
                  type="password"
                  autocomplete="off"
                  value={pair.value}
                  aria-label={t("openrho.conn.own.pair.value")}
                  placeholder={t("openrho.conn.own.pair.value")}
                  onInput={(event) => change(() => setPairs(index(), "value", event.currentTarget.value))}
                />
              </span>
            )}
          </For>
        </div>
        <Show when={way() === "command"}>
          <p class="rb-note">{t("openrho.conn.own.trust")}</p>
        </Show>
        <Show when={clash()}>
          <p class="rb-note or-bad" role="alert">
            {t("openrho.conn.own.taken")}
          </p>
        </Show>
        <Show when={answer()}>
          {(said) => (
            <div class="rb-notice" classList={{ "rb-green": said().good, "rb-red": !said().good }} role="status">
              <span>
                <b>{said().lead}</b> {said().text}
                <Show when={said().raw}>
                  <details>
                    <summary>{t("openrho.conn.details")}</summary>
                    <code class="or-raw">{said().raw}</code>
                  </details>
                </Show>
              </span>
            </div>
          )}
        </Show>
        <div class="or-row">
          <span class="rb-grow" />
          <Button onClick={props.onClose}>{t("openrho.moment.cancel")}</Button>
          <Button busy={testing()} disabled={!config()} onClick={() => void test()}>
            {t(testing() ? "openrho.conn.own.testing" : "openrho.conn.own.test")}
          </Button>
          <Button kind="primary" type="submit" disabled={!ready()}>
            {t("openrho.conn.add.yes")}
          </Button>
        </div>
      </form>
    </Sheet>
  )
}
