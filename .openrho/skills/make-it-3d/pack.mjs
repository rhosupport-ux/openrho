#!/usr/bin/env node
// node pack.mjs: puts the page, your code and three into ONE file, piece.html, that opens with a double click and needs no internet.
import { existsSync, readFileSync, writeFileSync, statSync } from "node:fs"
import { extname } from "node:path"
import { build } from "esbuild"

const types = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif", ".svg": "image/svg+xml", ".glb": "model/gltf-binary", ".gltf": "model/gltf+json", ".bin": "application/octet-stream", ".wasm": "application/wasm", ".mp3": "audio/mpeg", ".wav": "audio/wav", ".ogg": "audio/ogg" }
const loaders = Object.fromEntries(Object.keys(types).map((ending) => [ending, "dataurl"]))
const data = (file) => `data:${types[extname(file).toLowerCase()]};base64,${readFileSync(file).toString("base64")}`
// An import becomes a data URL on its own. A file named at run time (loader.load("./tex.png")) is only a string: put the
// file itself in its place, so the page stays one file.
const inline = (code) => code.replace(/(["'])((?:\.{0,2}\/)?[\w./-]+\.(?:png|jpe?g|webp|gif|svg|glb|gltf|bin|wasm|mp3|wav|ogg))\1/g, (whole, quote, file) => { const local = file.replace(/^\.?\//, ""); return existsSync(local) ? quote + data(local) + quote : whole })

let out
try { out = await build({ entryPoints: ["main.js"], bundle: true, minify: true, write: false, format: "iife", legalComments: "inline", loader: loaders }) }
catch (e) { console.error(e.message); process.exit(1) }
const note = "<!-- Made with OpenRho. Contains three.js, Copyright 2010-2025 three.js authors, MIT license: https://github.com/mrdoob/three.js/blob/dev/LICENSE -->\n"
const code = inline(out.outputFiles[0].text).replaceAll("</script", "<\\/script")
const page = readFileSync("index.html", "utf8")
  .replace(/<script type="importmap">[\s\S]*?<\/script>\s*/, "")
  .replace(/<script type="module" src="\.?\/?main\.js"><\/script>\s*/, "")
  // A stylesheet in the folder goes into the page too, or piece.html would still need it beside it.
  .replace(/<link[^>]*rel=["']?stylesheet["']?[^>]*>/gi, (tag) => { const href = /href=["']([^"']+)["']/i.exec(tag)?.[1]; return href && !/^[a-z]+:/i.test(href) && existsSync(href) ? `<style>\n${readFileSync(href, "utf8")}\n</style>` : tag })
const tag = () => `<script>addEventListener("DOMContentLoaded",()=>{${code}})</script>\n`
writeFileSync("piece.html", note.replace("<!--", "<!doctype html>\n<!--") + (/<\/html>/.test(page) ? page.replace(/<!doctype html>\s*/i, "").replace("</html>", () => tag() + "</html>") : page + tag()))
console.log(`piece.html, ${(statSync("piece.html").size / 1e6).toFixed(1)} MB: open it with a double click`)
