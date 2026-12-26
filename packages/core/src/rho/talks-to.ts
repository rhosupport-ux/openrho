import { Agent } from "@openrho/schema/agent"

/** The agent of OpenRho's Chat side: for people who want to talk and get everyday things done, not to work on code. */
export const agentID = Agent.ID.make("chat")

/** Where a session of Chat keeps which agent of the person's own they talk to in it. Without one it is Rho. */
export const TALKS_TO = "chatAgent"

export const talksTo = (metadata: Readonly<Record<string, unknown>> | undefined) => {
  const id = metadata?.[TALKS_TO]

  return typeof id === "string" && id && id !== agentID ? Agent.ID.make(id) : undefined
}

/** The owner of what Rho remembers, in whichever of its own agents it worked. */
export const RHO = ""

// The agents OpenRho brings, seen and unseen ones (plugin/agent.ts). All of them are Rho.
const OURS = new Set<string>([agentID, "build", "plan", "general", "explore", "title", "compaction", "summary"])

/** Whose memory a turn of this agent belongs to: one agent of the person's own, or Rho. */
export const ownerOf = (agent: string | undefined, metadata: Readonly<Record<string, unknown>> | undefined): string => {
  if (agent === agentID) return talksTo(metadata) ?? RHO

  return agent === undefined || OURS.has(agent) ? RHO : agent
}
