/** The name under an answer. The engine calls its own agent "build"; a person knows it as Rho. */
export function agentLabel(agent: string | undefined, visible: boolean) {
  if (!visible || !agent) return ""

  if (agent === "build") return "Rho"

  return agent[0]?.toUpperCase() + agent.slice(1)
}
