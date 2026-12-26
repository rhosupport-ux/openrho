export async function writeClipboardText(value: string) {
  if (navigator.clipboard) return navigator.clipboard.writeText(value)

  const field = document.createElement("textarea")
  field.value = value
  field.style.position = "fixed"
  field.style.opacity = "0"
  document.body.appendChild(field)
  field.select()
  const copied = document.execCommand("copy")
  field.remove()

  if (!copied) throw new Error("Clipboard copy was rejected")
}
