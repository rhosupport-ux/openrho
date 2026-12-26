/** Another engine: looks for the runner of this folder, as a chat does, and ends. */
import { LocalRunner } from "@openrho/core/rho/local-runner"

await LocalRunner.running(process.argv[2]!)
process.exit(0)
