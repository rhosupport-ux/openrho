# info

## GET /api/info

Return the server identity, connection URLs, paths, and readiness status.

Returns: `ServerInfo`

## Types

- `ServerInfo`: `{ version: string; pid: number; hostname?: string; urls: string[]; clients?: number; reach?: "chats"; paths: { tmp }; health?: { cpu, memory, disk }; capabilities?: { persistentPty } }`
