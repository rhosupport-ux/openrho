import { createEffect, createMemo, createSignal, onCleanup } from "solid-js"
import { useIntegrations } from "@/providers/catalog/integrations"
import { useProviders } from "@/providers/catalog/providers"
import { useServerSDK } from "@/runtime/server/client"
import { useData, useServer } from "@/runtime/server/current"
import { reach } from "@/runtime/server/reach"
import { RHOBEAR } from "./account"
import { stillArriving } from "./still-arriving"

/** How long the models get before a read that failed is worth a new sign-in; the server asks again by itself until then. */
const STUCK_AFTER_MS = 20_000

/** How often it is asked again whether the read failed: the answer comes from this computer, not from the cloud. */
const CHECK_MS = 5_000

/** How often another computer is asked for its models: just after its start it answers with an empty list. */
const ELSEWHERE_MS = 3_000

/** Signed in to RHOBEAR, and its models are not here yet. The server keeps asking by itself; `ask` has it ask at once. */
export function useArrivingModels(directory: () => string | undefined) {
  const sdk = useServerSDK()
  const integrations = useIntegrations(directory)
  const providers = useProviders(directory)

  const server = useServer()
  const data = useData()
  const elsewhere = () => !reach(server.key).makers

  const arriving = createMemo(() =>
    stillArriving({
      ready: integrations.ready() && providers.ready(),
      elsewhere: elsewhere(),
      signedIn: integrations.list().some((row) => row.id === RHOBEAR && row.connections.length > 0),
      ours: providers.connected().some((provider) => provider.id === RHOBEAR),
      any: providers.connected().length > 0,
    }),
  )

  const readAgain = async () => {
    const dir = directory()

    if (!dir) await data.location.syncInfo()
    const location = dir ? { directory: dir } : data.location.default()
    // The data layer remembers a successful read: without this the poll and "Ask again now" would never ask again.
    data.location.provider.invalidate(location)
    data.location.model.invalidate(location)
    await Promise.all([data.location.provider.sync(location), data.location.model.sync(location)])
  }

  createEffect(() => {
    if (!elsewhere() || !arriving()) return

    const timer = setInterval(() => {
      if (!document.hidden) void readAgain().catch(() => undefined)
    }, ELSEWHERE_MS)

    onCleanup(() => clearInterval(timer))
  })

  // Reading the credit has the server read the whole account again: models, prices, plan and credit.
  const ask = async (): Promise<void> => {
    await (elsewhere() ? readAgain() : sdk.api.experimental.rhobear.credit()).catch(() => undefined)
  }

  return { arriving, ask, elsewhere }
}

/**
 * The models did not come and waiting will not bring them: 20 seconds passed AND the server says its last read of them
 * failed, or that nobody is signed in. Time alone is never enough, since a slow computer's first list can take longer.
 */
export function useStuckModels(arriving: () => boolean) {
  const sdk = useServerSDK()
  const server = useServer()
  const [stuck, setStuck] = createSignal(false)

  createEffect(() => {
    setStuck(false)

    // Another computer does not tell this one about its account.
    if (!arriving() || !reach(server.key).makers) return
    let current = true
    let timer: ReturnType<typeof setTimeout>

    const check = () =>
      void sdk.api.experimental.rhobear
        .account()
        .then(
          (who) => current && setStuck(!who || who.modelsFailed === true),
          () => undefined,
        )
        .finally(() => {
          if (current) timer = setTimeout(check, CHECK_MS)
        })

    timer = setTimeout(check, STUCK_AFTER_MS)
    onCleanup(() => {
      current = false
      clearTimeout(timer)
    })
  })

  return stuck
}
