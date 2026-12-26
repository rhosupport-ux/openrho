;(function () {
  var key = "openrho-theme-id"
  var themeId = localStorage.getItem(key) || "openrho"

  var scheme = localStorage.getItem("openrho-color-scheme") || "system"
  var isDark = scheme === "dark" || (scheme === "system" && matchMedia("(prefers-color-scheme: dark)").matches)
  var mode = isDark ? "dark" : "light"

  // A custom theme's cached background, so the page keeps its colour until the bundle applies the theme.
  var cachedBg = themeId === "openrho" ? null : localStorage.getItem("openrho-theme-bg-" + mode)
  // Generated from the same pinned tokens as themes/openrho.json.
  var bg = cachedBg || (isDark ? "#121212" : "#ffffff")

  document.documentElement.dataset.theme = themeId
  document.documentElement.dataset.colorScheme = mode
  document.documentElement.style.backgroundColor = bg
  if (localStorage.getItem("openrho-palette") === "violet") document.documentElement.dataset.palette = "violet"

  // Update theme-color meta tag to match app color scheme
  var metas = document.querySelectorAll("meta[name='theme-color']")
  if (metas.length > 0) metas[0].setAttribute("content", bg)

  if (themeId === "openrho") return

  var css = localStorage.getItem("openrho-theme-css-" + mode)
  if (css) {
    var style = document.createElement("style")
    style.id = "oc-theme-preload"
    style.textContent =
      ":root{color-scheme:" +
      mode +
      ";--text-mix-blend-mode:" +
      (isDark ? "plus-lighter" : "multiply") +
      ";" +
      css +
      "}"
    document.head.appendChild(style)
  }
})()
