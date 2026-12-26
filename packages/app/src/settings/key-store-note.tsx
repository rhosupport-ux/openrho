import { createResource, Show } from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"
import { useServerSDK } from "@/runtime/server/client"
import { keyStoreText } from "./providers/key-store"

/** Says where this computer keeps saved keys: on the Providers and the Secrets page. */
export function KeyStoreNote(props: { readonly class: string }) {
  const language = useLanguage()
  const sdk = useServerSDK()
  // A server from before 2.5.8 has no such route, and then nothing is claimed about its keys.
  const [store] = createResource(
    () => sdk.connection.status() === "connected",
    () => sdk.api.experimental.credential.store().catch(() => undefined),
  )
  return (
    <Show when={keyStoreText(store.state === "ready" ? store() : undefined, language.t)}>
      {(text) => (
        <span class={props.class} data-component="provider-key-store">
          {text()}
        </span>
      )}
    </Show>
  )
}
