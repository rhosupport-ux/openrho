// Imported for its effect, before anything reads what the browser kept.
import { carryBrowserStorage } from "./legacy-name"

if (typeof localStorage !== "undefined") carryBrowserStorage(localStorage, "openrho")
