// Plugins people already have import the SDK under the name it had. `scope` is ours, as the caller's file says it;
// until the rename it is the old one and nothing is translated.
const oldScope = "@opencode/"

/** The name we provide for what a plugin asks for. */
export function currentSpecifier(name: string, scope: string) {
  if (scope === oldScope || !name.startsWith(oldScope)) return name

  return scope + name.slice(oldScope.length)
}

/** The name an already written plugin asks for, for one we provide. */
export function earlierSpecifier(name: string, scope: string) {
  if (scope === oldScope || !name.startsWith(scope)) return

  return oldScope + name.slice(scope.length)
}
