import type { Door } from "./door"

/** Loads ShapeRho's editor, with the first model that is shaped. */
export const loadDoor = (): Promise<Door> => import("../../vendor/shaperho-editor/a/mount.js")
