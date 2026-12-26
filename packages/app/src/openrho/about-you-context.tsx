import { Schema } from "effect"
import { createEffect, createMemo, createResource, createSignal, on, onCleanup, useContext } from "solid-js"
import { createSimpleContext } from "@openrho/ui/context"
import { timelinePresets } from "@openrho/session-ui/timeline/detail"
import { Profile, type Fields } from "@openrho/schema/rho-profile"
import { ServerConnection, useServers } from "@/runtime/server/registry"
import { useGlobal } from "@/runtime/server/runtime"
import { type ThinkingMode, useSettings } from "@/settings/model"
import { isRetryableCatalogError } from "@/providers/catalog/retry"
import { answered, transferAnswers, fieldsFor } from "./about-you-model"

const browserKey = "openrho:about-you"

const RETRY_MS = 2_000

const seenKey = (account: string | null) => `${browserKey}:seen:${account ?? "device"}`

const decode = Schema.decodeUnknownSync(Profile)

type Snapshot = { account: string | null; profile: Profile | null; device: Profile | null }

function browserProfile(): Profile | null {
  const raw = localStorage.getItem(browserKey)

  return raw ? decode(JSON.parse(raw)) : null
}

function saveBrowserProfile(prior: Profile | null, fields: Fields | null): Snapshot {
  if ((browserProfile()?.revision ?? null) !== (prior?.revision ?? null)) {
    throw new Error("Your answers changed in another window.")
  }

  if (!fields) {
    localStorage.removeItem(browserKey)

    return { account: null, profile: null, device: null }
  }

  const old = fieldsFor(prior)
  const role = fields.role === undefined ? (old.role ?? null) : fields.role

  const record: Profile = {
    role,
    role_other:
      role === "other"
        ? fields.role_other === undefined
          ? (old.role_other ?? null)
          : fields.role_other?.trim() || null
        : null,
    view_mode: fields.view_mode === undefined ? (old.view_mode ?? null) : fields.view_mode,
    answers: { openrho: { ...prior?.answers.openrho, ...fields.answers } },
    answered_at: new Date().toISOString(),
    asked_by_app: "openrho",
    revision: crypto.randomUUID(),
  }

  localStorage.setItem(browserKey, JSON.stringify(record))

  return { account: null, profile: record, device: null }
}

const about = createSimpleContext({
  name: "AboutYou",
  init: () => {
    const servers = useServers()
    const global = useGlobal()
    const settings = useSettings()
    const seen = new Set<string>()
    // Settings asks for the first minute again; the welcome at the app's root plays it.
    const [replaying, setReplaying] = createSignal(false)
    // Just look around keeps the real sample up until the person asks for a chat of their own.
    const [looking, setLooking] = createSignal(false)

    // Asked once on this computer is asked once: someone who skipped and then signs in is not a newcomer again.
    const hasSeen = (account: string | null) =>
      [seenKey(account), seenKey(null)].some((key) => {
        try {
          return seen.has(key) || localStorage.getItem(key) === "1"
        } catch {
          return seen.has(key)
        }
      })

    const markSeen = (account: string | null) => {
      for (const key of [seenKey(account), seenKey(null)]) {
        seen.add(key)

        try {
          localStorage.setItem(key, "1")
        } catch {
          /* Still remembered for the current window. */
        }
      }
    }

    const target = createMemo(() => servers.list.find(servers.current))

    const source = createMemo(() => {
      if (!servers.hydrated()) return undefined
      const connection = target()

      if (!connection) return "browser" as const

      return global.serverCtx(ServerConnection.key(connection))?.sdk.api.experimental.rhobear.profile
    })

    const [result, { mutate, refetch }] = createResource(
      source,
      async (transport): Promise<{ transport: typeof transport; snapshot: Snapshot | null }> => {
        if (transport === "browser") {
          return { transport, snapshot: { account: null, profile: browserProfile(), device: null } }
        }

        return { transport, snapshot: await transport.get() }
      },
    )

    const current = () => {
      const loaded = result.state === "ready" ? result() : undefined

      return loaded?.transport === source() ? loaded : undefined
    }

    const snapshot = () => current()?.snapshot

    const refresh = () => {
      if (source() && !result.loading) void refetch()
    }

    // The engine may be replaced while it is asked, on a slow first start: ask again once it is back, or a newcomer
    // never sees the first questions.
    createEffect(() => {
      const connection = target()

      if (result.state !== "errored" || !connection || !isRetryableCatalogError(result.error)) return

      if (global.serverCtx(ServerConnection.key(connection))?.sdk.connection.status() !== "connected") return
      const timer = setTimeout(refresh, RETRY_MS)
      onCleanup(() => clearTimeout(timer))
    })

    const onStorage = (event: StorageEvent) => {
      if (event.key === browserKey) refresh()
    }

    window.addEventListener("focus", refresh)
    window.addEventListener("storage", onStorage)
    onCleanup(() => {
      window.removeEventListener("focus", refresh)
      window.removeEventListener("storage", onStorage)
    })

    let applied: Profile["view_mode"] | undefined
    createEffect(
      on(
        () => settings.ready() && snapshot(),
        (state) => {
          if (!state) return
          const mode = state.profile?.view_mode ?? null

          if (mode === applied) return

          if (mode) {
            const preset = timelinePresets.find((item) => item.id === (mode === "builder" ? "detailed" : "quiet"))

            if (preset) settings.general.setTimelineDetail(preset.value)
          }

          applied = mode
        },
      ),
    )

    // One choice for all of the account's devices. This computer keeps a copy, for a start offline and for people
    // without an account.
    const thinkingApi = () => {
      const connection = target()

      return connection
        ? global.serverCtx(ServerConnection.key(connection))?.sdk.api.experimental.rhobear.thinking
        : undefined
    }

    const [savingThinking, setSavingThinking] = createSignal(0)

    async function readThinking() {
      const chosen = settings.general.thinkingChoice()
      const answer = await thinkingApi()?.get()

      // A choice made here meanwhile is newer than the answer.
      if (!answer || savingThinking() || settings.general.thinkingChoice() !== chosen) return

      if (answer.thinking) settings.general.setThinking(answer.thinking)
      else if (chosen) await thinkingApi()?.update({ thinking: chosen })
    }

    // Read with the answers: at the start, after signing in, and when the window comes back to the front. An account
    // that cannot be reached leaves this computer's copy as it is.
    createEffect(
      on(
        () => settings.ready() && snapshot()?.account && snapshot(),
        (state) => {
          if (state) void readThinking().catch(() => {})
        },
      ),
    )

    /** Shows at once; rejects when the account could not be told, so its other devices do not follow. */
    async function setThinking(value: ThinkingMode) {
      settings.general.setThinking(value)

      if (!snapshot()?.account) return
      setSavingThinking((count) => count + 1)
      await Promise.resolve(thinkingApi()?.update({ thinking: value })).finally(() =>
        setSavingThinking((count) => count - 1),
      )
    }

    async function save(expected: Snapshot, fields: Fields | null) {
      const loaded = current()

      if (
        !loaded?.snapshot ||
        loaded.snapshot.account !== expected.account ||
        loaded.snapshot.profile?.revision !== expected.profile?.revision
      ) {
        throw new Error("Your answers changed. Load them again.")
      }

      const { transport } = loaded

      const update =
        transport === "browser"
          ? saveBrowserProfile(expected.profile, fields)
          : await transport.update({ account: expected.account, revision: expected.profile?.revision ?? null, fields })

      if (!update) throw new Error("Couldn’t save your answers. Reload them and try again.")

      if (fields === null || fields.answers?.completed) markSeen(update.account)

      if (source() === transport) mutate({ transport, snapshot: update })
    }

    function device() {
      const state = snapshot()

      if (!state?.account) return null

      if (state.device) return answered(state.device) ? { profile: state.device, browser: false } : null

      try {
        const profile = browserProfile()

        return profile && answered(profile) ? { profile, browser: true } : null
      } catch {
        return null
      }
    }

    // Signed in, the answers are in the account; signed out, on this computer. Nobody is asked, and an answer the account
    // already has stays.
    let moving = false
    createEffect(
      on(snapshot, (state) => {
        if (!state?.account || moving || !device()) return
        moving = true
        // One that cannot be told now is told the next time the window comes to the front.
        void transfer(state)
          .catch(() => {})
          .finally(() => {
            moving = false
          })
      }),
    )

    async function transfer(expected: Snapshot) {
      const local = device()
      const transport = source()

      if (!local || !expected.account || !transport || transport === "browser") return

      const active = snapshot()

      if (active?.account !== expected.account || active.profile?.revision !== expected.profile?.revision) {
        throw new Error("Your answers changed. Load them again.")
      }

      const fields = transferAnswers(expected.profile, local.profile)

      if (Object.keys(fields).length) await save(expected, fields)

      if (local.browser) saveBrowserProfile(local.profile, null)
      else await transport.discardDevice({ revision: local.profile.revision })
      refresh()
    }

    return {
      snapshot,
      refresh,
      setThinking,
      save,
      device,
      hasSeen,
      markSeen,
      replaying,
      setReplaying,
      looking,
      setLooking,
      unavailable: () => current()?.snapshot === null,
      error: () => (result.state === "errored" ? result.error : undefined),
    }
  },
})

export const { use: useAboutYou, provider: AboutYouProvider } = about

/** The answer to "How do you want to see it?"; a chat also mounts where nobody was asked. */
export function useViewMode() {
  const value = useContext(about.context)

  return () => value?.snapshot()?.profile?.view_mode
}
