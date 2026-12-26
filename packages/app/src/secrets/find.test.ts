import { describe, expect, test } from "bun:test"
import { findSecrets, labelSaysSecret, looksLikePlaceholder, secretName } from "./find"

const letters = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ"

const digits = "0123456789"

const alnum = `${letters}${digits}`

const url = `${alnum}-_`

const hex = `${digits}abcdef`

const base64 = `${letters}${digits}+/=`

const upper = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"

// Deterministic, and built at run time from pieces, so no line of this file reads like a key.
function random(length: number, alphabet: string, seed: number) {
  let state = seed >>> 0
  let out = ""

  for (let index = 0; index < length; index++) {
    state = (Math.imul(state, 1664525) + 1013904223 + index) >>> 0
    out += alphabet[state % alphabet.length]
  }

  return out
}

const piece = (...parts: string[]) => parts.join("")

type KeyCase = {
  readonly what: string
  readonly value: string
  readonly name: string
  readonly text: string
}

const openaiProject = piece("s", "k", "-", "proj", "-", random(40, url, 3))

const openaiService = piece("s", "k", "-", "svcacct", "-", random(40, url, 5))

const openaiAdmin = piece("s", "k", "-", "admin", "-", random(40, url, 7))

const openaiClassic = piece("s", "k", "-", random(20, alnum, 9), "T3BlbkFJ", random(20, alnum, 11))

const openaiBare = piece("s", "k", "-", random(48, alnum, 13))

const anthropic = piece("s", "k", "-", "ant", "-", "api03", "-", random(40, url, 15))

const anthropicAdmin = piece("s", "k", "-", "ant", "-", "admin01", "-", random(40, url, 17))

const google = piece("AI", "za", random(35, url, 19))

const github = piece("gh", "p_", random(36, alnum, 21))

const githubOauth = piece("gh", "o_", random(36, alnum, 23))

const githubUser = piece("gh", "u_", random(36, alnum, 25))

const githubServer = piece("gh", "s_", random(36, alnum, 27))

const githubRefresh = piece("gh", "r_", random(36, alnum, 29))

const githubFine = piece("github", "_pat_", random(30, `${alnum}_`, 31))

const stripeLive = piece("s", "k", "_live_", random(30, alnum, 33))

const stripeTest = piece("s", "k", "_test_", random(30, alnum, 35))

const stripeRestricted = piece("r", "k", "_live_", random(30, alnum, 37))

const stripeWebhook = piece("wh", "sec_", random(30, alnum, 39))

const awsKey = piece("AK", "IA", random(16, upper, 41))

const awsSession = piece("AS", "IA", random(16, upper, 43))

const slackBot = piece("xox", "b-", random(12, digits, 45), "-", random(12, digits, 47), "-", random(24, alnum, 49))

const slackUser = piece("xox", "p-", random(12, digits, 51), "-", random(12, digits, 53), "-", random(24, alnum, 55))

const slackRefresh = piece("xox", "r-", random(12, digits, 57), "-", random(24, alnum, 59))

const xai = piece("xa", "i-", random(30, alnum, 61))

const huggingface = piece("h", "f_", random(34, alnum, 63))

const openrouter = piece("s", "k", "-", "or", "-", "v1", "-", random(64, hex, 65))

const npm = piece("np", "m_", random(36, alnum, 67))

const elevenlabs = piece("s", "k", "_", random(48, hex, 69))

const groq = piece("gs", "k_", random(52, alnum, 101))

const googleNew = piece("A", "Q.", random(50, url, 103))

const gitlab = piece("gl", "pat-", random(20, alnum, 105))

const nvidia = piece("nv", "api-", random(64, url, 107))

const sendgrid = piece("S", "G.", random(22, alnum, 109), ".", random(43, alnum, 111))

const telegram = piece(random(10, "123456789", 113), ":", "AA", random(33, alnum, 115))

const madeUp = piece("Summer", "Rain", "2026!")

const database = piece("postgres", "://", "shop:", random(16, alnum, 117), "@db.bluebottle.shop:5432/orders")

const awsSecret = piece(random(12, alnum, 119), "/", random(13, alnum, 121), "/", random(13, alnum, 123))

const lettersOnly = piece("keepthis", "somewhere", "quiet")

const privateBody = [0, 1, 2, 3].map((index) => random(64, base64, 71 + index)).join("\n")

const pem = (label: string) => `-----BEGIN ${label}-----\n${privateBody}\n-----END ${label}-----`

const password = random(20, url, 81)

const token = random(24, url, 83)

const secret = random(24, url, 85)

const keys: readonly KeyCase[] = [
  { what: "an OpenAI project key", value: openaiProject, name: "OPENAI_API_KEY", text: `Here it is: ${openaiProject}` },
  { what: "an OpenAI service-account key", value: openaiService, name: "OPENAI_API_KEY", text: `key ${openaiService}` },
  { what: "an OpenAI admin key", value: openaiAdmin, name: "OPENAI_API_KEY", text: `key ${openaiAdmin}` },
  {
    what: "a classic OpenAI key with its marker",
    value: openaiClassic,
    name: "OPENAI_API_KEY",
    text: `use ${openaiClassic} now`,
  },
  {
    what: "a plain sk- key, which many makers hand out",
    value: openaiBare,
    name: "API_KEY",
    text: `use ${openaiBare}`,
  },
  { what: "an Anthropic key", value: anthropic, name: "ANTHROPIC_API_KEY", text: `use ${anthropic}` },
  { what: "an Anthropic admin key", value: anthropicAdmin, name: "ANTHROPIC_API_KEY", text: `key ${anthropicAdmin}` },
  { what: "a Google API key", value: google, name: "GOOGLE_API_KEY", text: `maps ${google}` },
  { what: "a GitHub token", value: github, name: "GITHUB_TOKEN", text: `token ${github}` },
  { what: "a GitHub OAuth token", value: githubOauth, name: "GITHUB_TOKEN", text: `token ${githubOauth}` },
  { what: "a GitHub user token", value: githubUser, name: "GITHUB_TOKEN", text: `token ${githubUser}` },
  { what: "a GitHub server token", value: githubServer, name: "GITHUB_TOKEN", text: `token ${githubServer}` },
  { what: "a GitHub refresh token", value: githubRefresh, name: "GITHUB_TOKEN", text: `token ${githubRefresh}` },
  { what: "a fine-grained GitHub token", value: githubFine, name: "GITHUB_TOKEN", text: `token ${githubFine}` },
  { what: "a Stripe live key", value: stripeLive, name: "STRIPE_SECRET_KEY", text: `stripe ${stripeLive}` },
  { what: "a Stripe test key", value: stripeTest, name: "STRIPE_SECRET_KEY", text: `stripe ${stripeTest}` },
  {
    what: "a Stripe restricted key",
    value: stripeRestricted,
    name: "STRIPE_SECRET_KEY",
    text: `stripe ${stripeRestricted}`,
  },
  {
    what: "a Stripe webhook secret",
    value: stripeWebhook,
    name: "STRIPE_WEBHOOK_SECRET",
    text: `hook ${stripeWebhook}`,
  },
  { what: "an AWS access key", value: awsKey, name: "AWS_ACCESS_KEY_ID", text: `aws ${awsKey}` },
  { what: "an AWS session key", value: awsSession, name: "AWS_ACCESS_KEY_ID", text: `aws ${awsSession}` },
  { what: "a Slack bot token", value: slackBot, name: "SLACK_TOKEN", text: `slack ${slackBot}` },
  { what: "a Slack user token", value: slackUser, name: "SLACK_TOKEN", text: `slack ${slackUser}` },
  { what: "a Slack refresh token", value: slackRefresh, name: "SLACK_TOKEN", text: `slack ${slackRefresh}` },
  { what: "an xAI key", value: xai, name: "XAI_API_KEY", text: `grok ${xai}` },
  { what: "a Hugging Face token", value: huggingface, name: "HF_TOKEN", text: `hf ${huggingface}` },
  { what: "an OpenRouter key", value: openrouter, name: "OPENROUTER_API_KEY", text: `router ${openrouter}` },
  { what: "an npm token", value: npm, name: "NPM_TOKEN", text: `npm ${npm}` },
  { what: "an ElevenLabs key", value: elevenlabs, name: "ELEVENLABS_API_KEY", text: `voice ${elevenlabs}` },
  {
    what: "an RSA private key block",
    value: pem("RSA PRIVATE KEY"),
    name: "PRIVATE_KEY",
    text: `copy this:\n${pem("RSA PRIVATE KEY")}\nthanks`,
  },
  {
    what: "an EC private key block",
    value: pem("EC PRIVATE KEY"),
    name: "PRIVATE_KEY",
    text: `${pem("EC PRIVATE KEY")}`,
  },
  {
    what: "an OpenSSH private key block",
    value: pem("OPENSSH PRIVATE KEY"),
    name: "PRIVATE_KEY",
    text: `key:\n${pem("OPENSSH PRIVATE KEY")}`,
  },
  {
    what: "an encrypted private key block",
    value: pem("ENCRYPTED PRIVATE KEY"),
    name: "PRIVATE_KEY",
    text: `${pem("ENCRYPTED PRIVATE KEY")}`,
  },
  {
    what: "a labelled OpenAI key",
    value: openaiProject,
    name: "OPENAI_API_KEY",
    text: `OPENAI_API_KEY=${openaiProject}`,
  },
  {
    what: "a labelled Anthropic key",
    value: anthropic,
    name: "ANTHROPIC_API_KEY",
    text: `ANTHROPIC_API_KEY=${anthropic}`,
  },
  { what: "a JSON api_key", value: openaiProject, name: "OPENAI_API_KEY", text: `"api_key": "${openaiProject}"` },
  { what: "a labelled GitHub token", value: github, name: "GITHUB_TOKEN", text: `GITHUB_TOKEN=${github}` },
  { what: "a database password", value: password, name: "DB_PASSWORD", text: `DB_PASSWORD=${password}` },
  { what: "a YAML secret", value: secret, name: "SECRET_KEY", text: `secret_key: ${secret}` },
  {
    what: "an exported Stripe key",
    value: stripeLive,
    name: "STRIPE_SECRET_KEY",
    text: `export STRIPE_SECRET_KEY=${stripeLive}`,
  },
  { what: "a camelCase apiKey", value: token, name: "API_KEY", text: `apiKey = "${token}"` },
  { what: "an access token", value: token, name: "ACCESS_TOKEN", text: `ACCESS_TOKEN=${token}` },
  { what: "a client secret", value: secret, name: "CLIENT_SECRET", text: `CLIENT_SECRET=${secret}` },
  { what: "an auth token", value: token, name: "AUTH_TOKEN", text: `AUTH_TOKEN = "${token}"` },
  { what: "a password", value: password, name: "PASSWORD", text: `PASSWORD="${password}"` },
  { what: "a key with a trailing comma", value: token, name: "TOKEN", text: `TOKEN=${token},` },
  { what: "a Groq key", value: groq, name: "GROQ_API_KEY", text: `try ${groq}` },
  { what: "a newer Google key", value: googleNew, name: "GOOGLE_API_KEY", text: `gemini ${googleNew}` },
  { what: "a GitLab token", value: gitlab, name: "GITLAB_TOKEN", text: gitlab },
  { what: "an NVIDIA key", value: nvidia, name: "NVIDIA_API_KEY", text: `nim: ${nvidia}` },
  { what: "a SendGrid key", value: sendgrid, name: "SENDGRID_API_KEY", text: `mail ${sendgrid}.` },
  { what: "a Telegram bot token", value: telegram, name: "TELEGRAM_BOT_TOKEN", text: `bot ${telegram}` },
  { what: "a database address with its password", value: database, name: "DATABASE_URL", text: `db is ${database} ok` },
  {
    what: "an AWS secret, which has slashes",
    value: awsSecret,
    name: "AWS_SECRET_ACCESS_KEY",
    text: `AWS_SECRET_ACCESS_KEY=${awsSecret}`,
  },
  { what: "a password somebody made up", value: madeUp, name: "DB_PASSWORD", text: `DB_PASSWORD=${madeUp}` },
  { what: "a made-up password in a config file", value: madeUp, name: "PASSWORD", text: `  password: "${madeUp}"` },
  {
    what: "a secret of letters only",
    value: lettersOnly,
    name: "JWT_SECRET",
    text: `PORT=80\nJWT_SECRET=${lettersOnly}\n`,
  },
  {
    what: "the maker's name over a bare label",
    value: anthropic,
    name: "ANTHROPIC_API_KEY",
    text: `key: ${anthropic}`,
  },
  { what: "a key inside parentheses", value: secret, name: "KEY", text: `(key: ${secret})` },
]

describe("findSecrets: keys", () => {
  test.each(keys)("finds $what", ({ value, name, text }) => {
    const hits = findSecrets(text)

    expect(hits.map((hit) => hit.value)).toContain(value)
    expect(hits.find((hit) => hit.value === value)?.name).toBe(name)
    expect(
      text.slice(hits.find((hit) => hit.value === value)?.start, hits.find((hit) => hit.value === value)?.end),
    ).toBe(value)
  })

  test("finds both keys in one message, left to right", () => {
    const text = `first ${openaiProject} then ${github}`
    const hits = findSecrets(text)

    expect(hits.map((hit) => hit.value)).toEqual([openaiProject, github])
  })

  test("a labelled key is found once, under the name the person used", () => {
    const text = `OPENAI_API_KEY=${openaiProject}`
    const hits = findSecrets(text)

    expect(hits).toHaveLength(1)
    expect(hits[0]?.name).toBe("OPENAI_API_KEY")
  })
})

const notKeys: readonly string[] = [
  "type PluralKey = AppI18nPluralKey | UiI18nPluralKey",
  "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==",
  'const secret = "base64url"',
  'const password = "readPassword1(form)"',
  "commit 3f2a1b9c8d7e6f5a4b3c2d1e0f9a8b7c6d5e4f3a",
  "HEAD is at 9fceb02",
  "git show a1b2c3d",
  "revert 0e5f7a9b1c3d5e7f9a1b3c5d7e9f1a3b5c7d9e1f",
  "id 550e8400-e29b-41d4-a716-446655440000",
  "session 6ba7b810-9dad-11d1-80b4-00c04fd430c8",
  "{123e4567-e89b-12d3-a456-426614174000}",
  "sha256 e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
  "md5 5d41402abc4b2a76b9719d911017c592",
  "sha1 da39a3ee5e6b4b0d3255bfef95601890afd80709",
  "packages/app/src/composer/editor/interaction.ts",
  "my-very-long-file-name-with-many-parts-and-a-version-2026-12-24.tar.gz",
  "C:\\Users\\person\\grok-jobs\\key-in-chat-65f7a4\\rho\\packages\\app\\src\\secrets\\find.ts",
  "/home/person/notes/a/b/OWNER-ANSWERS.md",
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////2wBDAf//////////////////////////////////////////////////////////////////////////////////////wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAf/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIQAxAAAAF//8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABBQJ//8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAgBAwEBPwF//8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAgBAgEBPwF//8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQAGPwJ//8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPyF//9oADAMBAAIAAwAAABD/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oACAEDAQE/EH//xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oACAECAQE/EH//xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oACAEBAAE/EH//2Q==",
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "-----BEGIN PUBLIC KEY-----\nMIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAu1SU1LfVLPHCozMxH2Mo\n4lgOEePzNm0tRgeLezV6ffAt0gunVTLw7onLRnrq0/IzW7yWR7QkrmBL7jTKEn5u\n-----END PUBLIC KEY-----",
  "ssh-rsa AAAAB3NzaC1yc2EAAAADAQABAAABgQC7example user@host",
  "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIexample user@host",
  "-----BEGIN PGP PUBLIC KEY BLOCK-----",
  "-----BEGIN OPENSSH PRIVATE KEY-----",
  "-----BEGIN RSA PRIVATE KEY-----\nEXAMPLE\n-----END RSA PRIVATE KEY-----",
  "OPENAI_API_KEY=sk-your-key-here",
  "sk-xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx",
  "sk-proj-xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx",
  "AIzaSyXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX",
  "AKIAIOSFODNN7EXAMPLE",
  "ghp_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx",
  'export ANTHROPIC_API_KEY="sk-ant-..."',
  "OPENAI_API_KEY=<your key>",
  "STRIPE_SECRET_KEY=sk_live_your_key_here",
  'const response = await fetch("/api/sessions")',
  "export function findSecrets(text: string): SecretHit[]",
  "items.map((item) => item.id).filter(Boolean)",
  "if (error instanceof Error) console.warn(error.message)",
  "SELECT id, name FROM sessions WHERE archived = 0",
  "body { color: var(--v2-text-text-base); }",
  '{ "name": "openrho", "version": "2.5.1" }',
  'import { createSignal } from "solid-js"',
  "const tokenizer = new Tokenizer()",
  "let secretCount = 0",
  "password.length >= 12",
  'input type="password"',
  'autocomplete="off"',
  "max_tokens: 4096",
  "context_window: 200000",
  "timeout=30000",
  "retries=3",
  "version=2.5.1",
  "port=4096",
  "mode=production",
  "KEY=value",
  "TOKEN_TYPE=bearer",
  "PASSWORD_FIELD=password",
  "PUBLIC_KEY=MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8A",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9",
  "SECRET_NAME=my-secret",
  "KEY_FILE=/etc/ssl/private/server.key",
  "CACHE_KEY=/tmp/cache",
  "PRIVATE_KEY_PATH=~/.ssh/id_ed25519",
  "API_KEY_HEADER=X-Api-Key",
  "AUTH_URL=https://auth.example.com/oauth/token",
  "TOKEN_ENDPOINT=https://example.com/token",
  "PASSWORD_RESET_URL=/reset",
  "SECRET_KEY_BASE=64",
  "KEY_ID=123456789012",
  "token: undefined",
  "password: null",
  'api_key: ""',
  "secret = process.env.SECRET",
  "token = $GITHUB_TOKEN",
  "key = ${process.env.KEY}",
  "OPENAI_API_KEY",
  "process.env.OPENAI_API_KEY",
  "$OPENAI_API_KEY",
  '"OPENAI_API_KEY"',
  "Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0",
  "sk-learn is a machine learning library",
  "disk-usage-report-2026-12-24.csv",
  "task-1234567890123456789012345678901234",
  "risk-assessment-for-the-quarter",
  "the key to a good prompt is context",
  "secret sauce recipe",
  "-----BEGIN CERTIFICATE-----MIIBexample-----END CERTIFICATE-----",
  "HASH=e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
  "AKIA1234",
  "AIzaShort",
  "xoxb-not-a-token",
  "sk_test_",
  "whsec_",
  `npm_${random(10, url, 91)}`,
  `hf_${random(20, url, 93)}`,
  `xai-${random(10, url, 95)}`,
  `ghp_${random(20, url, 97)}`,
  'const hash = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"',
  'const digest = "5d41402abc4b2a76b9719d911017c592"',
  "https://example.com/docs/getting-started/authentication",
  "The quick brown fox jumps over the lazy dog.",
  "password: correct-horse-battery",
  "cache_key: users_v2_list",
  "auth: oauth2Client",
  "const token = createToken2(user)",
  "token: response2.data.accessToken",
  "apiKey: settings2.keys.openai",
  "password: passwordInput2",
  "secret: vault.read2(path)",
  "sort_key = created_at_2",
  "<input key={`row-${index2}`} />",
  `https://example.com/join?token=${random(24, alnum, 125)}`,
  `https://example.com/file?a=1&access_token=${random(24, alnum, 127)}`,
  "postgres://postgres:postgres@localhost:5432/app",
  "postgresql://user:password@db.example.com/app",
  "mongodb+srv://admin:<password>@cluster0.example.mongodb.net",
  "readonly secret: Uint8Array",
  "tDynamic: (key: UiI18nOrdinaryKey, source: string) => string",
  "Schema.Struct({ key: Schema.Uint8ArrayFromBase64Url, nonce: Schema.String })",
  "keyboard: qwerty-layout-2026",
]

describe("findSecrets: not keys", () => {
  test.each(notKeys)("stays quiet on %s", (text) => {
    expect(findSecrets(text)).toEqual([])
  })

  test("has at least eighty cases that are not keys", () => {
    expect(notKeys.length).toBeGreaterThanOrEqual(80)
  })

  test("has at least forty cases that are keys", () => {
    expect(keys.length).toBeGreaterThanOrEqual(40)
  })
})

describe("names", () => {
  test.each([
    ["OPENAI_API_KEY", true],
    ["GITHUB_TOKEN", true],
    ["db_password", true],
    ["apiKey", true],
    ["PRIVATEKEY", true],
    ["ACCESS_TOKEN", true],
    ["KEY", true],
    ["PUBLIC_KEY", false],
    ["NEXT_PUBLIC_SUPABASE_ANON_KEY", false],
    ["SORT_KEY", false],
    ["PRIMARY_KEY", false],
    ["FOREIGN_KEY", false],
    ["PARTITION_KEY", false],
    ["GROUP_KEY", false],
    ["MAP_KEY", false],
    ["PAY_KEY", true],
    ["EXAMPLE_TOKEN", false],
    ["token_type", false],
    ["TOKENIZER", false],
    ["MONKEY", false],
  ])("reads %s as a secret name: %p", (label, expected) => {
    expect(labelSaysSecret(label)).toBe(expected)
  })

  test.each([
    ["openai.api-key", "OPENAI_API_KEY"],
    ["db password", "DB_PASSWORD"],
    ["2fa_token", "_2FA_TOKEN"],
    ["apiKey", "API_KEY"],
    ["clientSecretV2", "CLIENT_SECRET_V2"],
  ])("turns %s into %s", (label, expected) => {
    expect(secretName(label)).toBe(expected)
  })

  test.each([
    ["sk-xxxxxxxxxxxxxxxx", true],
    ["your-key-here", true],
    ["/usr/local/bin", true],
    ["https://example.com", true],
    ["data:image/png;base64,abc", true],
    ["abc123", true],
    ["value", true],
    ["Zx8Qm2Lp9Rt4", false],
    [random(32, url, 101), false],
  ])("reads %s as a placeholder: %p", (value, expected) => {
    expect(looksLikePlaceholder(value)).toBe(expected)
  })
})

describe("findSecrets: where a key ends, and how long it takes", () => {
  const url = "postgres://shop:Abc123XyZ@db.bluebottle.shop:5432/orders"

  test.each([
    ["PASSWORD=abc/def/ghi1234567890", "abc/def/ghi1234567890"],
    ['"db_password": "abc/def/ghi1234567890"', "abc/def/ghi1234567890"],
    ["PASSWORD=correcthorsebattery", "correcthorsebattery"],
    ['"password": "correcthorsebattery"', "correcthorsebattery"],
    ['password: "correctHorseBattery"', "correctHorseBattery"],
  ])("a password with a slash, or of letters alone: %s", (text, value) => {
    expect(findSecrets(text).map((hit) => hit.value)).toEqual([value])
  })

  test.each([
    ['PASSWORD="s3cr3tPassw0rd)"', "s3cr3tPassw0rd)"],
    ['"db_password": "s3cr3tPassw0rd)",', "s3cr3tPassw0rd)"],
    ["TOKEN='abc123def456,'", "abc123def456,"],
    ["export DB_PASSWORD=s3cr3tPassw0rd)\nPORT=1", "s3cr3tPassw0rd)"],
    [
      'db is "postgres://shop:Abc123XyZ@db.bluebottle.shop:5432/orders(1)" ok',
      "postgres://shop:Abc123XyZ@db.bluebottle.shop:5432/orders(1)",
    ],
  ])("a password keeps its last sign: %s", (text, value) => {
    const hits = findSecrets(text)

    expect(hits.map((hit) => hit.value)).toEqual([value])
    expect(text.slice(hits[0]?.start, hits[0]?.end)).toBe(value)
  })

  test.each([",", ")", ".", ");"])("an address with a password leaves %p to the sentence", (tail) => {
    expect(findSecrets(`(${url}${tail} next`)[0]?.value).toBe(url)
  })

  test("a whole signed token behind Bearer is a key, and covered to its end", () => {
    const token = `eyJ${"hbGciOiJIUzI1NiJ9"}.eyJ${"zdWIiOiIxMjM0NTY3ODkwIn0"}.${"Qx7".repeat(14)}`

    expect(findSecrets(`curl -H "Authorization: Bearer ${token}" https://api.example.com`)).toMatchObject([
      { name: "ACCESS_TOKEN", value: token },
    ])
  })

  test("a private key inside a JSON file, with its line breaks written out", () => {
    const line = random(64, `${letters}0123456789`, 7)

    const block = [
      "-----BEGIN PRIVATE",
      " KEY-----\\n",
      `${line}\\n${line}\\n`,
      "-----END PRIVATE",
      " KEY-----\\n",
    ].join("")

    expect(findSecrets(`{"private_key": "${block}"}`)[0]).toMatchObject({ name: "PRIVATE_KEY" })
  })

  test.each([
    ["starts of keys", "xoxb-".repeat(100_000)],
    ["starts of private keys", ("-----BEGIN RSA PRIVATE" + " KEY-----\nabc\n").repeat(20_000)],
    ["labels on one line", "pay_key=abcdefgh1 ".repeat(30_000)],
    ["punctuation", `pay_key=${",".repeat(300_000)}x`],
  ])("half a million letters of %s take no time", (_, text) => {
    const start = performance.now()
    findSecrets(text)
    expect(performance.now() - start).toBeLessThan(1_500)
  })
})

describe("findSecrets: a password in a command, a settings file or an address", () => {
  const found = (text: string) => findSecrets(text).map((hit) => [hit.name, hit.value])

  test.each([
    ["curl --password=abc12345 https://example.com", "PASSWORD", "abc12345"],
    ["mysql --password hunter2hunter2 -u root", "PASSWORD", "hunter2hunter2"],
    ["tool --verbose --password abc12345", "PASSWORD", "abc12345"],
    ["tool --db-password='abc12345!'", "DB_PASSWORD", "abc12345!"],
    ['Connect-Thing -Password "abc12345"', "PASSWORD", "abc12345"],
    ["tool --token abc123def456ghi789", "TOKEN", "abc123def456ghi789"],
    ["docker run --env=DB_PASSWORD=abc12345 app", "DB_PASSWORD", "abc12345"],
    ["docker run -e DB_PASSWORD=abc12345 app", "DB_PASSWORD", "abc12345"],
    ['$env:PASSWORD="abc12345"', "PASSWORD", "abc12345"],
    ["$Env:DB_PASSWORD = 'abc12345'", "DB_PASSWORD", "abc12345"],
    ["$env:PASSWORD=abc12345; npm start", "PASSWORD", "abc12345"],
    ['setx PASSWORD "abc12345"', "PASSWORD", "abc12345"],
    ["setx /M DB_PASSWORD abc12345", "DB_PASSWORD", "abc12345"],
    ["set PASSWORD=abc12345", "PASSWORD", "abc12345"],
    ["export PASSWORD=abc12345", "PASSWORD", "abc12345"],
    ["export DB_PASSWORD='abc12345' && ./start", "DB_PASSWORD", "abc12345"],
    ["PORT=3000\nDB_PASSWORD=abc12345\nDEBUG=1", "DB_PASSWORD", "abc12345"],
    ["DB_PASSWORD_2=Abc123XyZ", "DB_PASSWORD_2", "Abc123XyZ"],
    ["PGPASSWORD=abc12345", "PGPASSWORD", "abc12345"],
    ["SMTP_PASS=abc12345", "SMTP_PASS", "abc12345"],
    ["Server=db;Database=shop;User Id=sa;Password=abc12345;", "PASSWORD", "abc12345"],
    ["mysql -u root -pabc12345 shop", "PASSWORD", "abc12345"],
    ["mysqldump -h db -u root -p'abc123!' shop > shop.sql", "PASSWORD", "abc123!"],
    ["docker login -u sam -p abc12345 ghcr.io", "PASSWORD", "abc12345"],
    ["sshpass -p abc12345 ssh -p 2222 sam@host", "PASSWORD", "abc12345"],
    ["mongosh -u sam -p abc12345 shop", "PASSWORD", "abc12345"],
    ["redis-cli -h cache -a abc12345 ping", "PASSWORD", "abc12345"],
    ["curl -u sam:abc12345 https://example.com", "PASSWORD", "abc12345"],
    ["curl \\\n  -X POST \\\n  --user 'sam:abc12345' \\\n  https://example.com", "PASSWORD", "abc12345"],
    ["git clone https://sam:swordfish@example.com/shop.git", "PASSWORD", "swordfish"],
    ["see https://sam:hunter2@example.com, please", "PASSWORD", "hunter2"],
    ["ftp://sam:abc12345@files.example.com/a", "PASSWORD", "abc12345"],
    ["docker login -p mysecretpassphrase", "PASSWORD", "mysecretpassphrase"],
    ["redis-cli -a mysecretpassphrase", "PASSWORD", "mysecretpassphrase"],
    ["sshpass -p mysecretpassphrase ssh sam@host", "PASSWORD", "mysecretpassphrase"],
    ["mongosh -u sam -p mysecretpassphrase shop", "PASSWORD", "mysecretpassphrase"],
    ["setx PASSWORD mysecretpassphrase", "PASSWORD", "mysecretpassphrase"],
    ["$env:PASSWORD = mysecretpassphrase", "PASSWORD", "mysecretpassphrase"],
    ["tool --password mysecretpassphrase", "PASSWORD", "mysecretpassphrase"],
    ["tool --password=sunshine1", "PASSWORD", "sunshine1"],
    ["mysql -pabc12345; docker ps", "PASSWORD", "abc12345"],
    ["docker login -p abc12345, then", "PASSWORD", "abc12345"],
    ["curl -u sam:'abc12345' https://example.com", "PASSWORD", "abc12345"],
    ["tool --api-key=abc12345", "API_KEY", "abc12345"],
    ['$env:API_KEY="abc12345"', "API_KEY", "abc12345"],
    ["setx API_KEY abc12345", "API_KEY", "abc12345"],
    ["tool --token=abc12345", "TOKEN", "abc12345"],
    ["redis-cli.exe -a abc12345 ping", "PASSWORD", "abc12345"],
    ["mongosh.exe -u sam -p abc12345 shop", "PASSWORD", "abc12345"],
    ["mongo.exe -p abc12345 shop", "PASSWORD", "abc12345"],
    // A `&`, `;` or `|` inside quotes does not end the command.
    ['curl "https://example.org/x?a=1&b=2" -u sam:abc12345', "PASSWORD", "abc12345"],
    [
      'curl -H "Content-Type: application/json; charset=utf-8" -u sam:abc12345 https://example.org',
      "PASSWORD",
      "abc12345",
    ],
    ['mysql -e "select 1; select 2" -pabc12345 shop', "PASSWORD", "abc12345"],
  ])("finds it in %s", (text, name, value) => {
    expect(found(text)).toEqual([[name, value]])
  })

  test("a maker's own key in an address or behind a flag keeps the maker's name", () => {
    const key = "ghp_" + "aB3".repeat(12)

    expect(found(`git clone https://x-access-token:${key}@github.com/sam/shop.git`)).toEqual([["GITHUB_TOKEN", key]])
    expect(found(`docker login ghcr.io -u sam -p ${key}`)).toEqual([["GITHUB_TOKEN", key]])
    expect(found(`docker login -p ${key},`)).toEqual([["GITHUB_TOKEN", key]])
    expect(found(`mysql -p${key}`)).toEqual([["GITHUB_TOKEN", key]])
  })

  test.each([
    "mkdir -p packages/app/src/secrets1",
    "docker run -p 8080:8080 app",
    "docker run -p 127.0.0.1:5432:5432 postgres",
    "ssh -p 2222 sam@example.com",
    "psql -h localhost -p 5432 -U sam shop1234",
    'claude -p "summarise the file notes2026"',
    "cp -p notes2026.txt backup2026.txt",
    "mysql -u root -p shop_2026",
    "mysql -u root -p",
    "docker login with -p instead of the prompt",
    "docker login -u sam -p $PASSWORD ghcr.io",
    "docker login -u sam --password-stdin ghcr.io",
    "the --password authentication and the --token parameter",
    "  -p, --password string   Password or Personal Access Token (PAT)",
    "tool --password=$DB_PASSWORD --port 5432",
    "tool --password=<password>",
    "tool --sort-key=created_at --key-prefix=abc12345",
    "tool --public-key abc123def456ghi789",
    "tool --private-key ./certs/server-2026.pem",
    "$env:PATH = 'C:\\tools2026;' + $env:PATH",
    "$env:NODE_ENV = 'production2026'",
    "$env:PASSWORD = $env:OTHER_PASSWORD",
    "setx JAVA_HOME jdk-21.0.2",
    "setx NODE_OPTIONS --max-old-space-size=4096",
    "export PATH=/usr/local/bin2:$PATH",
    "export PASSWORD=$OTHER1234",
    "PORT=3000\nNODE_ENV=production\nLOG_LEVEL=debug2026",
    "curl -u sam https://example.com:8443/a",
    "curl -u $USER:$PASSWORD https://example.com",
    "curl -u user:password https://example.com",
    "redis-cli -h cache2026 -p 6379 ping",
    "https://user:password@example.com",
    "https://user:pass@host",
    "https://USER:YOUR_PASSWORD@example.com",
    "https://$USER:$TOKEN@example.com/shop.git",
    "https://example.com:8443/a?mail=sam@example.com",
    "http://localhost:3000/@fs/home/sam1234/app.ts",
    "ssh://git@github.com:22/sam/shop1234.git",
    "git@github.com:sam/shop1234.git",
    "import x from 'https://esm.sh/@scope/name@1.2.3'",
    "mailto:sam1234@example.com",
    "docker login ghcr.io && docker run -p 8080:8080 app",
    "docker login ghcr.io && mkdir -p project2026",
    "redis-cli ping && tar -a archive2026.tar",
    "tool --sort-key=createdAt2026Desc",
    "tool --primary-key=customerId2026",
    "tool --password=readPassword2(form)",
    "tool --password=user.password2026",
  ])("leaves %s alone", (text) => {
    expect(found(text)).toEqual([])
  })

  test("a long command without an end is read in no time", () => {
    const text = "docker login ".repeat(4_000) + " curl -u ".repeat(4_000) + "--token ".repeat(4_000)
    const began = performance.now()

    expect(findSecrets(text)).toEqual([])
    expect(performance.now() - began).toBeLessThan(2_000)
  })
})
