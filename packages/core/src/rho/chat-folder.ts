import { containsDirectory } from "@openrho/util/path"
import path from "node:path"

/** Every chat has an empty folder of its own in here, under the person's home. */
export const FOLDER = ["OpenRho", "Chats"] as const

/** One chat's folder: directly inside the folder of all chats. */
export const ownFolder = (home: string, directory: string) => {
  const root = path.join(home, ...FOLDER)

  return path.dirname(directory) === root && containsDirectory(root, directory)
}
