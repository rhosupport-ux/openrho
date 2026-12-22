import { Schema } from "effect"
import { createEffect, createMemo, createResource, on, onCleanup } from "solid-js"
import { createSimpleContext } from "@opencode/ui/context"
import { timelinePresets } from "@opencode/session-ui/timeline/detail"
import { Profile, type Fields } from "@opencode/schema/rho-profile"
import { ServerConnection, useServers } from "@/runtime/server/registry"
import { useGlobal } from "@/runtime/server/runtime"
import { useSettings } from "@/settings/model"
import { transferAnswers, fieldsFor } from "./about-you-model"

const browserKey = "openrho:about-you"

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
  const role = fields.role === undefined ? old.role ?? null : fields.role

  const record: Profile = {
    role,
    role_other: role === "other"
      ? fields.role_other === undefined ? old.role_other ?? null : fields.role_other?.trim() || null
      : null,
    view_mode: fields.view_mode === undefined ? old.view_mode ?? null : fields.view_mode,
    answers: { openrho: { ...prior?.answers.openrho, ...fields.answers } },
    answered_at: new Date().toISOString(),
    asked_by_app: "openrho",
    revision: crypto.randomUUID(),
  }

  localStorage.setItem(browserKey, JSON.stringify(record))

  return { account: null, profile: record, device: null }
}

export const { use: useAboutYou, provider: AboutYouProvider } = createSimpleContext({
  name: "AboutYou",
  init: () => {
    const servers = useServers()
    const global = useGlobal()
    const settings = useSettings()
    const seen = new Set<string>()

    const hasSeen = (account: string | null) => {
      const key = seenKey(account)

      try { return seen.has(key) || localStorage.getItem(key) === "1" } catch { return seen.has(key) }
    }

    const markSeen = (account: string | null) => {
      const key = seenKey(account)
      seen.add(key)

      try { localStorage.setItem(key, "1") } catch { /* Still remembered for the current window. */ }
    }

    const target = createMemo(() => servers.list.find(servers.current))

    const source = createMemo(() => {
      if (!servers.hydrated()) return undefined
      const connection = target()

      if (!connection) return "browser" as const

      return global.serverCtx(ServerConnection.key(connection))?.sdk.api.experimental.rhobear.profile
    })

    const [result, { mutate, refetch }] = createResource(source, async (transport): Promise<{ transport: typeof transport; snapshot: Snapshot | null }> => {
      if (transport === "browser") {
        return { transport, snapshot: { account: null, profile: browserProfile(), device: null } }
      }

      return { transport, snapshot: await transport.get() }
    })

    const current = () => {
      const loaded = result.state === "ready" ? result() : undefined

      return loaded?.transport === source() ? loaded : undefined
    }

    const snapshot = () => current()?.snapshot
    const refresh = () => { if (source() && !result.loading) void refetch() }

    const onStorage = (event: StorageEvent) => { if (event.key === browserKey) refresh() }

    window.addEventListener("focus", refresh)
    window.addEventListener("storage", onStorage)
    onCleanup(() => {
      window.removeEventListener("focus", refresh)
      window.removeEventListener("storage", onStorage)
    })

    let applied: Profile["view_mode"] | undefined
    createEffect(on(() => settings.ready() && snapshot(), (state) => {
      if (!state) return
      const mode = state.profile?.view_mode ?? null

      if (mode === applied) return

      if (mode) {
        const preset = timelinePresets.find((item) => item.id === (mode === "builder" ? "detailed" : "quiet"))

        if (preset) settings.general.setTimelineDetail(preset.value)
      }

      applied = mode
    }))

    async function save(expected: Snapshot, fields: Fields | null) {
      const loaded = current()

      if (!loaded?.snapshot || loaded.snapshot.account !== expected.account ||
        loaded.snapshot.profile?.revision !== expected.profile?.revision) {
        throw new Error("Your answers changed. Load them again.")
      }

      const { transport } = loaded

      const update = transport === "browser"
        ? saveBrowserProfile(expected.profile, fields)
        : (await transport.update({ account: expected.account, revision: expected.profile?.revision ?? null, fields }))

      if (!update) throw new Error("Couldn’t save your answers. Reload them and try again.")

      if (fields === null || fields.answers?.completed) markSeen(update.account)

      if (source() === transport) mutate({ transport, snapshot: update })
    }

    function device() {
      const state = snapshot()

      if (!state?.account) return null

      if (state.device) return { profile: state.device, browser: false }

      try {
        const profile = browserProfile()

        return profile ? { profile, browser: true } : null
      } catch {
        return null
      }
    }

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
      snapshot, refresh, save, transfer, device, hasSeen, markSeen,
      unavailable: () => current()?.snapshot === null,
      error: () => result.state === "errored" ? result.error : undefined,
    }
  },
})
