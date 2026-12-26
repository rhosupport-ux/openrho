import type { PermissionRequest } from "@openrho/client/promise"
import { Guard } from "@openrho/schema/guard"
import { Option, Schema } from "effect"
import { createEffect, createMemo, createSignal, For, on, onCleanup, onMount, Show } from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"
import { useServerSDK } from "@/runtime/server/client"
import { useData } from "@/runtime/server/current"
import { useAgentName } from "../agent-name"
import { lines as bigLines, type Words } from "./big"
import { Button, Glyph, Toggle } from "../kit"
import { useT } from "../use-t"
import { providerName } from "../who-pays"
import { changeLines } from "./changes"
import { clockTime, useNow } from "./state"
import { GLYPH, lastName, letter, panelName, shownCode, undo, wants, wantsTool, whereItIs, withTool } from "./words"
import "./guard.css"

/** This many changed lines show at once; the rest on a press. */
const LINES = 6

const decodeQuestion = Schema.decodeUnknownOption(Guard.Question)

export type GuardReply = {
  decision: "once" | "always" | "reject"
  message?: string
  scope?: Guard.Scope
  level?: Guard.Level
}

/** A key or a click made while the card was still coming up was meant for what was there before. */
const SETTLE_MS = 700
const HOLDS = ["Shift", "Control", "Alt", "AltGraph", "Meta", "CapsLock"]

/** The one question an agent's big thing waits for: what, where, why, whether it can be undone, and the four answers. */
export function GuardCard(props: {
  request: PermissionRequest
  /** The name of the computer the chat runs on, when that is not this one. */
  computer?: string | undefined
  responding: boolean
  onReply: (reply: GuardReply) => void
  /** The person wants another model: its list opens when the message box is back. */
  onChooseModel: () => void
}) {
  const t = useT()
  const sdk = useServerSDK()
  const data = useData()
  const name = useAgentName()
  const language = useLanguage()
  const now = useNow()
  const number = (value: number) => new Intl.NumberFormat(language.intl()).format(value)
  const [view, setView] = createSignal<"ask" | "always" | "no">("ask")
  const [word, setWord] = createSignal("")
  const [picked, setPicked] = createSignal<Guard.Scope>()
  const [level, setLevel] = createSignal<Guard.Level>()
  const [live, setLive] = createSignal<boolean>()
  const [whole, setWhole] = createSignal(false)
  let box!: HTMLDivElement
  let shown = Date.now()
  /** The control the person went to, by Tab, arrow or mouse. Enter presses this one and no other. */
  let chosen: HTMLElement | null = null
  /** When the "no" field came up, or a word was last typed in it. */
  let wrote = 0

  /**
   * The way Tab and the arrows go: No first, then what is asked, which presses nothing, then what allows nothing, and
   * "yes, once" last. So a Tab or two typed on for the message box, with Enter behind them, never say yes.
   */
  const way = () => {
    const all = [...box.querySelectorAll<HTMLElement>("button:not(:disabled), input")]

    if (view() === "no") return all
    const answers = all.filter((item) => item.dataset.answer)
    const safe = answers.filter((item) => ["4", "Esc"].includes(item.dataset.answer!))
    const rest = answers.filter((item) => !safe.includes(item)).reverse()

    return [...safe, box.querySelector<HTMLElement>("h2")!, ...all.filter((item) => !answers.includes(item)), ...rest]
  }

  /** Coming in from elsewhere lands on No too: it is the only one the browser's own Tab finds. */
  const stops = () => {
    if (box.isConnected) way().forEach((item, index) => (item.tabIndex = index ? -1 : 0))
  }

  const letGo = () => {
    chosen = null
    const at = document.activeElement

    // The card itself waits for the keys, unless somebody types elsewhere.
    if (!at || at === document.body || box.contains(at)) box.focus({ preventScroll: true })
  }

  const question = createMemo(() => Option.getOrUndefined(decodeQuestion(props.request.metadata?.guard)))
  const first = () => question()?.findings[0]

  /** What a big job will use, when the question is about one. */
  const big = () => (first()?.kind === "big" ? first()?.big : undefined)

  /** Added once is added: only yes and no make sense. */
  const adds = () => ["install.connector", "install.connector.on"].includes(first()?.say ?? "")

  /** The name a model is shown by, from its `providerID/modelID`; the id itself where the catalog does not know it. */
  const modelName = () => {
    const ref = big()?.model

    if (ref === undefined) return undefined
    const at = ref.indexOf("/")
    const providerID = at === -1 ? "" : ref.slice(0, at)
    const id = at === -1 ? ref : ref.slice(at + 1)

    return modelNamed(providerID, id)
  }

  /** The provider a person's own key is at, by the name they know it by. */
  const keyName = (id: string | undefined) => {
    if (id === undefined) return "RHOBEAR"
    const known = providerNamed(id)

    if (known !== id) return known

    // An id the catalog does not know yet still reads as a name, not as a setting.
    return id.charAt(0).toUpperCase() + id.slice(1)
  }

  /** The lines of a big job: how many, what it makes, what it costs, which purse pays and what is left. */
  const bigRows = (facts: Guard.Big) => {
    const words: Words = { t, number }

    const model = modelName()

    if (model !== undefined) words.model = model

    if (facts.provider !== undefined) words.provider = keyName(facts.provider)

    if (props.computer !== undefined) words.computer = props.computer

    return bigLines(facts, words)
  }

  const server = () => question()?.findings.find((item) => item.kind === "server")
  const asker = () => panelName(t, props.request.metadata) ?? name(data.session.get(props.request.sessionID)?.agent)
  const looks = () => server()?.level !== "change"
  const far = () => level() ?? (looks() ? "look" : "change")
  const isLive = () => live() ?? server()?.live === true
  /** Whose model reads the person's own mail, key file or a server's content, the first time in a chat. */
  const secret = () => question()?.private
  /** The whole question is that one, with nothing else to allow: yes, or another model. */
  const only = () => !!secret() && !first()

  // A changed question on the same card starts over.
  createEffect(
    on(
      () => props.request.id,
      () => {
        shown = Date.now()
        setView("ask")
        letGo()
        setWord("")
        setPicked(undefined)
        setLevel(undefined)
        setLive(undefined)
        setWhole(false)
      },
    ),
  )

  const scopes = createMemo((): readonly Guard.Scope[] => {
    const asked = question()

    // A rule of the person's own asks without the guard: its "always" is saved as the pattern it shows.
    if (!asked) return []

    if (server() && asked.findings.length === 1) return far() === "look" || !isLive() ? ["server"] : []

    return asked.always.filter((scope) => scope !== "chat")
  })

  const scope = () => picked() ?? scopes()[0]
  const mayAlways = () => scopes().length > 0 || (!question() && !!props.request.save?.length)

  // The names the message box shows for them; an id only for one this computer no longer lists.
  const at = () => ({ directory: question()?.folder ?? "" })

  const modelNamed = (provider: string, id: string) =>
    (data.location.model.list(at()) ?? data.location.model.list())?.find(
      (row) => row.providerID === provider && row.id === id,
    )?.name ?? id

  const providerNamed = (id: string) => {
    const found = (data.location.provider.list(at()) ?? data.location.provider.list())?.find((row) => row.id === id)

    return found ? providerName(found) : id
  }

  /** Whose model reads it: the whole title when nothing else is asked, a line of its own under another question. */
  const whose = () => {
    const own = secret()

    if (!own) return ""
    const what = t(`openrho.guard.private.${own.what}`)
    const model = own.model ? modelNamed(own.provider, own.model) : ""
    const provider = own.provider ? providerNamed(own.provider) : ""

    return model && provider
      ? t("openrho.guard.private.title", { what, model, provider })
      : t("openrho.guard.private.unknown", { what })
  }

  // The next value of a setting is asked for again, so a yes for this chat would promise what it does not keep.
  // Money is asked each time, so nothing that spends offers it either; nor does a big job without a whole price.
  const mayChat = () =>
    !!question() &&
    !question()!.findings.every((item) => item.key.startsWith("setting:")) &&
    !question()!.findings.some((item) => item.kind === "money" || (item.kind === "big" && !Guard.holds(item.big)))

  const title = () => {
    const item = first()

    if (item?.kind === "big") return t("openrho.guard.big.title", { name: asker() })

    if (item) return t("openrho.guard.wants", { name: asker(), thing: wants(t, item, props.computer) })

    if (secret()) return whose()

    return t("openrho.guard.wants", { name: asker(), thing: wantsTool(t, props.request) })
  }

  const rows = createMemo(() => {
    const asked = question()
    const item = first()
    const list: { name: string; text: string; warn?: boolean }[] = []
    const { automation, running, code } = props.request.metadata ?? {}

    if (typeof automation === "string")
      list.push({
        name: t("openrho.guard.row.for"),
        text: t(`openrho.guard.auto.${running ? "now" : code ? "alone" : "again"}`, { name: automation }),
      })

    const why = props.request.action === "call" ? props.request.metadata?.why : undefined

    if (typeof why === "string") list.push({ name: t("openrho.guard.row.why"), text: why })

    if (!asked || !item) return list
    const where = whereItIs(t, asked, props.computer)

    if (where) list.push({ name: t("openrho.guard.row.where"), text: where })

    if (item.kind === "big" && item.big !== undefined) {
      list.push(...bigRows(item.big))

      // The card is the whole question: a write beside the paid call is shown too, not only granted unseen.
      for (const more of asked.findings.slice(1))
        list.push({ name: t("openrho.guard.row.also"), text: wants(t, more, props.computer) })

      if (asked.why) list.push({ name: t("openrho.guard.row.why"), text: asked.why })

      return list
    }

    if (item.kind === "connector" || item.kind === "money") {
      for (const line of letter(props.request.metadata?.input))
        list.push({ name: t(`openrho.guard.row.${line.row}`), text: line.text })

      if (item.kind === "connector") list.push({ name: t("openrho.guard.row.with"), text: withTool(item) })
    }

    if (item.kind === "server" && item.user) list.push({ name: t("openrho.guard.row.as"), text: item.user })

    for (const more of asked.findings.slice(1))
      list.push({ name: t("openrho.guard.row.also"), text: wants(t, more, props.computer) })

    if (asked.why) list.push({ name: t("openrho.guard.row.why"), text: asked.why })
    const back = undo(t, item)

    if (back) list.push({ name: t("openrho.guard.row.undo"), text: back.text, warn: back.no })

    return list
  })

  // A ring's resource is the agent's inner id: the title and the why say all there is.
  const command = () => (props.request.action === "call" ? undefined : shownCode(question(), props.request))
  const changes = createMemo(() => changeLines(props.request.metadata))

  const allows = () =>
    props.request.action === "call"
      ? t("openrho.guard.callYou.allowed", { name: asker() })
      : (question()
          ?.findings.map((item) =>
            item.kind === "server" ? `${item.allows} (${t(`openrho.guard.far.${far()}`)})` : item.allows,
          )
          .join(", ") ?? props.request.save?.join(", "))

  // Another face of the card is another question: nothing is chosen on it yet.
  createEffect(
    on(view, (face) => {
      wrote = Date.now()

      if (face !== "no") letGo()
    }),
  )

  createEffect(
    on([view, question, mayAlways, () => props.responding, () => props.request.id], () => queueMicrotask(stops)),
  )

  const reply = (input: GuardReply) => {
    if (props.responding) return
    props.onReply({ ...input, ...(server() && input.decision !== "reject" ? { level: far() } : {}) })
  }

  const once = () => reply({ decision: "once" })
  const chat = () => reply({ decision: "always", scope: "chat" })

  const always = () => {
    if (!mayAlways()) return

    if (view() === "ask") return setView("always")
    reply({ decision: "always", ...(question() ? { scope: scope() } : {}) })
  }

  const no = () => {
    // Without a connector the work goes on: there is nothing else to say.
    if (view() !== "no" && !adds()) return setView("no")
    reply({ decision: "reject", ...(word().trim() ? { message: word().trim() } : {}) })
  }

  // This run goes on with the model it began with, so the answer to it is no; the next message goes to the one chosen.
  const chooseModel = () => {
    if (props.responding) return
    reply({ decision: "reject" })
    props.onChooseModel()
  }

  // The message box goes while the card is open, so what a person was typing lands here. Only Enter answers, and only on
  // a control the person went to; every other key lets the choice go.
  onMount(() => {
    const typesIn = (target: EventTarget | null) =>
      target instanceof HTMLElement && !!target.closest("input, textarea, select, [contenteditable=true]")

    const go = (item: HTMLElement) => {
      item.focus()
      chosen = item
    }

    const press = (event: KeyboardEvent) => {
      if (event.defaultPrevented || !box.isConnected || box.closest("[inert]")) return
      const target = event.target
      const mine = target instanceof Node && box.contains(target)

      // Someone is typing somewhere else, stands on another control, or a window lies over the chat.
      if (!mine && (target !== document.body || document.querySelector("[role=dialog], [role=menu]"))) return

      if (HOLDS.includes(event.key)) return
      const early = event.repeat || Date.now() - shown < SETTLE_MS
      const plain = !event.ctrlKey && !event.metaKey && !event.altKey && !event.isComposing

      if (event.key === "Escape") {
        if (view() === "ask" || early || !plain) return
        event.preventDefault()
        event.stopPropagation()
        setView("ask")

        return
      }

      if (event.key === "Enter") {
        // In the field: nothing in its first moment, and no words that are still being typed.
        const ready = typesIn(target) ? Date.now() - wrote >= SETTLE_MS : chosen === target && target !== box

        if (mine && (early || !plain || event.shiftKey || !ready)) event.preventDefault()

        return
      }

      if (typesIn(target) && event.key !== "Tab") {
        wrote = Date.now()

        return
      }

      const tab = event.key === "Tab"

      if (!plain || !(tab || (mine && event.key.startsWith("Arrow")))) {
        // A space presses a button and scrolls a page; here it is the rest of a sentence.
        if (mine && event.key === " ") event.preventDefault()

        return letGo()
      }

      if (early) return event.preventDefault()
      const items = way()
      const at = chosen && chosen === target ? items.indexOf(chosen) : typesIn(target) ? 0 : -1
      // An arrow picks in a list of suggestions as well, so it only ever goes to No: Tab alone walks on.
      const next = at < 0 || !tab ? items[0] : items[at + (event.shiftKey ? -1 : 1)]

      if (next) {
        event.preventDefault()

        return go(next)
      }

      // Past either end the browser's own Tab leaves the card, which must not lead back into it.
      items.forEach((item) => (item.tabIndex = -1))
      setTimeout(stops)
    }

    // The focus can come here by itself, when the message box goes or the window comes back: that chooses nothing.
    const arrive = (event: FocusEvent) => {
      if (event.target !== chosen) chosen = null

      if (event.target instanceof HTMLElement && ["4", "Esc"].includes(event.target.dataset.answer ?? ""))
        chosen = event.target
    }

    const leave = () => (chosen = null)

    const point = (event: PointerEvent) => {
      if (Date.now() - shown < SETTLE_MS || !(event.target instanceof Element)) return
      const button = event.target.closest<HTMLElement>("button, input")
      queueMicrotask(() => (chosen = button))
    }

    // The mouse waits as well: a click on its way to something else must not meet an answer that has just come up.
    const click = (event: MouseEvent) => {
      if (Date.now() - shown >= SETTLE_MS) return
      event.preventDefault()
      event.stopPropagation()
    }

    letGo()
    stops()
    window.addEventListener("keydown", press, true)
    box.addEventListener("focusin", arrive)
    box.addEventListener("focusout", leave)
    box.addEventListener("pointerup", point, true)
    box.addEventListener("click", click, true)
    onCleanup(() => window.removeEventListener("keydown", press, true))
  })

  return (
    <div
      ref={box}
      tabindex="-1"
      style={{ outline: "none" }}
      class="rb-app or-guard"
      data-component="openrho-guard"
      data-kind="permission"
      data-view={view()}
      role="group"
      aria-label={title()}
      aria-description={t("openrho.guard.keys")}
    >
      <div class="or-guard-top">
        <Glyph name={props.request.action === "call" ? "handset" : (GLYPH[first()?.kind ?? "hidden"] ?? "eye")} />
        <h2 tabindex="-1">{title()}</h2>
        <Show when={question()?.asked}>
          {(asked) => (
            <span class="or-guard-wait">{t("openrho.guard.waits", { time: clockTime(now() - asked()) })}</span>
          )}
        </Show>
      </div>
      <Show when={props.request.message && !question()}>
        <p class="or-guard-note">{props.request.message}</p>
      </Show>
      <Show when={command()}>{(text) => <code class="or-guard-code">{text()}</code>}</Show>
      <Show when={changes().length}>
        <div class="or-guard-code or-guard-changes" role="group" aria-label={t("openrho.guard.changes")}>
          <For each={whole() ? changes() : changes().slice(0, LINES)}>
            {(line) => (
              <div data-kind={line.kind}>
                <Show when={line.kind !== "file"}>
                  <span aria-label={t(`openrho.guard.changes.${line.kind}`)}>{line.kind === "added" ? "+" : "−"}</span>
                </Show>
                {line.text}
              </div>
            )}
          </For>
        </div>
        <Show when={changes().length > LINES}>
          <button type="button" class="or-guard-more" aria-expanded={whole()} onClick={() => setWhole(!whole())}>
            {whole()
              ? t("openrho.guard.changes.fewer")
              : t("openrho.guard.changes.all", { count: String(changes().length) })}
          </button>
        </Show>
      </Show>
      <Show when={secret()}>
        <div class="or-guard-private">
          <Show when={!only()}>
            <p class="or-guard-note">{whose()}</p>
          </Show>
          <p class="or-guard-note">{t("openrho.guard.private.why")}</p>
        </div>
      </Show>
      <Show when={rows().length}>
        <dl class="or-guard-rows">
          <For each={rows()}>
            {(row) => (
              <>
                <dt>{row.name}</dt>
                <dd classList={{ "or-guard-warn": row.warn }}>{row.text}</dd>
              </>
            )}
          </For>
        </dl>
      </Show>

      <Show when={view() !== "no" && server()}>
        <div class="or-guard-far" role="radiogroup" aria-label={t("openrho.guard.far")}>
          <For each={["look", "change"] as const}>
            {(value) => (
              <button
                type="button"
                role="radio"
                aria-checked={far() === value}
                data-level={value}
                onClick={() => {
                  setLevel(value)
                  setView("ask")
                }}
              >
                <b>{t(`openrho.guard.far.${value}`)}</b>
                <small>
                  {value === "look"
                    ? t(looks() ? "openrho.guard.far.look.text" : "openrho.guard.far.look.stops", { name: asker() })
                    : t(isLive() ? "openrho.guard.far.change.live" : "openrho.guard.far.change.text")}
                </small>
              </button>
            )}
          </For>
        </div>
      </Show>

      <Show when={view() === "always"}>
        <Show when={scopes().length}>
          <div class="or-guard-scopes" role="radiogroup" aria-label={t("openrho.guard.where")}>
            <For each={scopes()}>
              {(value) => (
                <button type="button" role="radio" aria-checked={scope() === value} onClick={() => setPicked(value)}>
                  <i />
                  {t(`openrho.guard.scope.${value}`, { computer: props.computer ?? t("openrho.guard.thisComputer") })}
                  <small>
                    {value === "folder"
                      ? lastName(question()?.folder ?? "")
                      : value === "everywhere"
                        ? ""
                        : (first()?.target ?? "")}
                  </small>
                </button>
              )}
            </For>
          </div>
        </Show>
        <p class="or-guard-note">
          {t("openrho.guard.allowed")} <b>{allows()}</b>. {t("openrho.guard.takeBack")}
        </p>
      </Show>

      <Show when={view() === "ask"}>
        <Show
          when={only()}
          fallback={
            <div class="or-guard-answers">
              <Answer
                key="1"
                main
                disabled={props.responding}
                onClick={once}
                text={t(
                  big()
                    ? "openrho.guard.big.go"
                    : adds()
                      ? first()?.say === "install.connector"
                        ? "openrho.guard.app.yes"
                        : "openrho.guard.app.on"
                      : "openrho.guard.once",
                )}
              />
              <Show
                when={big()}
                fallback={
                  <>
                    <Show when={mayChat() && !adds()}>
                      <Answer key="2" disabled={props.responding} onClick={chat} text={t("openrho.guard.chat")} />
                    </Show>
                    <Show when={!adds()}>
                      <Answer
                        key="3"
                        disabled={props.responding || !mayAlways()}
                        onClick={always}
                        text={t("openrho.guard.always")}
                        more={t(mayAlways() ? "openrho.guard.always.more" : "openrho.guard.always.never")}
                      />
                    </Show>
                    <Answer
                      key="4"
                      disabled={props.responding}
                      onClick={no}
                      text={t("openrho.guard.no")}
                      more={t(adds() ? "openrho.guard.app.without" : "openrho.guard.no.more")}
                    />
                  </>
                }
              >
                <Show when={mayChat()}>
                  <Answer key="2" disabled={props.responding} onClick={chat} text={t("openrho.guard.big.chat")} />
                </Show>
                <Answer
                  key="4"
                  disabled={props.responding}
                  onClick={no}
                  text={t("openrho.guard.big.stop")}
                  more={t("openrho.guard.no.more")}
                />
              </Show>
              <Show when={secret()}>
                <Answer
                  key="5"
                  disabled={props.responding}
                  onClick={chooseModel}
                  text={t("openrho.guard.private.choose")}
                />
              </Show>
            </div>
          }
        >
          <div class="or-guard-answers">
            <Answer key="1" main disabled={props.responding} onClick={once} text={t("openrho.guard.private.yes")} />
            <Answer
              key="2"
              disabled={props.responding}
              onClick={chooseModel}
              text={t("openrho.guard.private.choose")}
            />
            <Answer
              key="4"
              disabled={props.responding}
              onClick={no}
              text={t("openrho.guard.no")}
              more={t("openrho.guard.no.more")}
            />
          </div>
        </Show>
      </Show>
      <Show when={view() === "always"}>
        <div class="or-guard-answers">
          <Answer
            key="3"
            main
            disabled={props.responding}
            onClick={always}
            text={scope() ? t(`openrho.guard.always.${scope()!}`) : t("openrho.guard.always")}
          />
          <Answer key="Esc" onClick={() => setView("ask")} text={t("openrho.guard.back")} />
        </div>
      </Show>
      <Show when={view() === "no"}>
        <form
          class="or-guard-no"
          onSubmit={(event) => {
            event.preventDefault()
            no()
          }}
        >
          <input
            ref={(element) => queueMicrotask(() => element.focus())}
            class="rb-input"
            value={word()}
            aria-label={t("openrho.guard.no.word")}
            placeholder={t("openrho.guard.no.word")}
            onInput={(event) => setWord(event.currentTarget.value)}
          />
          <Button kind="primary" type="submit" disabled={props.responding}>
            {t(word().trim() ? "openrho.guard.no.do" : big() ? "openrho.guard.big.stop" : "openrho.guard.no")}
          </Button>
          <Button onClick={() => setView("ask")}>{t("openrho.guard.back")}</Button>
        </form>
      </Show>

      <Show when={view() === "ask" && server()?.target}>
        {(host) => (
          <div class="or-guard-live">
            <span>{t("openrho.guard.live")}</span>
            <Toggle
              on={isLive()}
              label={t("openrho.guard.live")}
              onChange={(value) => {
                setLive(value)
                void sdk.api.guard.server({ host: host(), live: value }).catch(() => setLive(undefined))
              }}
            />
            <Show when={isLive()}>
              <span>{t("openrho.guard.live.on")}</span>
            </Show>
          </div>
        )}
      </Show>
    </div>
  )
}

function Answer(props: {
  key: string
  text: string
  more?: string
  main?: boolean
  disabled?: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      data-answer={props.key}
      classList={{ "rb-metal": props.main }}
      data-main={props.main ? "" : undefined}
      disabled={props.disabled}
      onClick={() => props.onClick()}
    >
      {props.text}
      <Show when={props.more}>
        <small>{props.more}</small>
      </Show>
    </button>
  )
}
