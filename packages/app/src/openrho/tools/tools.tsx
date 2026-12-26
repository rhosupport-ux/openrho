import { createEffect, createResource, createSignal, For, Match, on, Show, Switch, type JSX } from "solid-js"
import TurningModel from "@openrho/session-ui/turning-model"
import { faceOf } from "@/settings/voice/faces"
import { onAccountChange, SignInButton } from "../account"
import { askedPlace, takeWhat } from "../go"
import { Back, Failed, Hero, Lead, Loading, Page, Tag } from "../kit"
import { useRhobear } from "../shared"
import { useT } from "../use-t"
import { MARKS } from "./marks"
import { COMPUTER, isRoom, priceWords, SCREENS, type RoomID, type ToolStates } from "./model"
import { ComputerScreen } from "./computer"
import type { Desk } from "./parts"
import { keepFor } from "./run"
import { ImagineScreen, Make3dScreen, SearchScreen, VisionScreen, VoiceScreen } from "./screens"
import fox from "../market/pictures/imagine.webp"
import dragon from "../market/pictures/shaperho.webp"
import vase from "./pictures/vase.stl?url"
import owl1 from "./pictures/imagine-owl-1.webp"
import owl2 from "./pictures/imagine-owl-2.webp"
import owl3 from "./pictures/imagine-owl-3.webp"
import "./tools.css"

/** The tools as they stand for one account; null when nobody is signed in, or the sign-in has ended. */
type Read = { email: string; states: NonNullable<ToolStates> } | null

/** Our tools as big buttons, each of which opens its own page. */
export function ToolsPlace(props: { close: () => void }) {
  const t = useT()
  const rhobear = useRhobear()
  const wanted = takeWhat()
  const [open, setOpen] = createSignal<RoomID | undefined>(isRoom(wanted) ? wanted : undefined)

  // A room asked for from Places while this page already stands.
  createEffect(
    on(
      askedPlace,
      (asked) => {
        if (asked?.panel !== "tools") return
        const room = takeWhat()

        if (isRoom(room)) setOpen(room)
      },
      { defer: true },
    ),
  )

  const [read, readActions] = createResource(async (_, { value }: { value: Read | undefined }): Promise<Read> => {
    const who = await rhobear.account()
    keepFor(who?.email)

    if (!who) return null

    // When it cannot be read again, what was read for this account still stands.
    const states = await rhobear.tools.list().catch((error) => {
      if (value?.email === who.email) return value.states
      throw error
    })

    return states && { email: who.email, states }
  })

  // Every read of the purse is for one tool's price; this counts up when it has to be read again.
  const [spent, setSpent] = createSignal(0)

  // After each press too: a sign-in that ended, or another account, shows there first.
  const refresh = () => {
    void readActions.refetch()
    setSpent((count) => count + 1)
  }

  onAccountChange(refresh)
  // A resource throws its error when read.
  const known = () => (read.error ? undefined : read.latest)
  const desk = (): Desk => ({ states: known()?.states ?? [], spent: spent(), refresh, back: () => setOpen(undefined) })

  let page: HTMLDivElement | undefined
  createEffect(() => {
    if (open()) page?.querySelector<HTMLElement>("textarea, input:not([type=file])")?.focus()
  })

  const tile = (id: RoomID, standing: JSX.Element) => (
    <button type="button" class="or-tool" data-tool={id} onClick={() => setOpen(id)}>
      {standing}
      <Art id={id} />
      <h3>
        <img src={MARKS[id]} alt="" />
        {t(`openrho.tools.${id}`)}
      </h3>
      <p>{t(`openrho.tools.${id}.line`)}</p>
    </button>
  )

  return (
    <Show
      when={open()}
      keyed
      fallback={
        <div class="or-tools">
          <Lead>{t("openrho.tools.lead")}</Lead>
          <Show when={read.error}>
            <Failed text={t("openrho.tools.failed")} onRetry={refresh} />
          </Show>
          <For each={SCREENS}>
            {(screen) =>
              tile(screen.id, <Standing desk={desk()} screen={screen} signedOut={known() === null} known={!!known()} />)
            }
          </For>
          {tile(COMPUTER, <Tag>{t("openrho.tools.tag.free")}</Tag>)}
        </div>
      }
    >
      {(id) => (
        <div ref={page} class="or-tool-page">
          <Show when={id !== COMPUTER} fallback={<ComputerScreen desk={desk()} close={props.close} />}>
            <Switch>
              <Match when={read.error}>
                <Page>
                  <Back to={t("openrho.tools.back")} onClick={() => setOpen(undefined)} />
                  <Failed text={t("openrho.tools.failed")} onRetry={refresh} />
                </Page>
              </Match>
              <Match when={known() === undefined}>
                <Page>
                  <Loading rows={3} />
                </Page>
              </Match>
              <Match when={known() === null}>
                <Page>
                  <Back to={t("openrho.tools.back")} onClick={() => setOpen(undefined)} />
                  <Hero
                    icon={MARKS[id]}
                    title={t("openrho.tools.out", { name: t(`openrho.tools.${id}`) })}
                    text={t("openrho.tools.out.text")}
                  >
                    <SignInButton />
                  </Hero>
                </Page>
              </Match>
              {/* Keyed: another account gets a new screen, with nothing in it of the one before. */}
              <Match when={known()?.email} keyed>
                <Switch>
                  <Match when={id === "imagine"}>
                    <ImagineScreen desk={desk()} />
                  </Match>
                  <Match when={id === "make3d"}>
                    <Make3dScreen desk={desk()} />
                  </Match>
                  <Match when={id === "voice"}>
                    <VoiceScreen desk={desk()} />
                  </Match>
                  <Match when={id === "search"}>
                    <SearchScreen desk={desk()} />
                  </Match>
                  <Match when={id === "vision"}>
                    <VisionScreen desk={desk()} />
                  </Match>
                </Switch>
              </Match>
            </Switch>
          </Show>
        </div>
      )}
    </Show>
  )
}

/** What each tool makes, as its tile shows it. The owls are one press of Imagine. */
function Art(props: { id: RoomID }) {
  const t = useT()

  return (
    <span class="or-tool-art" classList={{ "or-tool-owls": props.id === "imagine" }} aria-hidden="true">
      <Switch>
        <Match when={props.id === "imagine"}>
          <For each={[owl1, owl2, owl3]}>{(owl) => <img src={owl} alt="" />}</For>
        </Match>
        <Match when={props.id === "make3d"}>
          <Vase />
        </Match>
        <Match when={props.id === "voice"}>
          <For each={["june", "alba", "cal"]}>{(voice) => <img class="or-face" src={faceOf(voice)} alt="" />}</For>
        </Match>
        <Match when={props.id === "search"}>
          <span class="or-tool-field">{t("openrho.tools.search.prompt")}</span>
        </Match>
        <Match when={props.id === "vision"}>
          <img class="or-tool-seen" src={fox} alt="" />
        </Match>
        <Match when={props.id === COMPUTER}>
          <img src={MARKS.computer} alt="" />
        </Match>
      </Switch>
    </span>
  )
}

/** A vase of our own, really turning; a computer that cannot draw it shows a made model's picture. */
function Vase() {
  const [flat, setFlat] = createSignal(false)

  return (
    <Show when={!flat()} fallback={<img class="or-tool-seen" src={dragon} alt="" />}>
      <TurningModel
        class="or-tool-turn"
        label=""
        load={(signal) => fetch(vase, { signal }).then((answer) => answer.arrayBuffer())}
        onFail={() => setFlat(true)}
      />
    </Show>
  )
}

/** What stands on a tile: sign in, not available, or what one use can cost. Nothing while it is not known. */
function Standing(props: { desk: Desk; screen: (typeof SCREENS)[number]; signedOut: boolean; known: boolean }) {
  const t = useT()
  const runs = () => props.desk.states.filter((state) => props.screen.runs.some((tool) => tool === state.tool))
  const ready = () => runs().filter((state) => state.ready)
  const prices = () => ready().flatMap((state) => (state.price === undefined ? [] : [state.price]))

  return (
    <Switch>
      <Match when={props.signedOut}>
        <Tag tone="blue">{t("openrho.tools.tag.signIn")}</Tag>
      </Match>
      <Match when={props.known && ready().length === 0}>
        <Tag tone="amber">{t("openrho.tools.tag.off")}</Tag>
      </Match>
      <Match when={prices().length > 0}>
        <Tag>{t("openrho.tools.tag.price", { price: priceWords(Math.max(...prices())) })}</Tag>
      </Match>
    </Switch>
  )
}
