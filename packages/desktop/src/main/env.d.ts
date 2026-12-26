interface ImportMetaEnv {
  readonly OPENRHO_CHANNEL: string
  readonly OPENRHO_VERSION?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
