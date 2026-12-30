/**
 * CirroPane Popup Controller (Feature Slice 3).
 * Accessible monochrome UI with Open-Meteo manual city search, live weather sync,
 * configurable polling intervals, manual weather preview/lock, and Light/Dark/Auto modes.
 */

import { applyAppearanceMode, watchSystemAppearance } from "../shared/appearance.js";
import { PRESET_ORDER, getPreset } from "../themes/presets.js";

const gearBtn = document.getElementById("gearBtn");
const quickSettings = document.getElementById("quickSettings");
const activeThemeName = document.getElementById("activeThemeName");
const activeThemeMode = document.getElementById("activeThemeMode");
const resetBtn = document.getElementById("resetBtn");
const clearLockBtn = document.getElementById("clearLockBtn");
const weatherSummary = document.getElementById("weatherSummary");
const weatherError = document.getElementById("weatherError");
const citySearchForm = document.getElementById("citySearchForm");
const cityInput = document.getElementById("cityInput");
const citySearchBtn = document.getElementById("citySearchBtn");
const cityResults = document.getElementById("cityResults");
const refreshWeatherBtn = document.getElementById("refreshWeatherBtn");
const presetList = document.getElementById("presetList");
const modeButtons = Array.from(document.querySelectorAll(".cp-mode-btn"));
const filterButtons = Array.from(document.querySelectorAll(".cp-filter-btn"));
const intervalButtons = Array.from(document.querySelectorAll(".cp-interval-btn"));

let currentState = null;
let currentFilter = "all"; // "all" | "day" | "night"

function setButtonLabelWithTick(button, baseLabel, isActive) {
  const cleanLabel = baseLabel.replace(/^✓\s*/, "");
  button.textContent = isActive ? `✓ ${cleanLabel}` : cleanLabel;
  button.classList.toggle("is-active", isActive);
  button.setAttribute("aria-pressed", String(isActive));
}

function formatLocationLabel(loc) {
  if (!loc || !loc.name) return "";
  const parts = [loc.name];
  if (loc.admin1 && loc.admin1 !== loc.name) parts.push(loc.admin1);
  if (loc.country) parts.push(loc.country);
  return parts.join(", ");
}

function formatUpdatedTime(isoString) {
  if (!isoString) return "";
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

function showError(message) {
  if (!message) {
    weatherError.textContent = "";
    weatherError.classList.add("cp-hidden");
    return;
  }
  weatherError.textContent = message;
  weatherError.classList.remove("cp-hidden");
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

function renderIntervalButtons() {
  const currentInterval = Number(currentState?.refreshIntervalMinutes) || 30;
  for (const btn of intervalButtons) {
    const minutes = Number(btn.dataset.minutes);
    setButtonLabelWithTick(btn, `${minutes} min`, currentInterval === minutes);
  }
}

function renderStatus() {
  const enabled = Boolean(currentState?.enabled);
  const lockedId = currentState?.lockedPresetId || null;
  const activeId = currentState?.activePresetId || "clear-day";
  const hasLocation = Boolean(currentState?.savedLocation);

  if (!enabled) {
    activeThemeName.textContent = "Default Firefox Theme";
    activeThemeMode.textContent = "Mode: Off (CirroPane paused)";
    setButtonLabelWithTick(resetBtn, "Reset to Firefox Default", true);
    clearLockBtn.classList.add("cp-hidden");
  } else {
    const preset = getPreset(lockedId || activeId);
    activeThemeName.textContent = preset.label;
    if (lockedId) {
      activeThemeMode.textContent = "Mode: Manual Lock (static image)";
    } else if (hasLocation) {
      activeThemeMode.textContent = "Mode: Live Weather Auto-Sync (static image)";
    } else {
      activeThemeMode.textContent = "Mode: Active (static image)";
    }
    setButtonLabelWithTick(resetBtn, "Reset to Firefox Default", false);
    clearLockBtn.classList.toggle("cp-hidden", !lockedId);
  }
}

function renderWeatherSummary() {
  const loc = currentState?.savedLocation;
  const summary = currentState?.lastWeatherSummary;
  const updatedAt = formatUpdatedTime(currentState?.lastUpdatedAt);

  if (!loc) {
    weatherSummary.textContent = "No city selected yet. Search a city below to sync live weather.";
  } else if (summary) {
    const locLabel = formatLocationLabel(loc);
    const resolvedPreset = getPreset(summary.resolvedPresetId);
    const timePart = updatedAt ? ` · Updated ${updatedAt}` : "";
    weatherSummary.textContent = `${locLabel}: ${summary.temperatureC}°C, wind ${summary.windSpeedKmh} km/h (${resolvedPreset.label})${timePart}`;
  } else {
    weatherSummary.textContent = `City: ${formatLocationLabel(loc)} (waiting for first sync)`;
  }

  showError(currentState?.lastSyncError || "");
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
  renderIntervalButtons();
  renderStatus();
  renderWeatherSummary();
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

for (const btn of intervalButtons) {
  btn.addEventListener("click", async () => {
    const minutes = Number(btn.dataset.minutes);
    const updated = await browser.runtime.sendMessage({
      type: "SET_REFRESH_INTERVAL",
      intervalMinutes: minutes,
    });
    if (updated) {
      currentState = updated;
      renderAll();
    }
  });
}

citySearchForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const query = cityInput.value.trim();
  cityResults.replaceChildren();
  cityResults.classList.add("cp-hidden");

  if (query.length < 2) {
    showError("Enter at least 2 characters to search for a city.");
    return;
  }

  showError("");
  citySearchBtn.disabled = true;
  citySearchBtn.textContent = "Searching…";

  try {
    const response = await browser.runtime.sendMessage({
      type: "SEARCH_CITIES",
      query,
    });

    if (!response || !response.ok) {
      showError(response?.error || "City search failed.");
      return;
    }

    if (!response.results.length) {
      showError(`No matching cities found for "${query}".`);
      return;
    }

    for (const loc of response.results) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "cp-btn";
      btn.textContent = `${formatLocationLabel(loc)} (${loc.latitude}, ${loc.longitude})`;
      btn.addEventListener("click", async () => {
        cityResults.replaceChildren();
        cityResults.classList.add("cp-hidden");
        cityInput.value = "";
        refreshWeatherBtn.textContent = "Syncing…";
        refreshWeatherBtn.disabled = true;
        try {
          const updated = await browser.runtime.sendMessage({
            type: "SET_LOCATION",
            location: loc,
          });
          if (updated) {
            currentState = updated;
            renderAll();
          }
        } finally {
          refreshWeatherBtn.textContent = "Refresh Weather Now";
          refreshWeatherBtn.disabled = false;
        }
      });
      cityResults.appendChild(btn);
    }
    cityResults.classList.remove("cp-hidden");
  } finally {
    citySearchBtn.disabled = false;
    citySearchBtn.textContent = "Search";
  }
});

refreshWeatherBtn.addEventListener("click", async () => {
  refreshWeatherBtn.disabled = true;
  refreshWeatherBtn.textContent = "Refreshing…";
  try {
    const updated = await browser.runtime.sendMessage({ type: "REFRESH_WEATHER" });
    if (updated) {
      currentState = updated;
      renderAll();
    }
  } finally {
    refreshWeatherBtn.disabled = false;
    refreshWeatherBtn.textContent = "Refresh Weather Now";
  }
});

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
