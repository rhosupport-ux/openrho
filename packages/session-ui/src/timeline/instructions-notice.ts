/**
 * Whether a change in what the agent was given at the start of the chat means something to a person. The engine names
 * its own parts (`core/codemode`, `rho/chat-have`, which tells a chat the hour), the app its own (`api/openrho.call.side`); only the instructions a person wrote themselves do.
 */
export const ownInstructions = (sources: readonly string[]) =>
  sources.some((key) => key === "core/instructions" || !/^(core|rho)\/|^api\/openrho\./.test(key))
