#!/usr/bin/env python3
"""Make rho's RHOBEAR theme from OpenCode's default theme and the rhobear-design tokens (light + night).

usage: python3 script/rho/make-theme.py packages/tui/src/theme/assets/v2/opencode.json packages/tui/src/theme/assets/v2/rhobear.json
       node_modules/.bin/prettier --write packages/tui/src/theme/assets/v2/rhobear.json
Keeps OpenCode's structure (so the theme schema and every component key stay valid) and swaps the colour scales,
diff, syntax and markdown colours for the house ones. Scales run 100 (strongest text) to 900 (ground) in dark mode
and the other way round in light mode, as OpenCode's do.
"""
import copy, json, sys

def mix(fg, bg, a):
    f = [int(fg[i:i + 2], 16) for i in (1, 3, 5)]
    b = [int(bg[i:i + 2], 16) for i in (1, 3, 5)]
    return "#" + "".join(f"{round(x * a + y * (1 - a)):02x}" for x, y in zip(f, b))

NIGHT, LIGHT = "#10192e", "#ffffff"
dark_hue = {
    "gray":   ["#f5f5f7", "#d4d8e3", "#a9b1c7", "#4a5776", "#33405f", "#24314f", "#18233d", "#141e35", NIGHT],
    "purple": ["#f3f0ff", "#d6cfff", "#c6bcff", "#b9adff", "#6d5bd0", "#3a3170", "#262049", "#1a1633", "#0f0c1f"],
    "blue":   ["#eef8ff", "#c4e9ff", "#b0e0ff", "#9ad8ff", "#3d8fd6", "#1f3f63", "#172c47", "#121f33", "#0b1322"],
    "green":  ["#effcf3", "#c4f1d3", "#a9eabf", "#8de4ab", "#2fbf86", "#1b4b3d", "#16342f", "#122420", "#0b1714"],
    "orange": ["#fff8ec", "#ffe7c2", "#ffdca4", "#ffd187", "#e0a72e", "#5a4420", "#3d2f19", "#291f12", "#18120a"],
    "red":    ["#fff1f1", "#ffd0d0", "#ffb7b7", "#ff9e9e", "#d9606a", "#5c2b33", "#3f2027", "#2a161b", "#190d10"],
}
light_hue = {
    "gray":   ["#1d1d1f", "#48484c", "#6e6e73", "#c7c7cc", "#e8e8ed", "#ececf0", "#f5f5f7", "#fafafc", LIGHT],
    "purple": ["#1f1640", "#6b6390", "#9d96bd", "#5a46c8", "#cfc7f2", "#e4dff8", "#f0edfb", "#f7f5fd", "#fcfbfe"],
    "blue":   ["#0f2438", "#5d7690", "#93a9c0", "#1f6fae", "#b9d6ee", "#d8e8f6", "#ebf4fb", "#f5f9fd", "#fbfdff"],
    "green":  ["#0b2617", "#5b7a67", "#93ad9d", "#13703b", "#b6e3c8", "#d6f1e1", "#eaf8f0", "#f4fbf7", "#fbfefc"],
    "orange": ["#2b1f08", "#7a6a4d", "#ab9c80", "#8b6213", "#ead3a4", "#f4e5c6", "#faf2e2", "#fcf8f0", "#fefdf9"],
    "red":    ["#2e1212", "#7e6060", "#b09393", "#bd3d3d", "#ecbcbc", "#f6dada", "#fbecec", "#fdf6f6", "#fffbfb"],
}
def scale(rows):
    out = {k: dict(zip([str(n) for n in range(100, 1000, 100)], v)) for k, v in rows.items()}
    out.update({"accent": "$hue.purple", "interactive": "$hue.purple", "neutral": "$hue.gray"})
    return out

def colours(ink, muted, soft, accent, blue, green, amber, red, ground, dots):
    dot_green, dot_red = dots
    return {
        "text": {"feedback": {"warning": {"base": amber}}},
        "border": {"base": mix(ink, ground, .14)},
        "scrollbar": {"base": mix(ink, ground, .25)},
        "diff": {
            "text": {"added": green, "removed": red, "context": muted, "hunkHeader": soft},
            "background": {"added": mix(dot_green, ground, .16), "removed": mix(dot_red, ground, .16), "context": "$hue.neutral.700"},
            "highlight": {"added": mix(dot_green, ground, .4), "removed": mix(dot_red, ground, .4)},
            "lineNumber": {"text": soft, "background": {"added": mix(dot_green, ground, .24), "removed": mix(dot_red, ground, .24)}},
        },
        "syntax": {"comment": soft, "keyword": accent, "function": blue, "variable": red, "string": green,
                   "number": amber, "type": amber, "operator": muted, "punctuation": ink},
        "markdown": {"text": ink, "heading": accent, "link": blue, "linkText": blue, "code": green, "blockQuote": muted,
                     "emphasis": ink, "strong": ink, "horizontalRule": soft, "listItem": accent,
                     "listEnumeration": accent, "image": blue, "imageText": blue, "codeBlock": ink},
    }

def merge(into, extra):
    for k, v in extra.items():
        if isinstance(v, dict) and isinstance(into.get(k), dict):
            merge(into[k], v)
        else:
            into[k] = v

theme = json.load(open(sys.argv[1]))
out = copy.deepcopy(theme)
dark, light = out["dark"], out["light"]
dark.clear(); dark["hue"] = scale(dark_hue)
merge(dark, colours("#f5f5f7", "#a9b1c7", "#7f89a3", "#b9adff", "#9ad8ff", "#8de4ab", "#ffd187", "#ff9e9e", NIGHT, ("#2fbf86", "#d9606a")))
dialog = theme["light"].get("@dialog")
light.clear(); light["hue"] = scale(light_hue)
merge(light, colours("#1d1d1f", "#6e6e73", "#86868b", "#5a46c8", "#1f6fae", "#13703b", "#8b6213", "#bd3d3d", LIGHT, ("#2fbf86", "#d9606a")))
if dialog:
    light["@dialog"] = dialog
json.dump(out, open(sys.argv[2], "w"), indent=2)
open(sys.argv[2], "a").write("\n")
