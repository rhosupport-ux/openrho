/** The files in a zip by name, each unpacked only when it is asked for. Throws when it is no whole zip. */
export function unzip(bytes: Uint8Array): Map<string, { bytes(): Promise<Uint8Array> }>
