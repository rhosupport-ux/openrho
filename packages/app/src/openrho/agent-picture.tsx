import { createResource, For, Show } from "solid-js"
import { createStore } from "solid-js/store"
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import { useServerSDK } from "@/runtime/server/client"
import { useData } from "@/runtime/server/current"
import { formatServerError } from "@/runtime/server/errors"
import { useSettings } from "@/settings/model"
import { showToast } from "@/shell/notifications/toast"
import { useSignedInAs } from "./account"
import { Button, Sheet } from "./kit"
import { smallPicture } from "./look/own-picture"
import { livePrice } from "./market/plugin-facts"
import { readPrices } from "./model-prices"
import { useFolder } from "./use-folder"
import { useT } from "./use-t"

// What this window just chose, so it shows before the server has read the agent's file again. null: taken away.
const [chosen, setChosen] = createStore<Record<string, string | null | undefined>>({})

type Drawing = {
  words?: string
  /** Sent and not yet answered for: the same words sent again are the same order, which is never paid twice. */
  order?: { prompt: string; operation: string }
  busy?: boolean
  drawn?: readonly string[]
  trouble?: string
}

// Per agent and outside the sheet: drawing takes minutes and people close it, and a paid order must not go with it.
const [drawings, setDrawings] = createStore<Record<string, Drawing | undefined>>({})

const reasonOf = (error: unknown) =>
  error instanceof Error ? error.message : String((error as { message?: unknown }).message ?? error)

/**
 * The person's own picture for an agent. An agent of their own keeps it in its file, so every screen and device shows
 * the same; the app's own agents have no file, so theirs stays in this computer's settings.
 */
export function useOwnPicture() {
  const data = useData()
  const folder = useFolder()
  const settings = useSettings()

  return (id: string) => {
    if (chosen[id] !== undefined) return chosen[id] ?? undefined
    const directory = folder()
    const listed = directory ? data.location.agent.list({ directory })?.find((agent) => agent.id === id) : undefined

    return listed?.picture ?? settings.look.now().faces?.[id]
  }
}

function useKeepPicture(id: () => string, own: () => boolean) {
  const t = useT()
  const language = useLanguage()
  const sdk = useServerSDK()
  const settings = useSettings()

  const local = (picture: string | undefined) => {
    const { [id()]: _, ...others } = settings.look.now().faces ?? {}
    settings.look.set({ faces: picture ? { ...others, [id()]: picture } : others })
  }

  return async (picture: string | undefined) => {
    const agentID = id()

    if (!own()) {
      local(picture)
      return setChosen(agentID, picture ?? null)
    }

    try {
      await sdk.api.experimental.agent.picture({ agentID, picture })
      // The file holds it now; an older one kept here would hide a later change made elsewhere.
      local(undefined)
      setChosen(agentID, picture ?? null)
    } catch (error) {
      showToast({
        variant: "error",
        title: t("common.requestFailed"),
        description: formatServerError(error, language.t),
      })
    }
  }
}

const blob = (data: string) => {
  const [head, body] = data.split(",")

  return new Blob([Uint8Array.from(atob(body ?? ""), (char) => char.charCodeAt(0))], {
    type: head?.slice(5).split(";")[0],
  })
}

/** Opened by a tap on the picture: a photo of the person's own, or one drawn with Imagine for credit. */
export function PictureSheet(props: { id: string; own: boolean; onClose: () => void }) {
  const t = useT()
  const sdk = useServerSDK()
  const platform = usePlatform()
  const picture = useOwnPicture()
  const keep = useKeepPicture(
    () => props.id,
    () => props.own,
  )
  const [models] = createResource(() => readPrices(platform.fetch ?? fetch).catch(() => undefined))
  // Another account sees nothing of the one before it: not its words, its pictures or its unanswered order. Kept apart
  // by account, because the sheet is usually closed when the account changes.
  const account = useSignedInAs()
  const key = () => `${account()} ${props.id}`
  const drawing = () => drawings[key()]

  // No price on screen, no paid press.
  const price = () => livePrice("imagine", t, models.latest)

  const use = (file: Blob) =>
    smallPicture(file, 128).then(
      (small) => keep(small).then(props.onClose),
      () => void showToast({ variant: "error", title: t("openrho.look.bad") }),
    )

  const draw = async () => {
    const id = key()
    const who = account()
    const prompt = (drawings[id]?.words ?? "").trim()

    if (!prompt || drawings[id]?.busy || !price()) return

    const last = drawings[id]?.order
    // "In progress" means the cloud is still drawing: the same order is asked after until it is done, which neither
    // draws nor charges again. As on the Tools page, a check lost on the way is made again.
    const send = async (order: { prompt: string; operation: string }) => {
      setDrawings(id, { order })
      let going = false

      for (let lost = 0; ; ) {
        try {
          return await sdk.api.experimental.rhobear.picture(order)
        } catch (error) {
          const reason = reasonOf(error)
          const running = reason.includes("operation_in_progress")
          going ||= running
          lost = running ? 0 : lost + 1

          if (!going || lost > 30 || /operation_failed|operation_not_found|unauthorized/.test(reason)) throw error
          await new Promise((done) => setTimeout(done, 5_000))

          if (account() !== who) throw error
        }
      }
    }
    setDrawings(id, { busy: true, trouble: undefined })

    try {
      const answer = await send(
        last?.prompt === prompt ? { ...last } : { prompt, operation: crypto.randomUUID() },
      ).catch((error: unknown) => {
        // That order failed at the card: nothing was charged and it is never drawn again, so this press orders anew.
        if (!reasonOf(error).includes("operation_failed")) throw error

        return send({ prompt, operation: crypto.randomUUID() })
      })
      setDrawings(id, { order: undefined, drawn: answer.pictures })
    } catch (error) {
      const reason = reasonOf(error)

      if (reason.includes("operation_failed")) setDrawings(id, { order: undefined })
      setDrawings(id, {
        trouble: /unauthorized/.test(reason)
          ? t("openrho.agents.picture.signIn")
          : /allowance_exhausted|bank_window_limited/.test(reason)
            ? t("openrho.agents.picture.credit")
            : t("openrho.agents.picture.failed", { reason }),
      })
    } finally {
      setDrawings(id, { busy: false })
    }
  }

  return (
    <Sheet title={t("openrho.agents.picture")} onClose={props.onClose}>
      <div class="or-row">
        <label class="rb-btn or-face-photo">
          {t("openrho.agents.photo")}
          <input
            type="file"
            accept="image/*"
            aria-label={t("openrho.agents.photo")}
            onChange={(event) => {
              const file = event.currentTarget.files?.[0]
              event.currentTarget.value = ""

              if (file) void use(file)
            }}
          />
        </label>
        <Show when={picture(props.id)}>
          <Button onClick={() => void keep(undefined).then(props.onClose)}>{t("openrho.agents.photo.remove")}</Button>
        </Show>
      </div>
      <form
        class="or-face-draw"
        onSubmit={(event) => {
          event.preventDefault()
          void draw()
        }}
      >
        <b>{t("openrho.agents.picture.draw")}</b>
        <input
          class="rb-input"
          type="text"
          maxlength="2000"
          aria-label={t("openrho.agents.picture.words")}
          placeholder={t("openrho.agents.picture.words")}
          value={drawing()?.words ?? ""}
          onInput={(event) => setDrawings(key(), { words: event.currentTarget.value })}
        />
        <div class="or-row">
          <Button type="submit" kind="primary" busy={drawing()?.busy} disabled={!drawing()?.words?.trim() || !price()}>
            {t("openrho.agents.picture.go")}
          </Button>
          <span class="rb-note">{drawing()?.busy ? t("openrho.agents.picture.drawing") : price()}</span>
        </div>
      </form>
      <Show when={drawing()?.trouble}>
        {(text) => (
          <p class="or-bad" role="alert">
            {text()}
          </p>
        )}
      </Show>
      <Show when={drawing()?.drawn?.length}>
        <p class="rb-note">{t("openrho.agents.picture.pick")}</p>
        <div class="or-face-drawn">
          <For each={drawing()?.drawn}>
            {(src, index) => (
              <button
                type="button"
                aria-label={t("openrho.agents.picture.use", { number: index() + 1 })}
                onClick={() => void use(blob(src))}
              >
                <img src={src} alt="" />
              </button>
            )}
          </For>
        </div>
      </Show>
    </Sheet>
  )
}
