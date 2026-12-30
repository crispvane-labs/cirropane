/**
 * CirroPane Popup Controller (Feature Slice 2).
 * Accessible monochrome UI with instant static-image preview/lock, Day/Night filter,
 * Reset to Firefox Default, and top-right gear button for Light/Dark/Auto modes.
 */

import { applyAppearanceMode, watchSystemAppearance } from "../shared/appearance.js";
import { PRESET_ORDER, getPreset } from "../themes/presets.js";

const gearBtn = document.getElementById("gearBtn");
const quickSettings = document.getElementById("quickSettings");
const activeThemeName = document.getElementById("activeThemeName");
const activeThemeMode = document.getElementById("activeThemeMode");
const resetBtn = document.getElementById("resetBtn");
const clearLockBtn = document.getElementById("clearLockBtn");
const presetList = document.getElementById("presetList");
const modeButtons = Array.from(document.querySelectorAll(".cp-mode-btn"));
const filterButtons = Array.from(document.querySelectorAll(".cp-filter-btn"));

let currentState = null;
let currentFilter = "all"; // "all" | "day" | "night"

function setButtonLabelWithTick(button, baseLabel, isActive) {
  const cleanLabel = baseLabel.replace(/^✓\s*/, "");
  button.textContent = isActive ? `✓ ${cleanLabel}` : cleanLabel;
  button.classList.toggle("is-active", isActive);
  button.setAttribute("aria-pressed", String(isActive));
}

function renderAppearanceButtons() {
  const mode = currentState?.appearanceMode || "auto";
  const labels = {
    light: "Light mode",
    dark: "Dark mode",
    auto: "Auto mode",
  };
  for (const btn of modeButtons) {
    const btnMode = btn.dataset.mode;
    setButtonLabelWithTick(btn, labels[btnMode], mode === btnMode);
  }
}

function renderFilterButtons() {
  const labels = {
    all: "All (18)",
    day: "Day (9)",
    night: "Night (9)",
  };
  for (const btn of filterButtons) {
    const filter = btn.dataset.filter;
    setButtonLabelWithTick(btn, labels[filter], currentFilter === filter);
  }
}

function renderStatus() {
  const enabled = Boolean(currentState?.enabled);
  const lockedId = currentState?.lockedPresetId || null;
  const activeId = currentState?.activePresetId || "clear-day";

  if (!enabled) {
    activeThemeName.textContent = "Default Firefox Theme";
    activeThemeMode.textContent = "Mode: Off (CirroPane paused)";
    setButtonLabelWithTick(resetBtn, "Reset to Firefox Default", true);
    clearLockBtn.classList.add("cp-hidden");
  } else {
    const preset = getPreset(lockedId || activeId);
    activeThemeName.textContent = preset.label;
    activeThemeMode.textContent = lockedId
      ? "Mode: Manual Lock (static image)"
      : "Mode: Active (static image)";
    setButtonLabelWithTick(resetBtn, "Reset to Firefox Default", false);
    clearLockBtn.classList.toggle("cp-hidden", !lockedId);
  }
}

function renderPresets() {
  presetList.replaceChildren();
  const enabled = Boolean(currentState?.enabled);
  const activeId = enabled ? (currentState?.lockedPresetId || currentState?.activePresetId) : null;

  const filteredIds = PRESET_ORDER.filter((id) => {
    if (currentFilter === "day") return id.endsWith("-day");
    if (currentFilter === "night") return id.endsWith("-night");
    return true;
  });

  for (const id of filteredIds) {
    const preset = getPreset(id);
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "cp-btn";
    btn.dataset.presetId = id;
    setButtonLabelWithTick(btn, preset.label, activeId === id);

    btn.addEventListener("click", async () => {
      const updated = await browser.runtime.sendMessage({
        type: "LOCK_PRESET",
        presetId: id,
      });
      if (updated) {
        currentState = updated;
        renderAll();
      }
    });

    presetList.appendChild(btn);
  }
}

function renderAll() {
  applyAppearanceMode(currentState?.appearanceMode || "auto");
  renderAppearanceButtons();
  renderFilterButtons();
  renderStatus();
  renderPresets();
}

gearBtn.addEventListener("click", () => {
  const isNowOpen = quickSettings.classList.toggle("cp-hidden") === false;
  gearBtn.classList.toggle("is-active", isNowOpen);
  gearBtn.setAttribute("aria-expanded", String(isNowOpen));
});

for (const btn of modeButtons) {
  btn.addEventListener("click", async () => {
    const mode = btn.dataset.mode;
    const updated = await browser.runtime.sendMessage({
      type: "SET_APPEARANCE",
      appearanceMode: mode,
    });
    if (updated) {
      currentState = updated;
      renderAll();
    }
  });
}

for (const btn of filterButtons) {
  btn.addEventListener("click", () => {
    currentFilter = btn.dataset.filter;
    renderFilterButtons();
    renderPresets();
  });
}

resetBtn.addEventListener("click", async () => {
  const updated = await browser.runtime.sendMessage({ type: "RESET_DEFAULT" });
  if (updated) {
    currentState = updated;
    renderAll();
  }
});

clearLockBtn.addEventListener("click", async () => {
  const updated = await browser.runtime.sendMessage({ type: "CLEAR_LOCK" });
  if (updated) {
    currentState = updated;
    renderAll();
  }
});

async function init() {
  currentState = await browser.runtime.sendMessage({ type: "GET_STATE" });
  watchSystemAppearance(() => currentState?.appearanceMode || "auto");
  renderAll();
}

void init();
