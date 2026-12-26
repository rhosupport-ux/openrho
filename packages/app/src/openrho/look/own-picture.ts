const SIDE = 320

/** The person's picture, cut square and made small, so it can be kept beside the other settings. */
export async function smallPicture(file: Blob, size = SIDE) {
  const image = await createImageBitmap(file)
  const canvas = document.createElement("canvas")
  canvas.width = canvas.height = size
  const context = canvas.getContext("2d")

  if (!context) throw new Error("no canvas")
  const side = Math.min(image.width, image.height)
  context.fillStyle = "#fff"
  context.fillRect(0, 0, size, size)
  context.drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, size, size)
  image.close()

  return canvas.toDataURL("image/webp", 0.8)
}
