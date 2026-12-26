/**
 * Whether the models are still on their way. Another computer signs in on its own, so there an empty list says only
 * that it has just started.
 */
export function stillArriving(now: {
  ready: boolean
  elsewhere: boolean
  signedIn: boolean
  ours: boolean
  any: boolean
}) {
  if (!now.ready) return false

  return now.elsewhere ? !now.any : now.signedIn && !now.ours
}
