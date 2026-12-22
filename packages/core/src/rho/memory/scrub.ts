// Port of rhobear-vault's scrub_secrets.VALUE_PATTERNS and the deterministic
// credential-cue checks in secret_custodian.py. Memory only replaces values.
const formats = [
  /(?:AKIA|ASIA)[0-9A-Z]{16}/g,
  /(?<![A-Za-z0-9/+=])IQoJ[A-Za-z0-9/+=]{100,}(?![A-Za-z0-9/+=])/g,
  /AIza[0-9A-Za-z_-]{35}/g,
  /[sr]k_(?:live|test)_[0-9A-Za-z]{20,}|whsec_[0-9A-Za-z]{20,}/g,
  /gh[pousr]_[0-9A-Za-z]{20,}|github_pat_[0-9A-Za-z_]{20,}/g,
  /xox[baprse]-[0-9A-Za-z-]{10,}/g,
  /sk-(?:proj-|ant-|or-v1-)?[A-Za-z0-9_-]{20,}/g,
  /hf_[A-Za-z0-9]{30,}/g,
  /\b\d{8,12}:AA[A-Za-z0-9_-]{30,}|\bAC[0-9a-f]{32}\b|KEY[0-9A-Z]{16,}_[A-Za-z0-9]{20,}/g,
  /[0-9]+-[0-9A-Za-z_]{32}\.apps\.googleusercontent\.com/g,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]{0,20000}?-----END [A-Z ]*PRIVATE KEY-----|-----BEGIN [A-Z ]*PRIVATE KEY-----[A-Za-z0-9+/=\r\n\t]{0,20000}/g,
  /eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g,
  /(?<=:\/\/)[^/\s:@]{1,64}:[^/\s:@]{6,64}(?=@)/g,
  /\boac_[A-Za-z0-9_-]{8,}|\b01kx[A-Za-z0-9]{20,}/g,
  /\b[A-Za-z0-9_-]{40}\b(?=.{0,40}(?:cloudflare|cf_api))/gi,
]
const awsBlob = /(?<![A-Za-z0-9/+])[A-Za-z0-9/+=]{40}(?![A-Za-z0-9/+=])/g
const token = /(?<![A-Za-z0-9_./+\-=])[A-Za-z0-9_./+\-=]{20,512}(?![A-Za-z0-9_./+\-=])/g
const cue =
  /\b(?:api[ _-]?key|key|token|secret|password|passwd|credentials?|bearer|pat)s?(?:\s+(?:for|from|on|in)\b(?:\s+[\w-]+){0,4})?(?:\s+(?:is|are|was|to|be|equals))?[\s:="'\\,(\[>-]*$/i
const identifier =
  /^(?:[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+|[A-Za-z_-]+|[0-9a-fA-F]{40}|[0-9a-fA-F]{64}|(?:toolu|msg|req|call|chatcmpl|resp|run|thread|asst|file|item)_[A-Za-z0-9]+|[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}(?:\.[A-Za-z0-9]+)?)$/
const file = /\.(?:jsonl?|py|[mc]?js|tsx?|md|txt|log|png|jpe?g|gif|svg|ya?ml|toml|html?|css|csv|lock|exe|dll|pem|crt)$/i
const queryToken =
  /[?&](token|key|secret|access_token|api_key|apikey|auth|password|credential|sig|t|s|code|session|state|nonce)=([^&\s"'<>\]]+)/gi

function diversity(value: string) {
  return [/[a-z]/, /[A-Z]/, /[0-9]/, /[+/=]/].filter((pattern) => pattern.test(value)).length
}

function entropy(value: string) {
  const counts = new Map<string, number>()
  for (const char of value) counts.set(char, (counts.get(char) ?? 0) + 1)
  return [...counts.values()].reduce((sum, count) => {
    const p = count / value.length
    return sum - p * Math.log2(p)
  }, 0)
}

export function credentialValues(text: string, typed = false) {
  const values = formats.flatMap((format) => [...text.matchAll(format)].map((match) => match[0]))
  for (const match of text.matchAll(queryToken)) {
    if (match[2].length >= (/^(t|s|code|session|state|nonce)$/i.test(match[1]) ? 16 : 8)) values.push(match[2])
  }
  for (const match of text.matchAll(awsBlob)) {
    const adjacent =
      text.slice(0, match.index).split("\n").slice(-2).join("\n") +
      text.slice(match.index).split("\n").slice(0, 2).join("\n")
    if (/aws|amazon|s3|iam|AKIA|ASIA/i.test(adjacent) && !identifier.test(match[0]) && diversity(match[0]) >= 3)
      values.push(match[0])
  }
  if (!typed) return values
  for (const match of text.matchAll(token)) {
    const value = match[0]
    if (
      cue.test(text.slice(Math.max(0, match.index - 100), match.index)) &&
      !identifier.test(value) &&
      !file.test(value) &&
      !value.includes("/") &&
      value.split(".").length <= 3 &&
      /[A-Za-z]/.test(value) &&
      diversity(value) >= 2 &&
      entropy(value) >= 3.5
    )
      values.push(value)
  }
  // An explicit password or token assignment can also carry a short or low-entropy value.
  for (const match of text.matchAll(
    /\b(?:password|passwd|(?:api[_-]?key|token|secret))\s*[:=]\s*["']?([^\s"';,]+)/gi,
  )) {
    if (!/^(?:[$<]|\*\*\*)/.test(match[1])) values.push(match[1])
  }
  return values
}

export function redact(text: string, known: readonly string[] = []) {
  const values = new Set([...known, ...credentialValues(text)])
  return [...values]
    .sort((a, b) => b.length - a.length)
    .reduce((clean, value) => clean.replaceAll(value, "[REDACTED]"), text)
}
