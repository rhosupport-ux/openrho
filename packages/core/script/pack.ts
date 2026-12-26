#!/usr/bin/env bun
import path from "node:path"
import { pack } from "@openrho/script/pack"

await pack(path.resolve(import.meta.dir, ".."), { types: "./dist/types/" })
