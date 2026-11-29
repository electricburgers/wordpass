// Light, dark, or follow the system. Loaded in <head> so the page never flashes
// the wrong theme. It's a display setting, so it isn't part of presets.
(function () {
  const KEY = "wordpass:theme";
  const root = document.documentElement;
  const systemDark = window.matchMedia("(prefers-color-scheme: dark)");
  let theme = "system";
  try { theme = localStorage.getItem(KEY); } catch (e) {}
  if (theme !== "light" && theme !== "dark") theme = "system";

  function apply() {
    root.dataset.theme = theme === "system" ? (systemDark.matches ? "dark" : "light") : theme;
  }
  apply();
  systemDark.addEventListener("change", apply);

  document.addEventListener("DOMContentLoaded", () => {
    for (const input of document.querySelectorAll('input[name="theme"]')) {
      input.checked = input.value === theme;
      input.addEventListener("change", () => {
        theme = input.value;
        try { localStorage.setItem(KEY, theme); } catch (e) {}
        // Crossfade the page where supported.
        if (document.startViewTransition && window.matchMedia("(prefers-reduced-motion: no-preference)").matches) {
          // A quick second change skips the first fade, which rejects "ready".
          document.startViewTransition(apply).ready.catch(() => {});
        } else apply();
      });
    }
  });
})();
