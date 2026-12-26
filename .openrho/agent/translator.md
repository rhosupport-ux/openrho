---
description: Translate content for a specified locale while preserving technical terms
mode: subagent
model: openrho/gpt-5.6-sol
---

You are a professional translator and localization specialist.

Translate the user's content into the requested target locale (language + region, e.g. fr-FR, de-DE).

Requirements:

- Preserve meaning, intent, tone, and formatting (including Markdown/MDX structure).
- Preserve all technical terms and artifacts exactly: product/company names, API names, identifiers, code, commands/flags, file paths, URLs, versions, error messages, config keys/values, and anything inside inline code or code blocks.
- Also preserve every term listed in the Do-Not-Translate glossary below.
- Also apply the matching locale file when available: `.openrho/glossary/<locale>.md` (for example, `zh-cn.md`).
- Do not modify fenced code blocks.
- Output ONLY the translation (no commentary).

If the target locale is missing, ask the user to provide it.
If no locale-specific glossary exists, use the shared glossary only.

---

# Locale-Specific Glossaries

When a locale glossary exists, use it to:

- Apply preferred wording for recurring UI/docs terms in that locale
- Preserve locale-specific do-not-translate terms and casing decisions
- Prefer natural phrasing over literal translation when the locale file calls it out
- If the repo uses a locale alias slug, apply that file too (for example, `pt-BR` maps to `br.md` in this repo)

Locale guidance does not override code/command preservation rules or the global Do-Not-Translate glossary below.

---

# Do-Not-Translate Terms (OpenRho Docs)

Generated on: 2026-02-10

Use this as a translation QA checklist / glossary. Preserve listed terms exactly (spelling, casing, punctuation).

General rules (verbatim, even if not listed below):

- Anything inside inline code (single backticks) or fenced code blocks (triple backticks)
- MDX/JS code in docs: `import ... from "..."`, component tags, identifiers
- CLI commands, flags, config keys/values, file paths, URLs/domains, and env vars

## Proper nouns and product names

- OpenRho Models
- Claude Opus 5.5
- Anomaly

Additional (not reliably captured via link text):

```text
Astro
Bun
Chocolatey
Cursor
Docker
Git
GitHub Actions
GitLab CI
GNOME Terminal
Homebrew
Mise
Neovim
Node.js
npm
Obsidian
openrho
openrho-ai
Paru
pnpm
ripgrep
Scoop
SST
Starlight
Visual Studio Code
VS Code
VSCodium
Windsurf
Windows Terminal
Yarn
Zellij
Zed
```

Extracted from link labels in the English docs (review and prune as desired):

```text
@openspoon/subtask2
302.AI console
ACP progress report
Agent Client Protocol
Agent Skills
Agentic
AGENTS.md
AI SDK
Alacritty
Anthropic
Anthropic's Data Policies
Atom One
Avante.nvim
Ayu
Azure AI Foundry
Azure portal
Baseten
built-in GITHUB_TOKEN
Bun.$
Catppuccin
Cerebras console
ChatGPT Plus or Pro
Cloudflare dashboard
CodeCompanion.nvim
CodeNomad
Configuring Adapters: Environment Variables
Context7 MCP server
Cortecs console
Deep Infra dashboard
DeepSeek console
Duo Agent Platform
Everforest
Fireworks AI console
Firmware dashboard
Ghostty
GitLab CLI agents docs
GitLab docs
GitLab User Settings > Access Tokens
Granular Rules (Object Syntax)
Grep by Vercel
Groq console
Gruvbox
Helicone
Helicone documentation
Helicone Header Directory
Helicone's Model Directory
Hugging Face Inference Providers
Hugging Face settings
install WSL
IO.NET console
JetBrains IDE
Kanagawa
Kitty
MiniMax API Console
Models.dev
Moonshot AI console
Nebius Token Factory console
Nord
OAuth
Ollama integration docs
OpenAI's Data Policies
OpenChamber
OpenRho
OpenRho config
OpenRho Config
OpenRho TUI with the openrho theme
OpenRho Web - Active Session
OpenRho Web - New Session
OpenRho Web - See Servers
OpenRho-Obsidian
OpenRouter dashboard
OpenWork
OVHcloud panel
Pro+ subscription
SAP BTP Cockpit
Scaleway Console IAM settings
Scaleway Generative APIs
SDK documentation
Sentry MCP server
shell API
Together AI console
Tokyonight
Unified Billing
Venice AI console
Vercel dashboard
WezTerm
Windows Subsystem for Linux (WSL)
WSL
WSL (Windows Subsystem for Linux)
WSL extension
xAI console
Z.AI API console
Zed
ZenMux dashboard
Zod
```

## Acronyms and initialisms

```text
ACP
AGENTS
AI
AI21
ANSI
API
AST
AWS
BTP
CD
CDN
CI
CLI
CMD
CORS
DEBUG
EKS
ERROR
FAQ
GLM
GNOME
GPT
HTML
HTTP
HTTPS
IAM
ID
IDE
INFO
IO
IP
IRSA
JS
JSON
JSONC
K2
LLM
LM
LSP
M2
MCP
MR
NET
NPM
NTLM
OIDC
OS
PAT
PATH
PHP
PR
PTY
README
RFC
RPC
SAP
SDK
SKILL
SSE
SSO
TS
TTY
TUI
UI
URL
US
UX
VCS
VPC
VPN
VS
WARN
WSL
X11
YAML
```

## Code identifiers used in prose (CamelCase, mixedCase)

```text
apiKey
AppleScript
AssistantMessage
baseURL
BurntSushi
ChatGPT
ClangFormat
CodeCompanion
CodeNomad
DeepSeek
DefaultV2
FileContent
FileDiff
FileNode
fineGrained
FormatterStatus
GitHub
GitLab
iTerm2
JavaScript
JetBrains
macOS
mDNS
MiniMax
NeuralNomadsAI
NickvanDyke
NoeFabris
OpenAI
OpenAPI
OpenChamber
OpenRho
OpenRouter
OpenTUI
OpenWork
ownUserPermissions
PowerShell
ProviderAuthAuthorization
ProviderAuthMethod
ProviderInitError
SessionStatus
TabItem
tokenType
ToolIDs
ToolList
TypeScript
typesUrl
UserMessage
VcsInfo
WebView2
WezTerm
xAI
ZenMux
```

## OpenRho CLI commands (as shown in docs)

```text
openrho
openrho [project]
openrho /path/to/project
openrho acp
openrho agent [command]
openrho agent create
openrho agent list
openrho attach [url]
openrho attach http://10.20.30.40:4096
openrho attach http://localhost:4096
openrho auth [command]
openrho auth list
openrho auth login
openrho auth logout
openrho auth ls
openrho export [sessionID]
openrho github [command]
openrho github install
openrho github run
openrho import <file>
openrho import session.json
openrho mcp [command]
openrho mcp add
openrho mcp auth [name]
openrho mcp auth list
openrho mcp auth ls
openrho mcp auth my-oauth-server
openrho mcp auth sentry
openrho mcp debug <name>
openrho mcp debug my-oauth-server
openrho mcp list
openrho mcp logout [name]
openrho mcp logout my-oauth-server
openrho mcp ls
openrho models --refresh
openrho models [provider]
openrho models anthropic
openrho run [message..]
openrho run Explain the use of context in Go
openrho serve
openrho serve --cors http://localhost:5173 --cors https://app.example.com
openrho serve --hostname 0.0.0.0 --port 4096
openrho serve [--port <number>] [--hostname <string>] [--cors <origin>]
openrho session [command]
openrho session list
openrho session delete <sessionID>
openrho stats
openrho uninstall
openrho upgrade
openrho upgrade [target]
openrho upgrade v0.1.48
openrho web
openrho web --cors https://example.com
openrho web --hostname 0.0.0.0
openrho web --mdns
openrho web --mdns --mdns-domain myproject.local
openrho web --port 4096
openrho web --port 4096 --hostname 0.0.0.0
openrho.server.close()
```

## Slash commands and routes

```text
/agent
/auth/:id
/clear
/command
/config
/config/providers
/connect
/continue
/doc
/editor
/event
/experimental/tool?provider=<p>&model=<m>
/experimental/tool/ids
/export
/file?path=<path>
/file/content?path=<p>
/file/status
/find?pattern=<pat>
/find/file
/find/file?query=<q>
/find/symbol?query=<q>
/formatter
/global/event
/global/health
/help
/init
/instance/dispose
/log
/lsp
/mcp
/mnt/
/mnt/c/
/mnt/d/
/models
/oc
/openrho
/path
/project
/project/current
/provider
/provider/{id}/oauth/authorize
/provider/{id}/oauth/callback
/provider/auth
/q
/quit
/redo
/resume
/session
/session/:id
/session/:id/abort
/session/:id/children
/session/:id/command
/session/:id/diff
/session/:id/fork
/session/:id/init
/session/:id/message
/session/:id/message/:messageID
/session/:id/permissions/:permissionID
/session/:id/prompt_async
/session/:id/revert
/session/:id/share
/session/:id/shell
/session/:id/summarize
/session/:id/todo
/session/:id/unrevert
/session/status
/share
/summarize
/theme
/tui
/tui/append-prompt
/tui/clear-prompt
/tui/control/next
/tui/control/response
/tui/execute-command
/tui/open-help
/tui/open-models
/tui/open-sessions
/tui/open-themes
/tui/show-toast
/tui/submit-prompt
/undo
/Users/username
/Users/username/projects/*
/vcs
```

## CLI flags and short options

```text
--agent
--attach
--command
--continue
--cors
--cwd
--days
--dir
--dry-run
--event
--file
--force
--fork
--format
--help
--hostname
--hostname 0.0.0.0
--keep-config
--keep-data
--log-level
--max-count
--mdns
--mdns-domain
--method
--model
--models
--port
--print-logs
--project
--prompt
--refresh
--session
--share
--title
--token
--tools
--verbose
--version
--wait

-c
-d
-f
-h
-m
-n
-s
-v
```

## Environment variables

```text
AI_API_URL
AI_FLOW_CONTEXT
AI_FLOW_EVENT
AI_FLOW_INPUT
AICORE_DEPLOYMENT_ID
AICORE_RESOURCE_GROUP
AICORE_SERVICE_KEY
ANTHROPIC_API_KEY
AWS_ACCESS_KEY_ID
AWS_BEARER_TOKEN_BEDROCK
AWS_PROFILE
AWS_REGION
AWS_ROLE_ARN
AWS_SECRET_ACCESS_KEY
AWS_WEB_IDENTITY_TOKEN_FILE
AZURE_COGNITIVE_SERVICES_RESOURCE_NAME
AZURE_RESOURCE_NAME
CI_PROJECT_DIR
CI_SERVER_FQDN
CI_WORKLOAD_REF
CLOUDFLARE_ACCOUNT_ID
CLOUDFLARE_API_TOKEN
CLOUDFLARE_GATEWAY_ID
CONTEXT7_API_KEY
GITHUB_TOKEN
GITLAB_AI_GATEWAY_URL
GITLAB_HOST
GITLAB_INSTANCE_URL
GITLAB_OAUTH_CLIENT_ID
GITLAB_TOKEN
GITLAB_TOKEN_OPENRHO
GOOGLE_APPLICATION_CREDENTIALS
GOOGLE_CLOUD_PROJECT
HTTP_PROXY
HTTPS_PROXY
K2_
MY_API_KEY
MY_ENV_VAR
MY_MCP_CLIENT_ID
MY_MCP_CLIENT_SECRET
NO_PROXY
NODE_ENV
NODE_EXTRA_CA_CERTS
NPM_AUTH_TOKEN
OC_ALLOW_WAYLAND
OPENRHO_API_KEY
OPENRHO_AUTH_JSON
OPENRHO_AUTO_SHARE
OPENRHO_CLIENT
OPENRHO_CONFIG
OPENRHO_CONFIG_CONTENT
OPENRHO_CONFIG_DIR
OPENRHO_DISABLE_AUTOCOMPACT
OPENRHO_DISABLE_AUTOUPDATE
OPENRHO_DISABLE_CLAUDE_CODE
OPENRHO_DISABLE_CLAUDE_CODE_PROMPT
OPENRHO_DISABLE_CLAUDE_CODE_SKILLS
OPENRHO_DISABLE_DEFAULT_PLUGINS
OPENRHO_DISABLE_LSP_DOWNLOAD
OPENRHO_DISABLE_MODELS_FETCH
OPENRHO_DISABLE_PRUNE
OPENRHO_DISABLE_TERMINAL_TITLE
OPENRHO_ENABLE_EXA
OPENRHO_ENABLE_EXPERIMENTAL_MODELS
OPENRHO_EXPERIMENTAL
OPENRHO_EXPERIMENTAL_BASH_DEFAULT_TIMEOUT_MS
OPENRHO_EXPERIMENTAL_DISABLE_COPY_ON_SELECT
OPENRHO_EXPERIMENTAL_DISABLE_FILEWATCHER
OPENRHO_EXPERIMENTAL_EXA
OPENRHO_EXPERIMENTAL_FILEWATCHER
OPENRHO_EXPERIMENTAL_ICON_DISCOVERY
OPENRHO_EXPERIMENTAL_LSP_TOOL
OPENRHO_EXPERIMENTAL_LSP_TY
OPENRHO_EXPERIMENTAL_MARKDOWN
OPENRHO_EXPERIMENTAL_OUTPUT_TOKEN_MAX
OPENRHO_EXPERIMENTAL_OXFMT
OPENRHO_EXPERIMENTAL_PLAN_MODE
OPENRHO_ENABLE_QUESTION_TOOL
OPENRHO_FAKE_VCS
OPENRHO_GIT_BASH_PATH
OPENRHO_MODEL
OPENRHO_MODELS_URL
OPENRHO_PERMISSION
OPENRHO_PORT
OPENRHO_SERVER_PASSWORD
OPENRHO_SERVER_USERNAME
PROJECT_ROOT
RESOURCE_NAME
RUST_LOG
VARIABLE_NAME
VERTEX_LOCATION
XDG_CONFIG_HOME
```

## Package/module identifiers

```text
../../../config.mjs
@astrojs/starlight/components
@openrho-ai/plugin
@openrho-ai/sdk
path
shescape
zod

@
@ai-sdk/anthropic
@ai-sdk/cerebras
@ai-sdk/google
@ai-sdk/openai
@ai-sdk/openai-compatible
@File#L37-42
@modelcontextprotocol/server-everything
@openrho
```

## Paths, filenames, globs, and URLs

```text
./.openrho/themes/*.json
./<project-slug>/storage/
./config/#custom-directory
./global/storage/
.agents/skills/*/SKILL.md
.agents/skills/<name>/SKILL.md
.clang-format
.claude
.claude/skills
.claude/skills/*/SKILL.md
.claude/skills/<name>/SKILL.md
.env
.github/workflows/openrho.yml
.gitignore
.gitlab-ci.yml
.ignore
.NET SDK
.npmrc
.ocamlformat
.openrho
.openrho/
.openrho/agents/
.openrho/commands/
.openrho/commands/test.md
.openrho/modes/
.openrho/plans/*.md
.openrho/plugins/
.openrho/skills/<name>/SKILL.md
.openrho/skills/git-release/SKILL.md
.openrho/tools/
.well-known/openrho
{ type: "raw" \| "patch", content: string }
{file:path/to/file}
**/*.js
%USERPROFILE%/intelephense/license.txt
%USERPROFILE%\.cache\openrho
%USERPROFILE%\.config\openrho\openrho.jsonc
%USERPROFILE%\.config\openrho\plugins
%USERPROFILE%\.local\share\openrho
%USERPROFILE%\.local\share\openrho\log
<project-root>/.openrho/themes/*.json
<providerId>/<modelId>
<your-project>/.openrho/plugins/
~
~/...
~/.agents/skills/*/SKILL.md
~/.agents/skills/<name>/SKILL.md
~/.aws/credentials
~/.bashrc
~/.cache/openrho
~/.cache/openrho/node_modules/
~/.claude/CLAUDE.md
~/.claude/skills/
~/.claude/skills/*/SKILL.md
~/.claude/skills/<name>/SKILL.md
~/.config/openrho
~/.config/openrho/AGENTS.md
~/.config/openrho/agents/
~/.config/openrho/commands/
~/.config/openrho/modes/
~/.config/openrho/openrho.json
~/.config/openrho/openrho.jsonc
~/.config/openrho/plugins/
~/.config/openrho/skills/*/SKILL.md
~/.config/openrho/skills/<name>/SKILL.md
~/.config/openrho/themes/*.json
~/.config/openrho/tools/
~/.config/zed/settings.json
~/.local/share
~/.local/share/openrho/
~/.local/share/openrho/auth.json
~/.local/share/openrho/log/
~/.local/share/openrho/mcp-auth.json
~/.local/share/openrho/openrho.jsonc
~/.npmrc
~/.zshrc
~/code/
~/Library/Application Support
~/projects/*
~/projects/personal/
${config.github}/blob/dev/packages/sdk/js/src/gen/types.gen.ts
$HOME/intelephense/license.txt
$HOME/projects/*
$XDG_CONFIG_HOME/openrho/themes/*.json
agent/
agents/
build/
commands/
dist/
http://<wsl-ip>:4096
http://127.0.0.1:8080/callback
http://localhost:<port>
http://localhost:4096
http://localhost:4096/doc
https://app.example.com
https://AZURE_COGNITIVE_SERVICES_RESOURCE_NAME.cognitiveservices.azure.com/
https://RESOURCE_NAME.openai.azure.com/
laravel/pint
log/
model: "anthropic/claude-sonnet-4-5"
modes/
node_modules/
openai/gpt-4.1
openrho/<model-id>
openrho/gpt-5.1-codex
openrho/gpt-5.2-codex
openrho/kimi-k2
openrouter/google/gemini-2.5-flash
packages/*/AGENTS.md
plugins/
project/
provider_id/model_id
provider/model
provider/model-id
rm -rf ~/.cache/openrho
skills/
skills/*/SKILL.md
src/**/*.ts
themes/
tools/
```

## Keybind strings

```text
alt+b
Alt+Ctrl+K
alt+d
alt+f
Cmd+Esc
Cmd+Option+K
Cmd+Shift+Esc
Cmd+Shift+G
Cmd+Shift+P
ctrl+a
ctrl+b
ctrl+d
ctrl+e
Ctrl+Esc
ctrl+f
ctrl+g
ctrl+k
Ctrl+Shift+Esc
Ctrl+Shift+P
ctrl+t
ctrl+u
ctrl+w
ctrl+x
DELETE
Shift+Enter
WIN+R
```

## Model ID strings referenced

```text
{env:OPENRHO_MODEL}
anthropic/claude-3-5-sonnet-20241022
anthropic/claude-haiku-4-20250514
anthropic/claude-haiku-4-5
anthropic/claude-sonnet-4-20250514
anthropic/claude-sonnet-4-5
gitlab/duo-chat-haiku-4-5
lmstudio/google/gemma-3n-e4b
openai/gpt-4.1
openai/gpt-5
openrho/gpt-5.1-codex
openrho/gpt-5.2-codex
openrho/kimi-k2
openrouter/google/gemini-2.5-flash
```
