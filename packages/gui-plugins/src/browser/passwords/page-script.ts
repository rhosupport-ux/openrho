// What runs in a web page for saved passwords: finds its sign-in fields, says when a sign-in was sent, and fills. It
// lives in an isolated world, so no script of the page (nor the agent's, which runs with the page's) can call it, see
// it or read what it was given, until a value stands in a field: that is why it fills only where main tells it to.

/** The isolated world's name. */
export const PASSWORD_WORLD = "openrho-passwords"

/** The world's one global, which only main calls. */
export const PASSWORD_HOOK = "__openrhoPasswords"

/** What the page says to main, through the binding `report`. Every text in it is the page's: data, never trusted. */
export type PageReport =
  /** The sign-in fields a person can see now. */
  | { readonly type: "fields"; readonly username: boolean; readonly password: boolean; readonly code: boolean }
  /** A sign-in, a new account or a changed password was sent. `own`: the person typed it or we filled it, no script of the page. */
  | { readonly type: "sent"; readonly path: string; readonly username: string; readonly password: string; readonly own: boolean }
  /** The person began to type into a password field: once per page. */
  | { readonly type: "typed" }
  /** The first of two steps was sent: the name alone. */
  | { readonly type: "named"; readonly path: string; readonly username: string }

export function passwordScript(report: string) {
  return `(() => {
  if (window !== window.top || globalThis.${PASSWORD_HOOK}) return
  const say = (value) => { try { globalThis[${JSON.stringify(report)}]?.(JSON.stringify(value)) } catch {} }
  const TEXT = new Set(["text", "email", "tel", "number", ""])

  // Whether a clip leaves nothing to see: both sides of an inset meet, or a shape has no size.
  const clipped = (value) => {
    if (/^circle\\(\\s*0(?:\\.\\d+)?(?:px|%)?(?:\\s|\\))/.test(value) || /^polygon\\((?:\\s*0(?:px|%)?\\s+0(?:px|%)?\\s*,?)+\\)$/.test(value)) return true
    const inset = /^inset\\(([^)]*)\\)/.exec(value)
    if (!inset) return false
    const [top = 0, right = top, bottom = top, left = right] = inset[1].split("round")[0].trim().split(/\\s+/).map((part) => (part.endsWith("%") ? parseFloat(part) : 0))
    return top + bottom >= 100 || left + right >= 100
  }

  // Fields nobody can see never count: a page must not collect a password where the person does not notice it.
  const seen = (field) => {
    if (field.disabled || field.readOnly || !field.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false
    const box = field.getBoundingClientRect()
    if (box.width < 20 || box.height < 8) return false
    for (let node = field, light = 1; node instanceof Element; node = node.parentElement ?? node.getRootNode().host) {
      const style = getComputedStyle(node)
      light *= Number(style.opacity) * Math.min(1, ...[...style.filter.matchAll(/opacity\\(([\\d.]+)(%?)\\)/g)].map(([, value, percent]) => Number(value) / (percent ? 100 : 1)))
      if (light < 0.1 || clipped(style.clipPath)) return false
    }
    return box.right + scrollX > 0 && box.bottom + scrollY > 0 && box.left < Math.max(innerWidth, document.documentElement.scrollWidth)
  }

  const all = (root, selector) => {
    const found = [...root.querySelectorAll(selector)]
    for (const node of root.querySelectorAll("*")) if (node.shadowRoot) found.push(...all(node.shadowRoot, selector))
    return found
  }

  const words = (node) => [node.id, node.name, node.placeholder, node.getAttribute("aria-label"), ...[...(node.labels ?? [])].map((label) => label.innerText)].filter(Boolean).join(" ").toLowerCase()
  const hints = (field) => (field.getAttribute("autocomplete") ?? "").toLowerCase().split(/\\s+/)
  const CODE = /\\b(?:otp|totp|2fa|mfa|one.?time|verif\\w* ?code|security ?code|auth\\w* ?code|passcode)\\b|sms.?code|einmal|code.{0,3}(?:sms|v[eé]rif)/
  const NEW = /new|confirm|repeat|again|retype|neu|wiederhol|nouveau|nuev|repet|nuov/
  const OLD = /old|current|existing|alt(?:es)?\\b|aktuell|actuel|actual|attual/
  const JOIN = /sign.?up|regist|create.{0,14}account|join\\b|konto.{0,10}erstell|inscri|crear.{0,10}cuenta/
  const ENTER = /sign.?in|log.?in|log.?on|anmeld|einlogg|connexion|connecter|iniciar|acced|entrar|acesse|inloggen|logga|zaloguj|войти|вход|登录|登入|ログイン|로그인/
  const isCode = (field) => hints(field).includes("one-time-code") || (field.type !== "password" && field.type !== "email" && CODE.test(words(field)))

  const group = (field) => {
    if (field.form) return field.form
    // Fields without a form belong to the smallest box that also holds a button or another field.
    for (let node = field.parentElement ?? field.getRootNode().host; node; node = node.parentElement ?? node.getRootNode().host)
      if (all(node, "input,button,[role=button]").filter((other) => other !== field && (other.type !== "hidden")).length >= 2) return node
    return document.body
  }

  const find = () => {
    const fields = all(document, "input").filter((field) => (TEXT.has(field.type) || field.type === "password" || kept.has(field)) && seen(field))
    const code = fields.filter(isCode)
    const secrets = fields.filter((field) => (field.type === "password" || kept.has(field)) && !code.includes(field))
    const texts = fields.filter((field) => !secrets.includes(field) && !code.includes(field) && field.type !== "number")
    const boxes = new Map()
    for (const field of secrets) boxes.set(group(field), [...(boxes.get(group(field)) ?? []), field])
    const forms = [...boxes].map(([box, list]) => {
      const about = [box.id, box.getAttribute("name"), box.getAttribute("action"), ...all(box, "button,input[type=submit]").map((button) => button.innerText || button.value)].join(" ").toLowerCase()
      const fresh = list.filter((field) => hints(field).includes("new-password"))
      const current = list.find((field) => hints(field).includes("current-password")) ?? list.find((field) => !fresh.includes(field) && OLD.test(words(field)) && !NEW.test(words(field)))
      const rest = list.filter((field) => field !== current && !fresh.includes(field))
      const known = !!current || fresh.length > 0
      const alone = !known && list.length === 1 && (!JOIN.test(about) || ENTER.test(about)) && !NEW.test(words(list[0]))
      const first = !known && list.length === 3 ? list[0] : undefined
      const now = current ?? (alone ? list[0] : first)
      const next = [...fresh, ...rest.filter((field) => field !== now)]
      const before = texts.filter((field) => group(field) === box || !field.form)
      const name = before.find((field) => hints(field).includes("username")) ?? before.find((field) => hints(field).includes("email")) ??
        before.filter((field) => list[0].compareDocumentPosition(field) & Node.DOCUMENT_POSITION_PRECEDING).at(-1)
      return { box, username: name, current: now, fresh: next }
    })
    // The first of two steps: a name alone, on a page that speaks of signing in.
    if (!forms.length) {
      const name = texts.find((field) => hints(field).includes("username")) ??
        texts.find((field) => /user|e-?mail|login|account|identifier|benutzer|usuario|utilisateur/.test(words(field)) && ENTER.test((document.title + " " + (group(field).innerText ?? "").slice(0, 2000)).toLowerCase()) && !JOIN.test((group(field).id + " " + document.title).toLowerCase()))
      if (name) forms.push({ box: group(name), username: name, current: undefined, fresh: [] })
    }
    return { forms, code }
  }

  // A password a "show" button turned into plain text is still one.
  const kept = new WeakSet()
  const filled = new Map()
  // What the person last wrote into each password field. A script can put anything there and send it as theirs.
  const typed = new Map()
  const given = new Set()
  addEventListener("input", (event) => {
    const field = event.composedPath()[0]
    if (!event.isTrusted || !(field instanceof HTMLInputElement) || (field.type !== "password" && !kept.has(field))) return
    if (!typed.size) say({ type: "typed" })
    typed.set(field, field.value)
  }, true)
  const login = (found) => found.forms.find((form) => form.current && !form.fresh.length) ?? found.forms.find((form) => form.username && !form.current && !form.fresh.length)

  let last = ""
  const look = () => {
    for (const field of all(document, "input[type=password]")) kept.add(field)
    const found = find()
    const form = login(found)
    const now = { type: "fields", username: !!form?.username, password: !!form?.current, code: found.code.length > 0 }
    const key = JSON.stringify(now)
    if (key !== last) { last = key; say(now) }
    return now
  }

  // What the page says about the sign-in. A page can write anything here; it only lets the window end, or an offer to
  // save come, and never sends a password. Whole phrases: "failed" alone stands on every dashboard.
  const REFUSED = new RegExp([
    "\\\\b(?:incorrect|invalid|wrong)\\\\b.{0,40}\\\\b(?:password|passcode|pin|code|e-?mail|user ?name|credentials|login|details)\\\\b",
    "\\\\b(?:password|passcode|pin|code|e-?mail|user ?name|credentials|login|details)\\\\b.{0,40}\\\\b(?:incorrect|invalid|wrong|not recogni[sz]ed|(?:do|does|did)(?: not|n.t) match)\\\\b",
    "\\\\baccount\\\\b.{0,40}\\\\b(?:locked|blocked|suspended|disabled|deactivated)\\\\b|\\\\baccess denied\\\\b|\\\\btoo many\\\\b.{0,20}\\\\b(?:attempts|tries|requests)\\\\b",
    "\\\\b(?:sign|log).?(?:in|on)\\\\b.{0,40}\\\\b(?:failed|unsuccessful|denied|blocked)\\\\b|(?:could not|couldn.t|cannot|can.t|unable to) (?:sign|log) (?:you )?(?:in|on)\\\\b",
    "(?:passwort|kennwort|benutzername|zugangsdaten|anmeldedaten|e-mail).{0,40}(?:falsch|ungültig|nicht korrekt|nicht überein)|konto.{0,40}(?:gesperrt|deaktiviert)|(?:anmeldung|login).{0,30}fehlgeschlagen|zu viele.{0,30}versuche",
    "(?:mot de passe|identifiants?|connexion|compte).{0,40}(?:incorrect|invalide|bloqué|refusé|échoué|suspendu)|trop de tentatives",
    "(?:contraseña|senha|usuario|usuário|cuenta|conta|credenciales|credenciais).{0,40}(?:incorret|incorrect|inv[aá]lid|bloquead|suspen)|demasiados intentos|muitas tentativas",
    "неверн.{0,30}(?:парол|логин|данны)|(?:аккаунт|уч[её]тн).{0,40}заблокирован|не удалось войти|слишком много попыток",
    "(?:密码|密碼).{0,8}(?:错误|錯誤|不正确|不正確)|(?:账号|帐号|账户|帳號).{0,10}(?:锁定|鎖定|冻结|停用)|登录失败|登入失敗",
    "パスワード.{0,15}(?:違い|間違|正しくありません)|ログインできません|ログインに失敗|アカウント.{0,10}ロック|비밀번호.{0,15}(?:올바르지|일치하지|잘못)|로그인.{0,10}실패",
  ].join("|"))
  const OUT = /\\b(?:sign|log)[ -]?out\\b|\\bsign off\\b|\\babmelden\\b|\\bausloggen\\b|déconnexion|se déconnecter|cerrar sesión|\\bsair\\b|\\besci\\b|\\buitloggen\\b|выйти|退出登录|登出|ログアウト|로그아웃/
  const LEAVES = /(?:log|sign)[-_]?(?:out|off)|abmelden|deconnexion|cerrar-?sesion/i
  const HELLO = /\\bwelcome\\b|\\bdashboard\\b|\\byou(?:.re| are)(?: now)? (?:signed|logged) in\\b|\\b(?:signed|logged) in as\\b|willkommen|bienvenue|bienvenid|bem-vind|benvenut|добро пожаловать|欢迎|歡迎|ようこそ|환영/
  const ENTRY = /^(?:sign[ -]?in|log[ -]?(?:in|on)|anmelden|einloggen|connexion|se connecter|iniciar sesión|entrar|accedi|inloggen|войти|登录|登入|ログイン|로그인)$/
  // A step that is still to come: the account is not open yet, whatever else the page says.
  const PENDING = /check your (?:e-?mail|inbox|phone)|we(?:.ve| have)? (?:just )?sent (?:you )?an? |verify (?:it.s you|your (?:identity|device))|approve (?:this|the|your) (?:sign|log|request|device)|one more step|(?:two|2)-(?:step|factor)|postfach|wir haben (?:ihnen|dir) .{0,40}(?:gesendet|geschickt)|bestätigen sie|vérifiez votre|revisa tu correo|verifique seu/
  const says = () => {
    // The page itself, or a frame of the same site: what an advertisement says is not the site's word.
    try { if (top.location.origin !== location.origin) return { refused: false, left: false, signed: false, pending: false } } catch { return { refused: false, left: false, signed: false, pending: false } }
    const words = ((document.title || "") + "\\n" + ((document.body && document.body.innerText) || "")).slice(0, 8000).toLowerCase()
    const buttons = all(document, "a,button,[role=button],[role=menuitem],input[type=submit]")
    // The way out of the account, though it may stand in a menu that is closed.
    const out = OUT.test(words) || all(document, "a[href],form[action]").some((node) => LEAVES.test(node.getAttribute("href") ?? node.getAttribute("action") ?? "")) ||
      buttons.some((node) => OUT.test((node.textContent || node.getAttribute("aria-label") || "").slice(0, 80).toLowerCase()))
    // A way out the person can see. A hidden one may sit in the shell of a sign-in page too, so only this one proves the
    // account is open before the password was sent.
    const left = all(document, "a[href],button,[role=button]").some((node) => {
      if (!node.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false
      return LEAVES.test(node.getAttribute("href") ?? "") || OUT.test((node.textContent || node.getAttribute("aria-label") || "").slice(0, 80).toLowerCase())
    })
    const entry = !out && buttons.some((node) => node.checkVisibility() && ENTRY.test((node.innerText || node.value || "").toLowerCase().trim()))
    const refused = !out && REFUSED.test(words)
    return { refused, left, signed: out || (!refused && !entry && HELLO.test(words)), pending: PENDING.test(words) }
  }

  // A step of the site's own that is the person's: a puzzle, or a field with a button that goes on. No search, no news letter.
  const PUZZLE = /recaptcha|hcaptcha|challenges\\.cloudflare|turnstile|arkoselabs|funcaptcha|geetest|captcha-delivery/i
  const SEARCH = /search|query|filter|such|busca|recherch|cerca|zoek|\\bq\\b/
  const ONWARD = /^(?:next|continue|submit|verify|confirm|go on|weiter|best[aä]tig|absenden|pr[uü]fen|continuer|valider|v[eé]rifier|siguiente|continuar|verificar|confirmar|enviar|avanti|conferma|verifica|invia|verder|далее|продолжить|подтвер|继续|下一步|验证|次へ|続ける|確認)/
  const puzzle = () => all(document, "iframe").some((frame) => {
    const box = frame.getBoundingClientRect()
    return PUZZLE.test(frame.src) && !frame.closest(".grecaptcha-badge") && box.width >= 100 && box.height >= 50 && frame.checkVisibility({ opacityProperty: true, visibilityProperty: true })
  })
  const onward = () => all(document, "input").some((field) => TEXT.has(field.type) && seen(field) && !SEARCH.test(words(field)) &&
    all(group(field), "button,input[type=submit],[role=button]").some((button) => button.checkVisibility() && ONWARD.test((button.innerText || button.value || "").toLowerCase().trim())))
  const more = () => puzzle() || onward()

  let timer
  const soon = () => { timer ??= setTimeout(() => { timer = undefined; look() }, 250) }
  const start = () => {
    new MutationObserver(soon).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ["type", "style", "class", "hidden", "disabled", "autocomplete"] })
    look()
  }
  if (document.readyState === "loading") addEventListener("DOMContentLoaded", start, { once: true })
  else start()
  addEventListener("load", soon)

  const sent = (target) => {
    const found = find()
    const form = found.forms.find((form) => form.box === target || form.box.contains?.(target) || target.contains?.(form.box)) ??
      // A button beside fields that stand in no form of their own. Another form (a search) or a link to another page
      // sends no password.
      (target.closest?.("form,a[href]:not([href^='#'],[href^='javascript:'])") ? undefined : found.forms[0])
    if (!form) return
    const secret = (form.fresh.find((field) => field.value) ?? form.current)?.value
    const username = form.username?.value.trim() ?? ""
    if (secret) say({ type: "sent", path: location.pathname.slice(0, 1024), username: username.slice(0, 1024), password: secret.slice(0, 1024), own: given.has(secret) || [...typed.values()].includes(secret) })
    else if (username && !form.current && !form.fresh.length) say({ type: "named", path: location.pathname.slice(0, 1024), username: username.slice(0, 1024) })
  }
  addEventListener("submit", (event) => { if (event.isTrusted) sent(event.composedPath()[0]) }, true)
  addEventListener("keydown", (event) => { const field = event.composedPath()[0]; if (event.isTrusted && event.key === "Enter" && field instanceof HTMLInputElement) sent(group(field)) }, true)
  addEventListener("click", (event) => {
    const button = event.isTrusted && event.composedPath().find((node) => node instanceof Element && node.matches("button,input[type=submit],input[type=button],[role=button],a"))
    if (button && !/show|hide|anzeig|forgot|vergess/.test((button.innerText || button.getAttribute("aria-label") || "").toLowerCase())) sent(button)
  }, true)

  const put = (field, value) => {
    field.focus({ preventScroll: true })
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(field, value)
    for (const name of ["input", "change"]) field.dispatchEvent(new Event(name, { bubbles: true, composed: true }))
  }

  Object.defineProperty(globalThis, "${PASSWORD_HOOK}", { value: Object.freeze({
    look: () => ({ ...look(), more: more(), puzzle: puzzle(), ...says() }),
    /** Fills what the sign-in shows now; says what it filled. */
    fill(username, password) {
      const form = login(find())
      if (!form) return { username: false, password: false }
      if (form.username && username) { put(form.username, username); filled.set(form.username, username) }
      if (form.current) { kept.add(form.current); put(form.current, password); filled.set(form.current, password); given.add(password) }
      return { username: !!form.username, password: !!form.current }
    },
    /** Presses the sign-in's own button. */
    send() {
      const form = login(find())
      if (!form) return false
      const buttons = all(form.box, "button,input[type=submit],[role=button]").filter((button) => button.checkVisibility() && !button.disabled)
      const text = (button) => (button.innerText || button.value || button.getAttribute("aria-label") || "").toLowerCase().trim()
      const other = /show|hide|anzeig|forgot|vergess|passkey|google|apple|github|facebook|microsoft|sso|sign.?up|regist|create|cancel|back/
      const button = buttons.find((button) => ENTER.test(text(button)) && !other.test(text(button))) ??
        buttons.find((button) => button.type === "submit" && !other.test(text(button))) ??
        buttons.find((button) => /next|continue|weiter|suivant|siguiente|avanti|submit/.test(text(button)) && !other.test(text(button)))
      if (button) button.click()
      else if (form.box instanceof HTMLFormElement) form.box.requestSubmit()
      else return false
      return true
    },
    /** Takes back what it filled and what the person typed into a password field; what the site put there stays. */
    wipe() {
      for (const [field, value] of filled) if (field.isConnected && field.value === value) put(field, "")
      for (const field of typed.keys()) if (field.isConnected && field.value) put(field, "")
      filled.clear()
      typed.clear()
      given.clear()
      document.activeElement?.blur?.()
    },
  }) })
})()`
}
