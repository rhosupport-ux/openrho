import type { RoomID } from "./model"
import { productMark } from "../brand/product-marks"

/** Each tool's own product sign, the same one its page on our site carries. */
export const MARKS: Record<RoomID, string> = {
  imagine: productMark("imagine"),
  make3d: productMark("shaperho"),
  voice: productMark("voice"),
  search: productMark("search"),
  vision: productMark("vision"),
  computer: productMark("driverho"),
}
