import type { ParentProps } from "solid-js"

export function EarProvider(props: ParentProps) {
  return props.children
}

// No page here has a microphone, so "Hey Rho" is never open and says nothing.
export function useEar() {
  return { state: () => undefined, failure: () => undefined }
}

export function EarStatusLine() {
  return undefined
}
