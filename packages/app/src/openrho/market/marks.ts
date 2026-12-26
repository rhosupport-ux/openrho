import type { Family, pages } from "@/marketplace/plugins-model"
import deskrho from "../brand/rb-sign-deskrho.svg"
import { productMark } from "../brand/product-marks"

/** The picture of each of our products, as the shop window draws them. */
export const FAMILY_PICTURE = new Map<Family["id"], string>([
  ["search", productMark("search")],
  ["imagine", productMark("imagine")],
  ["vision", productMark("vision")],
  ["voice", productMark("voice")],
  ["shaperho", productMark("shaperho")],
])

export const PAGE_PICTURE = new Map<(typeof pages)[number]["id"], string>([
  ["deskrho", deskrho],
  ["reviews", productMark("reviews")],
])

export const DRIVERHO_PICTURE = productMark("driverho")

export const SERVERS_PICTURE = productMark("servers")
