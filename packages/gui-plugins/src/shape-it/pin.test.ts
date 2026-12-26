import { expect, test } from "bun:test"
import { createHash } from "node:crypto"
import fs from "node:fs"
import path from "node:path"

/** The editor's commit these files were taken from. */
const commit = "3f8ac6d3481f9cdfa69016c364ad689378b177f6"

const files = {
  "a/BufferGeometryUtils.js": "c8a8b8dd3e018b5ef2ae0ef8bae598a8ae7f560a368780582f7466db4f11968f",
  "a/FontLoader.js": "3d69b608c7caa1aacfd6811d9f9fbf3aa7b23d6e8e31857fca174057e084ca3a",
  "a/GLTFLoader.js": "df3af729afb5fd928eaa14e4f4597b8c9e62b5d2a2c3c67e2cbe830f8fbef79a",
  "a/OrbitControls.js": "49617c6a9be488e6d5b0a73a71d433c44e3008d07916274d9c9bd13552f1e474",
  "a/RoomEnvironment.js": "b19d6a121380c78f2f5f9a73e9f2a6f5bda4800af3683fa75678cba6d999de09",
  "a/RoundedBoxGeometry.js": "6f9c53dc02b87bd9f7cc3770ba8e581d4e4fdf242cf5031c0e183a4989114511",
  "a/TextGeometry.js": "aa483a01ab28643c6ede91ef455a44811274bbf1fc2f3905cc19cbe3b535811e",
  "a/TransformControls.js": "8aac28db43c1ab7216b8e5016b510dffe3413807534752f5fc4009028a5ecdef",
  "a/apart.js": "976f0c06fa234f8deeab5357e3e1f87de9e55399837a56a3c1b6e5dbfcd7b7c8",
  "a/aside.js": "74a185aa326fc83a474c04c777d81791c016de971696758d64c961ee551cec6d",
  "a/bring.js": "d3e4d65a3da0a20c7168e8ccf7e0efbe64e533b411d2b00bfa52a1c3807a99a3",
  "a/editor.js": "3d6df621e0b48db0e30ec9a25132ed15b14f139869fd4da25c94bafdd537b083",
  "a/esc.js": "2b40f9278cac06cfc82d79734d6069345f3b85b91d40106fcc0fd984ef3a3e5e",
  "a/font.js": "3a85d9e5808fae097e62cba7e6902e3c5ac711908846e0e00c3c52446e01a91f",
  "a/markup.js": "9342fb29a7f4e74664c1be74a7da28f6c8c00dd2bd8b413b40ba06250ef468a3",
  "a/measure.js": "5f99cb72e5c01cf8b900d01e7f3df93a770b8376394ff7857a076dd2e0fd102f",
  "a/meshopt_simplifier.js": "d2e80c60a84c700947f97ab4678cc222a5b9ab409a0745eef2dcaa79bb1ef922",
  "a/more.js": "c0169501e9a4a91e33aa574792492e89dd2d98d837649ce4a08b5eb89c4b9439",
  "a/mount.js": "77d2bdd81a4be103adfbe3f8b5a60d1a635e3bfbef5f83e89a6f4badb8aeaf15",
  "a/parts.js": "ef139070b150825720a4624560d393fb638126fa9256bf4f01810abfcbb8991c",
  "a/pool.js": "4f8a4a620d854916e8c0b5588036ac62737b2931fde4bee0a08c934dd963509e",
  "a/reader.js": "c4dd5069923fb32618df6098d999a4abe9f14e2cf5fb6955e2a072ee565e0d79",
  "a/save.js": "80af09f1296da1de794df8fc50ee97e528333e8ad892d430119e63b24a821fe9",
  "a/split.js": "d2cc4200ba072a57ad300b4c64d157a7ed32d7fce56eb8a1e55cd1209b56b713",
  "a/three.js": "0a3368c165eea773490aec7b77c22de70e3eac288503409256fdbf4d12578416",
  "a/walk.js": "ad9b30ef933f799ba6c624c5bb155e7b1eb3d701a6b7ebc0c240756dbeddfb9b",
  "a/walker.js": "bc5e1cd5b1cb1dfd8305f48c9a86b13ef60dad3bb31a57562f672a5aae24171d",
}

test(`the editor's files are exactly those of ${commit}`, () => {
  const root = path.join(import.meta.dir, "../../vendor/shaperho-editor")

  const found = Object.fromEntries(
    fs
      .readdirSync(root, { recursive: true, encoding: "utf8" })
      .filter((name) => name.endsWith(".js"))
      .map((name) => [
        name.replaceAll("\\", "/"),
        createHash("sha256")
          .update(fs.readFileSync(path.join(root, name)))
          .digest("hex"),
      ]),
  )

  expect(found).toEqual(files)
})
