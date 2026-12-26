import { $ } from "bun"
import { chmod, copyFile, mkdir, mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"

// secret-tool and libsecret (LGPL-2.1, github.com/GNOME/libsecret), unmodified from Ubuntu 22.04's first release: the
// oldest C library we meet, and a pocket whose files never change. Their copyright file goes along.
const PACKAGES = [
  {
    file: "universe/libs/libsecret/libsecret-tools_0.20.5-2_amd64.deb",
    sha256: "2fd22e91c2e0e69f7a9e391e2be6c565d310346bbca46a7509a354cdd7d5a917",
  },
  {
    file: "main/libs/libsecret/libsecret-1-0_0.20.5-2_amd64.deb",
    sha256: "60bd53073b4d76ce67f2990eaf1e9b9c5279349a17d7a2bae0c2f9976f4ce58a",
  },
]

/** Fills `into` for the Linux packages. Only x64 is shipped; another processor keeps asking for the system's package. */
export async function fetchLinuxSecret(into: string, cpu: string) {
  await rm(into, { recursive: true, force: true })

  if (cpu !== "x64") return

  const temp = await mkdtemp(path.join(tmpdir(), "linux-secret-"))

  for (const item of PACKAGES) {
    const response = await fetch(`https://archive.ubuntu.com/ubuntu/pool/${item.file}`)

    if (!response.ok) throw new Error(`${item.file}: HTTP ${response.status}`)
    const bytes = await response.arrayBuffer()

    if (new Bun.CryptoHasher("sha256").update(bytes).digest("hex") !== item.sha256)
      throw new Error(`${item.file} is not the file that was pinned`)
    const deb = path.join(temp, path.basename(item.file))
    await Bun.write(deb, bytes)
    await $`dpkg-deb -x ${deb} ${temp}`
  }

  await mkdir(path.join(into, "lib"), { recursive: true })
  await copyFile(path.join(temp, "usr/bin/secret-tool"), path.join(into, "secret-tool"))
  await chmod(path.join(into, "secret-tool"), 0o755)
  await copyFile(
    path.join(temp, "usr/lib/x86_64-linux-gnu/libsecret-1.so.0.0.0"),
    path.join(into, "lib/libsecret-1.so.0"),
  )
  await copyFile(path.join(temp, "usr/share/doc/libsecret-1-0/copyright"), path.join(into, "COPYRIGHT"))
  await rm(temp, { recursive: true, force: true })
}
