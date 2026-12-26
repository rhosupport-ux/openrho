export const available = true

export async function resolveBinary() {
  return process.env.OPENRHO_PTY_BIN || "openrho-pty"
}
