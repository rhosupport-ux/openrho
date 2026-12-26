/**
 * The app's windows share one microphone and one person. Whoever takes it by a press tells the others, so that no two
 * of them hear the same words, or take the ears from each other again and again.
 */
export function microphoneLine(name: string) {
  let channel: BroadcastChannel | undefined
  const line = () => (typeof BroadcastChannel === "undefined" ? undefined : (channel ??= new BroadcastChannel(name)))

  return {
    /** The other windows hear this, this one does not. */
    take: () => line()?.postMessage("taken"),
    onTaken(lost: () => void) {
      const listen = () => lost()
      const open = line()
      open?.addEventListener("message", listen)

      return () => open?.removeEventListener("message", listen)
    },
  }
}

export const microphone = microphoneLine("openrho.microphone")
