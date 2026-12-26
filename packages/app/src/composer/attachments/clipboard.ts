// Excel, Word and others put a picture of what was copied beside its words. The words are what was meant: the numbers
// of a table, not a drawing of them. A picture file copied in a file manager carries no text, or only its own name.
export function picturesOfWords(files: readonly Pick<File, "type">[], text: string) {
  const words = text.trim()

  return (
    words.length > 0 &&
    files.every((file) => file.type.startsWith("image/")) &&
    !words.split(/\r?\n/).every((line) => /^[^\t]*\.(?:png|jpe?g|gif|webp|bmp|tiff?|heic|avif|svg)$/i.test(line.trim()))
  )
}
