/** A member's name once another agent is picked: the new agent's, unless the person wrote one of their own. */
export function nameFor(input: {
  readonly name: string
  readonly from: string
  readonly to: string
  readonly agents: readonly { readonly value: string; readonly label: string }[]
  /** The names a new room starts with, which nobody typed. */
  readonly ours: readonly string[]
}) {
  const label = (id: string) => input.agents.find((agent) => agent.value === id)?.label
  const name = input.name.trim()

  if (name !== "" && name !== label(input.from) && !input.ours.includes(name)) return input.name

  return label(input.to) ?? input.name
}
