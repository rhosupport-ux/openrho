/** Programs that run models on the person's own computer, OpenRho's own among them: nobody is paid for those. */
export const ON_THIS_COMPUTER: ReadonlySet<string> = new Set(["ollama", "lmstudio", "openrho"])

/** Ollama lists its cloud models beside the ones on this computer; those run at ollama.com. */
const CLOUD_MODEL = /(?:-cloud|:cloud)$/i

/** Whether this model runs on the person's own computer rather than at a company's. */
export function runsHere(providerID: string, modelID: string) {
  return ON_THIS_COMPUTER.has(providerID) && !(providerID === "ollama" && CLOUD_MODEL.test(modelID))
}
