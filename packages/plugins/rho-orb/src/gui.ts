import { Plugin } from "@openrho/plugin/gui"
import en from "./en"
import { main } from "./main"
import { setup } from "./window"

export default Plugin.define({ i18n: { en }, setup, main })
