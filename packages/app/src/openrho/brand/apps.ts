/**
 * Our products, once. Meet Us, the Marketplace's Our apps tab, its belt and its search all read this list, and so do
 * the phones. Names and addresses are the ones in rhobear.ai's footer; `line` is a key of en.ts and says only what is
 * out today; `find` are other words a person may type for it; `belt` is the short line of a product whose only card on
 * the Marketplace's belt comes from here.
 */
export const OUR_PRODUCTS = [
  {
    id: "shaperho",
    sign: "shaperho",
    name: "ShapeRho",
    line: "openrho.meet.shaperho",
    page: "https://rhobear.ai/shaperho",
    app: true,
    open: { room: "make3d" },
    find: ["3d", "forge", "print", "model"],
  },
  {
    id: "gorho",
    sign: "gorho",
    name: "GoRho",
    line: "openrho.meet.gorho",
    belt: "openrho.market.front.gorho.line",
    page: "https://rhobear.ai/gorho",
    app: true,
    find: ["game", "godot", "blender"],
  },
  {
    id: "driverho",
    sign: "driverho",
    name: "DriveRho",
    line: "openrho.meet.driverho",
    page: "https://rhobear.ai/driverho",
    app: true,
    find: ["computer", "mouse", "screen"],
  },
  {
    id: "deskrho",
    sign: "deskrho",
    name: "DeskRho",
    line: "openrho.meet.deskrho",
    page: "https://rhobear.ai/deskrho",
    app: true,
    open: { thing: "deskrho" },
    find: ["phone", "number", "call"],
  },
  {
    id: "demorho",
    sign: "demorho",
    name: "DemoRho",
    line: "openrho.meet.demorho",
    belt: "openrho.market.front.demorho.line",
    page: "https://rhobear.ai/demorho",
    app: true,
    find: ["screenshot", "walkthrough", "capturd", "captur'd", "record"],
  },
  {
    id: "reviews",
    sign: "reviews",
    name: "Reviews",
    line: "openrho.meet.reviews",
    page: "https://rhobear.ai/reviews",
    app: true,
    open: { url: "https://reviews.rhobear.ai/" },
    find: ["code review", "pull request", "github"],
  },
  {
    id: "voice",
    sign: "voice",
    name: "Voice",
    line: "openrho.meet.voice",
    page: "https://rhobear.ai/voice",
    app: false,
    find: ["speech", "talk"],
  },
  {
    id: "mcp",
    sign: "openrho",
    name: "RHOBEAR MCP",
    line: "openrho.meet.mcp",
    page: "https://rhobear.ai/mcp/",
    app: false,
    find: [],
  },
] as const

export type OurProduct = (typeof OUR_PRODUCTS)[number]

/** The ones a person opens or gets: a card each under Our apps. */
export const OUR_APPS = OUR_PRODUCTS.filter((product) => product.app)
