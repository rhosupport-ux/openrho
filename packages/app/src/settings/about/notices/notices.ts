import apache from "./apache-2.0.txt?raw"
import betterOfficeNotice from "./betteroffice-notice.txt?raw"
import { crates, crateTexts } from "./crates"
import { fonts } from "./fonts"
import lgpl from "./lgpl-2.1.txt?raw"
import mgopen from "./mgopen.txt?raw"
import mit from "./mit.txt?raw"
import nerdFontsLicenses from "./nerd-fonts-licenses.txt?raw"
import nerdFontsNotice from "./nerd-fonts-notice.txt?raw"

/**
 * Third-party software that ships inside the app, with the attribution its license asks redistributions to carry.
 * Notices and license texts are reproduced verbatim from each project, so they are not translated.
 */
export const notices = [
  {
    name: "OpenMono",
    detail: undefined,
    detailKey: "settings.about.notices.openMono" as const,
    // The font has no public page to link to yet.
    url: undefined,
    license: "SIL Open Font License 1.1",
    // The copyright lines of public/assets/OpenMono-OFL.txt; script/openmono.py fails when they differ.
    notice: [
      "Copyright (c) 2015-2026, Renzhi Li (aka. Belleve Invis, belleve@typeof.net)",
      "Copyright (c) 2025, Ahmed Hatem (https://github.com/ahatem).",
      "Copyright (c) 2026, Anomaly.",
    ].join("\n"),
    text: fonts.license,
  },
  {
    name: "Nerd Fonts",
    detail: undefined,
    detailKey: "settings.about.notices.nerdFonts" as const,
    url: "https://github.com/ryanoasis/nerd-fonts",
    license: "MIT, CC BY 4.0, Apache License 2.0, SIL Open Font License 1.1, The Unlicense",
    notice: nerdFontsNotice.trim(),
    // Each set's license file from its own repository, with the commit it came from. Material Design Icons names the
    // Apache License 2.0 without its text.
    text: `${nerdFontsLicenses.trim()}\n\n${apache}`,
  },
  {
    name: "BetterOffice",
    detail: "@betteroffice/docx, @betteroffice/xlsx, @betteroffice/pptx, @betteroffice/fonts",
    detailKey: undefined,
    url: "https://github.com/openooxml/betteroffice",
    license: "Apache License 2.0",
    notice: `${betterOfficeNotice.trim()}\nCopyright 2026 The OpenOOXML contributors`,
    text: apache,
  },
  {
    name: "eigenpal docx editor",
    detail: undefined,
    detailKey: "settings.about.notices.eigenpal" as const,
    url: "https://github.com/eigenpal/docx-editor",
    license: "Apache License 2.0",
    notice: "Copyright 2026 EigenPal Inc.",
    text: apache,
  },
  {
    name: "taste-skill",
    detail: "Design skills style-raw, style-quiet, style-rich, redesign (shortened and changed)",
    detailKey: undefined,
    url: "https://github.com/Leonxlnx/taste-skill",
    license: "MIT License",
    notice: "Copyright (c) 2026 Leonxlnx",
    text: mit,
  },
  {
    name: "frontend-design",
    detail: "Design skill frontend-design",
    detailKey: undefined,
    url: "https://github.com/anthropics/skills",
    license: "Apache License 2.0",
    notice: "Published by Anthropic in github.com/anthropics/skills. Included unchanged.",
    text: apache,
  },
  {
    name: "three.js",
    detail: "three, and the copy inside the 3D editor",
    detailKey: undefined,
    url: "https://github.com/mrdoob/three.js",
    license: "MIT License",
    notice: "Copyright (c) 2010-2024 three.js authors",
    text: mit,
  },
  {
    name: "meshoptimizer",
    detail: "The simplifier inside the 3D editor",
    detailKey: undefined,
    url: "https://github.com/zeux/meshoptimizer",
    license: "MIT License",
    notice: "Copyright (c) 2016-2026 Arseny Kapoulkine",
    text: mit,
  },
  {
    name: "Helvetiker (MgOpen Moderna)",
    detail: "The letters of the 3D editor",
    detailKey: undefined,
    url: "https://github.com/mrdoob/three.js/tree/r160/examples/fonts",
    license: "MgOpen license",
    notice: "Copyright (c) Magenta ltd, 2004",
    text: mgopen,
  },
  {
    name: "libsecret",
    detail: "secret-tool and its library, in the Linux packages, unmodified",
    detailKey: undefined,
    url: "https://gitlab.gnome.org/GNOME/libsecret",
    license: "GNU Lesser General Public License 2.1 or later",
    notice: [
      "Copyright Collabora Ltd",
      "Copyright Red Hat Inc",
      "Copyright Stef Walter",
      "Source: https://archive.ubuntu.com/ubuntu/pool/main/libs/libsecret/libsecret_0.20.5.orig.tar.xz",
    ].join("\n"),
    text: lgpl,
  },
]

/**
 * The Rust crates the BetterOffice wasm engines compile in, generated from the published Cargo.lock and crate
 * tarballs. Each crate keeps its own copyright lines; license texts are stored once and referenced by id.
 */
export const crateNotices = {
  crates,
  texts: [...crateTexts, { id: "apache-2.0", license: "Apache-2.0", title: "Apache License 2.0", text: apache }],
}
