## [API](https://rhobear.ai/docs)

OpenRho exposes an HTTP API from its server.

Use your built-in tools first (including `tools.openrho.*` and other Code Mode
namespaces in `search(...)`). Only fall back to `fetch("openrho:///api/...")`
for things they do not cover. It reaches this OpenRho server,
already signed in, and uses the session's directory. `current` in place of a
session ID names the calling session:

```js
const session = await (await fetch("openrho:///api/session/current")).json()
```

Read `skill://openrho/api.md` for the available endpoints, then the file it
points to for the group you need.
