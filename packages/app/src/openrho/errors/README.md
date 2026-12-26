# OpenRho error catalog

`errors.json` is the portable, English source table for OpenRho and the phone apps. Each entry has:

- `who`: the provider, this computer, OpenRho, RHOBEAR, or an MCP server. `provider` and `computer` resolve at runtime.
- `when`: status, provider type/code, and message patterns that identify the failure. Entries are tested in order.
- `words.message` and `words.action`: what happened and the next step. The `*Key` fields are the i18n keys.
- `button`: an optional product action. `Copy Details` is always supplied by the renderer, not duplicated in each row.
- `retry`: what the "Try again" button says instead, where nothing failed.
- `tone`: `warning` for a way through that is not a failed turn, otherwise `error`.

`tags` explicitly maps every `TaggedError` under `packages/core/src`, `packages/ai/src`, and `packages/cli/src`. `errors.test.ts` walks those source trees and fails if a new tag has no mapping. Add the mapping with its entry; do not rely on the unknown fallback for a known engine failure.

`retry`, `planReset`, `rateWait`, and `ui` hold the shared dynamic phrases. Wait times come from `retryAfterMs`; plan reset times come from `resetsAt`. Unknown failures say **Something unexpected happened**, quote the maker's sanitized words, and offer Report as well as Copy Details.

## Safe details

Visible detail lines contain only status/code, who, and time. Copied details add the sanitized maker message. URLs, IP addresses, bearer values, API-key-shaped tokens, and named credential values are redacted. Do not add request headers, response headers, stack traces, config files, full URLs, or filesystem paths to this output.

## Provider fixtures and sources

`provider-fixtures.json` holds the twelve cases used by the unit test and the local visual proof server. Each case names its source. The Venice 404 body is copied from the recorded cassette `packages/ai/test/fixtures/recordings/venice-chat/surfaces-venice-model-errors.json` (recorded 2026-10-05). Other provider shapes come from the makers' documentation and the existing provider classifier tests:

- OpenAI: <https://developers.openai.com/api/docs/guides/error-codes> — checked 2026-12-23. It explicitly separates `insufficient_quota` and credit-balance failures from speed throttles.
- DeepInfra: <https://docs.deepinfra.com/account/rate-limits> — checked 2026-12-23. Its dedicated endpoints answer `429 Model busy`; `Retry-After` handling is tested in `packages/ai/test/executor.test.ts`.
- Google: <https://aistudio.google.com/docs/troubleshooting> — checked 2026-12-23; the Google RPC envelopes are also in `packages/ai/test/provider-error.test.ts`.
- Kimi: <https://platform.kimi.ai/docs/api/errors> — checked 2026-12-23. Its 401 table includes `invalid_authentication_error / Invalid Authentication`.
- Local network/system failures use the Node error codes already handled in `packages/ai/src/schema/errors.ts` and `packages/core/src/model-retry.ts`.

The last, synthetic `unknown-upstream` fixture is deliberately not presented as a recorded provider answer.

No request in this directory contacts a paid provider. The visual proof uses a loopback-only HTTP server.