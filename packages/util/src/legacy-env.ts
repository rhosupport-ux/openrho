// Imported for its effect, before anything reads the environment.
import { envPrefix } from "./env-prefix.js"
import { adoptOldEnvironment } from "./legacy-name.js"

/** Old variables set on this computer and not read any more, by name. */
export const ignoredOldNames = adoptOldEnvironment(process.env, envPrefix) ?? []
