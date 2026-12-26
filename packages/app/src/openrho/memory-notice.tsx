import { createResource, createSignal, For, onCleanup, onMount, Show } from "solid-js"
import type { ExperimentalMachineMemoryGetOutput } from "@openrho/client/promise"
import { useLanguage } from "@/runtime/i18n/language"
import { useServerSDK } from "@/runtime/server/client"
import { useServer } from "@/runtime/server/current"
import { ServerConnection, useServers } from "@/runtime/server/registry"
import { showToast } from "@/shell/notifications/toast"
import { goTo } from "./go"
import { Button } from "./kit"
import {
  holders,
  holdsBack,
  initial,
  news,
  nextReadAt,
  notice,
  reads,
  transition,
  type MemoryLowState,
} from "./memory-low"
import { thisComputer } from "./model"
import { useOffers } from "./offers"
import { useRhobear } from "./shared"
import { useT } from "./use-t"
import "./openrho.css"

const GIB = 1024 * 1024 * 1024

/** A server has to hold at least this much for the shop to list it (servers/marketplace/catalog.ts). */
const SMALLEST_SERVER_GB = 2

/** When the engine last let go of what was already said; the card comes and goes with each chat. */
let said = 0

/**
 * One quiet card over the box while this computer runs out of memory and chats are working: how much is left, and the
 * ways out. Nothing at work is stopped, moved or bought by itself, and no chat is promised a move that does not exist yet.
 *
 * It reads the engine every ten seconds at the soonest, and not at all while the window is hidden and nothing runs.
 */
export function MemoryNotice() {
  const sdk = useServerSDK()
  const language = useLanguage()
  const server = useServer()
  const [state, setState] = createSignal<MemoryLowState>(initial)
  const [snapshot, setSnapshot] = createSignal<ExperimentalMachineMemoryGetOutput>()
  let timer: ReturnType<typeof setTimeout> | undefined
  let last = 0
  let gone = false

  // Another computer's memory is not this card's: a server it suggests would not help that one.
  const here = () => thisComputer(server.conn, ServerConnection.http(server.conn)?.url)

  const look = async () => {
    const hidden = document.visibilityState === "hidden"
    const quiet = !reads({ hidden, working: snapshot()?.working ?? 0 }) && snapshot() !== undefined

    // Another computer's memory is not this card's, and nothing runs while the window is hidden, so nothing is read.
    // The first read of this computer is taken whatever, to learn what runs.
    if (quiet || !here()) return again()

    last = Date.now()
    const answer = await sdk.api.experimental.machineMemory.get().catch(() => undefined)

    if (gone) return

    if (answer) {
      const letGo = answer.letGo

      if (letGo && news(letGo, said, last)) {
        said = letGo.at
        showToast(
          language.plural("openrho.memory.letGo", letGo.helpers, {
            left: gigabytes(letGo.available, language.intl()),
          }),
        )
      }

      setSnapshot(answer)
      setState((now) => transition(now, { type: "read", reading: { at: last, ...answer } }))
    }

    again()
  }

  const again = () => {
    clearTimeout(timer)
    timer = setTimeout(() => void look(), Math.max(0, nextReadAt(last) - Date.now()))
  }

  onMount(() => {
    void look()
    // Coming back to the window looks again, never sooner than the ten seconds the card keeps between reads.
    const shown = () => document.visibilityState === "visible" && again()
    document.addEventListener("visibilitychange", shown)
    onCleanup(() => {
      gone = true
      clearTimeout(timer)
      document.removeEventListener("visibilitychange", shown)
    })
  })

  return (
    <Show when={here() && notice(state(), snapshot()?.working ?? 0)}>
      <Show when={snapshot()} keyed>
        {(answer) => (
          <MemoryWays snapshot={answer} close={() => setState((now) => transition(now, { type: "closed" }))} />
        )}
      </Show>
    </Show>
  )
}

/** What is left, in GB of this computer's memory: 1.2 GB, and 16 GB rather than 16.0 GB. */
function gigabytes(bytes: number, locale: string) {
  const size = bytes / GIB

  return size >= 10
    ? Math.round(size).toLocaleString(locale)
    : size.toLocaleString(locale, { maximumFractionDigits: 1 })
}

/**
 * Where the ways out come from: what the account rents and which other computers are paired, read only while the card
 * stands, and the live shop's sizes, never a price written down here.
 */
function MemoryWays(props: { snapshot: ExperimentalMachineMemoryGetOutput; close: () => void }) {
  const rhobear = useRhobear()
  const servers = useServers()
  const [offers] = useOffers()
  const [rented] = createResource(() => rhobear.servers().catch(() => null))

  const paired = () => servers.list.find((conn) => !servers.local(conn))

  const name = () => {
    const other = paired()

    return rented.latest?.servers.at(0)?.tier ?? (other ? servers.label(other) : undefined)
  }

  const size = () => {
    const own = props.snapshot.chats.reduce((all, chat) => all + chat.bytes, 0)
    // What the chats hold when this computer can tell; else what the whole computer uses now.
    const used = own > 0 ? own : props.snapshot.total - props.snapshot.available

    return Math.max(SMALLEST_SERVER_GB, Math.ceil(used / GIB))
  }

  // The smallest server of the live list that holds what these chats hold now; the biggest one when none does.
  const offer = () => {
    // A list that could not be read throws at whoever reads it; the shop then opens for the size alone.
    const list = offers.state === "errored" ? [] : (offers.latest ?? [])

    const fits = list
      .filter((row) => row.memoryGb >= size())
      .toSorted((left, right) => left.memoryGb - right.memoryGb || left.priceMonthly - right.priceMonthly)

    return fits[0] ?? list.toSorted((left, right) => right.memoryGb - left.memoryGb)[0]
  }

  return (
    <MemoryLowCard
      working={props.snapshot.working}
      chats={holders(props.snapshot.chats)}
      available={props.snapshot.available}
      total={props.snapshot.total}
      server={name()}
      getServer={() => goTo("servers", `memory:${offer()?.memoryGb ?? size()}`)}
      use={() => goTo("machines")}
      close={props.close}
    />
  )
}

/** The card itself: the words and the ways out, with nothing of its own to read. */
export function MemoryLowCard(props: {
  working: number
  available: number
  total: number
  /** The chats that hold the most. */
  chats?: readonly { readonly title: string; readonly bytes: number }[]
  /** The server or other computer to go on with, when there is one. */
  server?: string
  getServer: () => void
  use: () => void
  close: () => void
}) {
  const t = useT()
  const language = useLanguage()

  return (
    <div class="rb-app rb-card rb-pad openrho-memory" data-component="openrho-memory" role="status">
      <div class="rb-grow openrho-memory-words">
        <b>{t("openrho.memory.low.title")}</b>
        <small>
          {language.plural("openrho.memory.low.left", props.working, {
            left: gigabytes(props.available, language.intl()),
            total: gigabytes(props.total, language.intl()),
          })}
        </small>
        <For each={props.chats}>
          {(chat) => (
            <small>
              {t("openrho.memory.low.chat", { name: chat.title, size: gigabytes(chat.bytes, language.intl()) })}
            </small>
          )}
        </For>
        <Show when={holdsBack(props.total, props.available)}>
          <small>{t("openrho.memory.low.waits")}</small>
        </Show>
      </div>
      <div class="openrho-memory-ways">
        <Show
          when={props.server}
          fallback={
            <Button kind="primary" small onClick={() => props.getServer()}>
              {t("openrho.memory.low.getServer")}
            </Button>
          }
        >
          {(named) => (
            <Button kind="primary" small onClick={() => props.use()}>
              {t("openrho.memory.low.use", { name: named() })}
            </Button>
          )}
        </Show>
        <Button kind="plain" small onClick={() => props.close()}>
          {t("common.dismiss")}
        </Button>
      </div>
    </div>
  )
}
