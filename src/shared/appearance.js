/**
 * Shared accessible monochrome Light / Dark / Auto appearance controller.
 * Applies data-theme="light" or "dark" on document.documentElement and tracks OS changes in Auto mode.
 */

const darkMediaQuery = window.matchMedia("(prefers-color-scheme: dark)");

/**
 * Resolve effective theme ("light" | "dark") from appearanceMode ("light" | "dark" | "auto").
 * @param {string} mode
 * @returns {"light" | "dark"}
 */
export function resolveEffectiveTheme(mode) {
  if (mode === "light") return "light";
  if (mode === "dark") return "dark";
  return darkMediaQuery.matches ? "dark" : "light";
}

/**
 * Apply the resolved monochrome theme to the document root.
 * @param {string} mode
 * @returns {"light" | "dark"}
 */
export function applyAppearanceMode(mode) {
  const effective = resolveEffectiveTheme(mode);
  document.documentElement.dataset.theme = effective;
  return effective;
}

/**
 * Subscribe to OS appearance changes while in Auto mode.
 * @param {() => string} getCurrentMode
 * @returns {() => void} unsubscribe
 */
export function watchSystemAppearance(getCurrentMode) {
  const handler = () => {
    if (getCurrentMode() === "auto") {
      applyAppearanceMode("auto");
    }
  };
  darkMediaQuery.addEventListener("change", handler);
  return () => darkMediaQuery.removeEventListener("change", handler);
}
