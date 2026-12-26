import { onCleanup, onMount, type ParentProps } from "solid-js"
import { insert } from "solid-js/web"

const standing = new WeakMap<HTMLElement, HTMLElement[]>()

/**
 * Puts a chat's buttons into the top line. While one chat takes another's place both can stand there for a moment, or
 * the same one twice: only the newest shows, and when it goes, the one before it.
 */
export function ChatTools(props: ParentProps<{ mount: HTMLElement }>) {
  const box = document.createElement("div")
  const mount = props.mount
  const all = () => standing.get(mount) ?? []
  const show = () => mount.replaceChildren(...all().slice(-1))

  insert(box, () => props.children)
  onMount(() => {
    standing.set(mount, [...all(), box])
    show()
  })
  onCleanup(() => {
    standing.set(
      mount,
      all().filter((item) => item !== box),
    )
    show()
  })

  return null
}
