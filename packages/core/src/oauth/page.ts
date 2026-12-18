// Branded HTML pages for local OAuth callback servers.
//
// These are served by the loopback HTTP servers that finish an OAuth exchange
// (MCP, Codex/ChatGPT, xAI, Snowflake, DigitalOcean, ...). The functions return
// a fully self-contained HTML string with no external assets, so they work
// offline and drop into any transport (`res.end(...)`, Effect `response.end`,
// etc.).
//
// The visual language comes from the pinned RHOBEAR house styles.
import { houseCSS } from "./rhobear-design/inline"

export interface CallbackPageOptions {
  /** Friendly integration name shown as a subtitle, e.g. "xAI", "Snowflake", "MCP". */
  provider?: string
  /** Attempt to close the window shortly after success. Defaults to true. */
  autoClose?: boolean
}

export function success(options?: CallbackPageOptions) {
  const provider = options?.provider
  return renderDocument({
    title: "Authorization successful",
    body: renderCard({
      status: "success",
      headline: "Authorization successful",
      message: provider ? `OpenRho is now connected to ${escapeHtml(provider)}.` : "OpenRho is now authorized.",
      footnote: "You can close this window.",
    }),
    script: options?.autoClose === false ? undefined : AUTO_CLOSE_SCRIPT,
  })
}

export function error(detail: string, options?: CallbackPageOptions) {
  const provider = options?.provider
  return renderDocument({
    title: "Authorization failed",
    body: renderCard({
      status: "error",
      headline: "Authorization failed",
      message: provider
        ? `OpenRho couldn't finish connecting to ${escapeHtml(provider)}.`
        : "OpenRho couldn't complete authorization.",
      detail,
      footnote: "Close this window and try again from OpenRho.",
    }),
  })
}

export function cancelled(options?: CallbackPageOptions) {
  const provider = options?.provider
  return renderDocument({
    title: "Authorization cancelled",
    body: renderCard({
      status: "cancelled",
      headline: "Authorization cancelled",
      message: provider ? `You didn't connect OpenRho to ${escapeHtml(provider)}.` : "OpenRho wasn't connected.",
      footnote: "You can close this window.",
    }),
  })
}

export interface BootstrapOptions {
  /** Same-origin path the in-browser script POSTs the parsed callback to. */
  tokenPath: string
  provider?: string
}

// For flows where the credential arrives in the URL fragment (implicit grant),
// the browser must relay it back to the loopback server. This renders a pending
// page whose script reads the fragment, POSTs it to `tokenPath`, then resolves
// to the success or error state in place.
export function bootstrap(options: BootstrapOptions) {
  return renderDocument({
    title: "Finishing sign-in",
    body: renderCard({
      status: "pending",
      headline: "Finishing sign-in",
      message: options.provider
        ? `Completing your ${escapeHtml(options.provider)} authorization.`
        : "Completing authorization.",
      footnote: "You can close this window once sign-in finishes.",
    }),
    script: bootstrapScript(options),
  })
}

export * as OauthCallbackPage from "./page.js"

type Status = "pending" | "success" | "error" | "cancelled"

function renderCard(input: { status: Status; headline: string; message: string; detail?: string; footnote: string }) {
  const detail = input.detail?.trim()
  return `<main class="rb-card card" id="oc-card" data-status="${input.status}" role="status" aria-live="polite">
      <div class="brand">${WORDMARK}</div>
      <div class="status" aria-hidden="true">
        <span class="icon icon-pending">${ICON_SPINNER}</span>
        <span class="icon icon-success">${ICON_CHECK}</span>
        <span class="icon icon-error">${ICON_CROSS}</span>
        <span class="icon icon-cancelled">${ICON_DASH}</span>
      </div>
      <h1 class="headline" id="oc-headline">${escapeHtml(input.headline)}</h1>
      <p class="message" id="oc-message">${input.message}</p>
      <pre class="detail" id="oc-detail"${detail ? "" : " hidden"}>${detail ? escapeHtml(detail) : ""}</pre>
      <p class="footnote" id="oc-footnote">${escapeHtml(input.footnote)}</p>
    </main>`
}

function renderDocument(input: { title: string; body: string; script?: string }) {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="robots" content="noindex" />
    <title>${escapeHtml(input.title)} · OpenRho</title>
    <style>${STYLES}</style>
  </head>
  <body>
    ${input.body}${input.script ? `\n    <script>${input.script}</script>` : ""}
  </body>
</html>`
}

const AUTO_CLOSE_SCRIPT = `setTimeout(function(){try{window.close()}catch(e){}},2500)`

function bootstrapScript(options: BootstrapOptions) {
  return `var PROVIDER=${scriptString(options.provider ?? "")};
var TOKEN_URL=new URL(${scriptString(options.tokenPath)},window.location.origin).href;
(function(){
  var card=document.getElementById("oc-card"),headline=document.getElementById("oc-headline"),message=document.getElementById("oc-message"),detail=document.getElementById("oc-detail"),footnote=document.getElementById("oc-footnote");
  function fail(text){card.dataset.status="error";headline.textContent="Authorization failed";message.textContent=PROVIDER?("OpenRho couldn't finish connecting to "+PROVIDER+"."):"OpenRho couldn't complete authorization.";if(text){detail.textContent=text;detail.hidden=false}footnote.textContent="Close this window and try again from OpenRho."}
  function ok(){card.dataset.status="success";headline.textContent="Authorization successful";message.textContent=PROVIDER?("OpenRho is now connected to "+PROVIDER+"."):"OpenRho is now authorized.";detail.hidden=true;footnote.textContent="You can close this window.";setTimeout(function(){try{window.close()}catch(e){}},2500)}
  try{
    var hash=new URLSearchParams((window.location.hash||"").slice(1));
    var search=new URLSearchParams(window.location.search||"");
    var err=hash.get("error")||search.get("error");
    var errDescription=hash.get("error_description")||search.get("error_description");
    var body=err?{error:err,error_description:errDescription||""}:{access_token:hash.get("access_token")||"",expires_in:hash.get("expires_in")||"0",state:hash.get("state")||""};
    fetch(TOKEN_URL,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}).then(function(res){
      if(!res.ok)return res.text().catch(function(){return""}).then(function(t){throw new Error(t||("callback failed ("+res.status+")"))});
      if(err){fail(errDescription||err);return}
      ok();
    }).catch(function(e){fail(String(e&&e.message?e.message:e))});
  }catch(e){fail(String(e&&e.message?e.message:e))}
})()`
}

function scriptString(value: string) {
  return JSON.stringify(value).replaceAll("<", "\\u003c")
}

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;")
}

const STYLES = `${houseCSS}
  * { box-sizing: border-box; }
  html, body { margin: 0; min-height: 100%; }
  body {
    min-height: 100vh;
    display: grid;
    place-items: center;
    padding: var(--rb-gutter);
    background: var(--rb-ground);
    color: var(--rb-muted);
    font-family: var(--rb-font);
    line-height: var(--rb-leading);
  }
  .card {
    width: min(100%, var(--rb-width-form));
    padding: var(--rb-card-pad);
    text-align: center;
  }
  .brand { display: flex; justify-content: center; margin-bottom: var(--rb-space-6); }
  .brand .wordmark { font-size: var(--rb-size-l); font-weight: var(--rb-weight-strong); color: var(--rb-ink); }
  .status { display: flex; justify-content: center; margin-bottom: var(--rb-space-4); }
  .icon { display: none; line-height: 0; }
  .icon svg { display: block; width: var(--rb-size-xl); height: var(--rb-size-xl); }
  .card[data-status="pending"] .icon-pending,
  .card[data-status="success"] .icon-success,
  .card[data-status="error"] .icon-error,
  .card[data-status="cancelled"] .icon-cancelled { display: block; }
  .icon-success { color: var(--rb-green); }
  .icon-error { color: var(--rb-red); }
  .icon-pending { color: var(--rb-amber); }
  .icon-cancelled { color: var(--rb-muted); }
  .headline { margin: 0; font-size: var(--rb-size-l); font-weight: var(--rb-weight-strong); line-height: var(--rb-leading-tight); color: var(--rb-ink); }
  .message { margin: var(--rb-space-2) 0 0; font-size: var(--rb-size-m); color: var(--rb-muted); }
  .detail {
    margin: var(--rb-space-5) 0 0;
    padding: var(--rb-space-3);
    text-align: left;
    font-family: var(--rb-mono);
    font-size: var(--rb-size-s);
    line-height: var(--rb-leading);
    color: var(--rb-ink);
    background: var(--rb-red-soft);
    border: 0;
    border-radius: var(--rb-radius-xs);
    white-space: pre-wrap;
    word-break: break-word;
    max-height: calc(var(--rb-space-10) + var(--rb-space-9));
    overflow: auto;
  }
  .detail[hidden] { display: none; }
  .footnote { margin: var(--rb-space-6) 0 0; font-size: var(--rb-size-s); color: var(--rb-muted); }
  .spinner { animation: oc-spin calc(var(--rb-dur) * 4) linear infinite; transform-origin: center; }
  @keyframes oc-spin { to { transform: rotate(360deg); } }
`

// rho: the product name as the wordmark (OpenCode's pixel wordmark spelled "opencode").
const WORDMARK = `<span class="wordmark" role="img" aria-label="OpenRho">OpenRho</span>`

const ICON_CHECK = `<svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9" /><path d="m8.5 12.5 2.4 2.4 4.6-5.4" /></svg>`

const ICON_CROSS = `<svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9" /><path d="m9 9 6 6m0-6-6 6" /></svg>`

const ICON_DASH = `<svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9" /><path d="M8.5 12h7" /></svg>`

const ICON_SPINNER = `<svg class="spinner" viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9" opacity="0.2" /><path d="M21 12a9 9 0 0 0-9-9" /></svg>`
