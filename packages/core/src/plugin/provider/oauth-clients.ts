// The app identities OpenRho signs people in with, in one place, so nobody signs in under another product's name.
// These are public client IDs, not secrets.

type Client = "digitalocean" | "githubCopilot" | "gitlab" | "poe"

/** The IDs that came with the fork. They belong to OpenCode; sign-ins made before a swap still carry them. */
export const inheritedClients: Readonly<Record<Client, string>> = {
  digitalocean: "b1a6c5158156caac821fd1b30253ca8acb52454a48fa744420e41889cb589f82",
  githubCopilot: "Ov23li8tweQw6odWQebz",
  gitlab: "fd180700a8f9c5d5557aca231632dd0611a1135a3bb510a741d5a988a3394fa7",
  poe: "client_728290227fc048cc9262091a1ea197ea",
}

/** The IDs new sign-ins use. To swap one, register OpenRho with the provider and put its ID here; nothing else changes. */
export const oauthClients: Readonly<Record<Client, string>> = {
  // Registered as OpenRho on 2026-12-22 with DigitalOcean's dynamic client registration.
  digitalocean: "387c7fc48fb3689fcc5e50ccc4c46c3a8aaa602ab52acdaf71dd5d20b0efad0d",
  // Not registered as OpenRho yet.
  githubCopilot: inheritedClients.githubCopilot,
  gitlab: inheritedClients.gitlab,
  poe: inheritedClients.poe,
}

/** The one line for a sign-in that cannot be renewed because it was made under the ID OpenRho used before its own. */
export const reconnectMessage = (provider: string) =>
  `OpenRho now signs in to ${provider} under its own name, so this older sign-in can't be renewed. Connect ${provider} again.`
