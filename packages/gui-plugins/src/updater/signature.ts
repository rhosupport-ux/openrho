type Verify = (publisherNames: string[], file: string) => Promise<string | null>

/**
 * electron-updater gives Windows 20 seconds to check who signed the update. Our installer is large, and on a slow or
 * busy PC the first read can take longer; the next one comes from memory. So a check that could not finish is tried
 * again. One that finished is final: an answer (not signed by us) refuses the update at once.
 */
export const patient =
  (verify: Verify, tries = 3): Verify =>
  async (publisherNames, file) => {
    for (let left = tries - 1; left > 0; left--) {
      try {
        return await verify(publisherNames, file)
      } catch {
        continue
      }
    }

    return verify(publisherNames, file)
  }
