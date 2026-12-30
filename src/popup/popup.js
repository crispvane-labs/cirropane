/**
 * CirroPane Popup Controller (v1.0.0).
 * Accessible monochrome UI with Firefox locationInfo consent, opt-in Device GPS (0.01° rounding),
 * Open-Meteo manual city search, live weather sync, polling intervals, manual preview/lock,
 * pause/resume, keyboard focus preservation, and Light/Dark/Auto modes.
 */

import { applyAppearanceMode, watchSystemAppearance } from "../shared/appearance.js";
import { STORAGE_KEY } from "../shared/storage.js";
import { PRESET_ORDER, getPreset } from "../themes/presets.js";

const gearBtn = document.getElementById("gearBtn");
const quickSettings = document.getElementById("quickSettings");
const openOptionsBtn = document.getElementById("openOptionsBtn");
const openHelpPopupBtn = document.getElementById("openHelpPopupBtn");
const activeThemeName = document.getElementById("activeThemeName");
const activeThemeMode = document.getElementById("activeThemeMode");
const resetBtn = document.getElementById("resetBtn");
const clearLockBtn = document.getElementById("clearLockBtn");
const weatherSummary = document.getElementById("weatherSummary");
const weatherError = document.getElementById("weatherError");
const modeManualBtn = document.getElementById("modeManualBtn");
const modeGpsBtn = document.getElementById("modeGpsBtn");
const gpsConsentBox = document.getElementById("gpsConsentBox");
const confirmGpsBtn = document.getElementById("confirmGpsBtn");
const cancelGpsBtn = document.getElementById("cancelGpsBtn");
const gpsControls = document.getElementById("gpsControls");
const updateGpsBtn = document.getElementById("updateGpsBtn");
const revokeGpsBtn = document.getElementById("revokeGpsBtn");
const citySearchForm = document.getElementById("citySearchForm");
const cityInput = document.getElementById("cityInput");
const citySearchBtn = document.getElementById("citySearchBtn");
const cityStatus = document.getElementById("cityStatus");
const cityResults = document.getElementById("cityResults");
const refreshWeatherBtn = document.getElementById("refreshWeatherBtn");
const presetList = document.getElementById("presetList");
const modeButtons = Array.from(document.querySelectorAll(".cp-mode-btn"));
const filterButtons = Array.from(document.querySelectorAll(".cp-filter-btn"));
const intervalButtons = Array.from(document.querySelectorAll(".cp-interval-btn"));

let currentState = null;
let currentFilter = "all"; // "all" | "day" | "night"
let popupError = "";

const CONSENT_DECLINED =
  "Permission was declined, so nothing was sent to Open-Meteo. You can still preview and lock any static theme below.";

function setButtonLabelWithTick(button, baseLabel, isActive) {
  const cleanLabel = baseLabel.replace(/^✓\s*/, "");
  button.textContent = isActive ? `✓ ${cleanLabel}` : cleanLabel;
  button.classList.toggle("is-active", isActive);
  button.setAttribute("aria-pressed", String(isActive));
}

function roundToCoarseCoord(value) {
  return Math.round(Number(value) * 100) / 100;
}

function hideAndKeepFocus(element, focusTarget) {
  const hadFocus = element.contains(document.activeElement);
  element.classList.add("cp-hidden");
  if (hadFocus && focusTarget) focusTarget.focus();
}

async function sendAction(message) {
  try {
    const updated = await browser.runtime.sendMessage(message);
    if (updated) {
      currentState = updated;
      renderAll();
    }
  } catch {
    showError("CirroPane could not complete that action. Please try again.");
  }
}

/**
 * Request Firefox's built-in optional locationInfo data-collection consent.
 * Must be called directly inside a user gesture handler.
 */
async function requestLocationConsent(permissions = []) {
  try {
    return await browser.permissions.request({
      permissions,
      data_collection: ["locationInfo"],
    });
  } catch {
    return false;
  }
}

function formatLocationLabel(loc) {
  if (!loc || !loc.name) return "";
  if (loc.name === "Device Location") {
    return `Device Location (${loc.latitude}, ${loc.longitude})`;
  }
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

function paintError(message) {
  if (weatherError.textContent === message) return;
  if (!message) {
    weatherError.textContent = "";
    weatherError.classList.add("cp-hidden");
    return;
  }
  weatherError.textContent = message;
  weatherError.classList.remove("cp-hidden");
}

function showError(message) {
  popupError = message;
  paintError(message || currentState?.lastSyncError || "");
}

function getCurrentPositionPromise() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error("Geolocation is unavailable in this browser environment."));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) => resolve(position),
      (err) => {
        if (err && err.code === 1) {
          reject(new Error("Device location was denied by Firefox or by your computer's location settings."));
        } else if (err && err.code === 2) {
          reject(new Error("Device location is currently unavailable. Check that Location Services are enabled for Firefox."));
        } else if (err && err.code === 3) {
          reject(new Error("Device location timed out. Try again or use Manual City search."));
        } else {
          reject(new Error("Could not read device location. You can continue using Manual City search."));
        }
      },
      {
        enableHighAccuracy: false,
        timeout: 12000,
        maximumAge: 300000,
      }
    );
  });
}

async function requestAndSyncGpsLocation(triggerButton, idleLabel) {
  showError("");

  try {
    const granted = await requestLocationConsent(["geolocation"]);
    if (!granted) {
      hideAndKeepFocus(gpsConsentBox, modeGpsBtn);
      showError(CONSENT_DECLINED);
      return;
    }

    triggerButton.disabled = true;
    triggerButton.textContent = "Locating…";

    const pos = await getCurrentPositionPromise();
    const lat = roundToCoarseCoord(pos.coords.latitude);
    const lon = roundToCoarseCoord(pos.coords.longitude);

    hideAndKeepFocus(gpsConsentBox, modeGpsBtn);
    await sendAction({ type: "SET_GPS_LOCATION", latitude: lat, longitude: lon });
  } catch (err) {
    showError(err instanceof Error ? err.message : "Could not read device location.");
  } finally {
    triggerButton.disabled = false;
    triggerButton.textContent = idleLabel;
    renderLocationModeUI();
  }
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

function renderLocationModeUI() {
  const isGps = currentState?.locationMode === "gps";
  setButtonLabelWithTick(modeManualBtn, "Manual City", !isGps);
  setButtonLabelWithTick(modeGpsBtn, "Device Location (GPS)", isGps);
  if (isGps) {
    gpsControls.classList.remove("cp-hidden");
  } else {
    hideAndKeepFocus(gpsControls, modeManualBtn);
  }
  citySearchForm.classList.toggle("cp-hidden", isGps);
  if (isGps) {
    cityResults.classList.add("cp-hidden");
    cityStatus.textContent = "";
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
    clearLockBtn.textContent = hasLocation ? "Resume Live Weather Sync" : "Resume CirroPane Theme";
    clearLockBtn.classList.remove("cp-hidden");
  } else {
    const preset = getPreset(lockedId || activeId);
    activeThemeName.textContent = preset.label;
    if (lockedId) {
      activeThemeMode.textContent = "Mode: Manual Lock (static image)";
    } else if (hasLocation) {
      const sourceText = currentState?.locationMode === "gps" ? "Device GPS" : "Manual City";
      activeThemeMode.textContent = `Mode: Live Auto-Sync via ${sourceText} (static image)`;
    } else {
      activeThemeMode.textContent = "Mode: Active (static image)";
    }
    setButtonLabelWithTick(resetBtn, "Reset to Firefox Default", false);
    clearLockBtn.textContent = "Unlock & Sync Live Weather";
    if (lockedId) {
      clearLockBtn.classList.remove("cp-hidden");
    } else {
      hideAndKeepFocus(clearLockBtn, resetBtn);
    }
  }
}

function renderWeatherSummary() {
  const loc = currentState?.savedLocation;
  const summary = currentState?.lastWeatherSummary;
  const updatedAt = formatUpdatedTime(currentState?.lastUpdatedAt);

  if (!loc) {
    weatherSummary.textContent = "No location selected yet. Search a city or enable Device Location below.";
  } else if (summary) {
    const locLabel = formatLocationLabel(loc);
    const resolvedPreset = getPreset(summary.resolvedPresetId);
    const timePart = updatedAt ? ` · Updated ${updatedAt}` : "";
    weatherSummary.textContent = `${locLabel}: ${summary.temperatureC}°C, wind ${summary.windSpeedKmh} km/h (${resolvedPreset.label})${timePart}`;
  } else {
    weatherSummary.textContent = `Location: ${formatLocationLabel(loc)} (waiting for first sync)`;
  }

  paintError(popupError || currentState?.lastSyncError || "");
}

function buildPresetButtons() {
  const filteredIds = PRESET_ORDER.filter(
    (id) => currentFilter === "all" || id.endsWith(`-${currentFilter}`)
  );
  presetList.replaceChildren(
    ...filteredIds.map((id) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "cp-btn";
      btn.dataset.presetId = id;
      btn.addEventListener("click", () => {
        showError("");
        void sendAction({ type: "LOCK_PRESET", presetId: id });
      });
      return btn;
    })
  );
}

/** Update labels in place so keyboard focus is preserved (WCAG 2.4.3). */
function renderPresets() {
  const enabled = Boolean(currentState?.enabled);
  const activeId = enabled ? (currentState?.lockedPresetId || currentState?.activePresetId) : null;
  for (const btn of presetList.children) {
    const id = btn.dataset.presetId;
    setButtonLabelWithTick(btn, getPreset(id).label, activeId === id);
  }
}

function renderAll() {
  applyAppearanceMode(currentState?.appearanceMode || "auto");
  renderAppearanceButtons();
  renderFilterButtons();
  renderIntervalButtons();
  renderLocationModeUI();
  renderStatus();
  renderWeatherSummary();
  renderPresets();
}

gearBtn.addEventListener("click", () => {
  const isNowOpen = quickSettings.classList.toggle("cp-hidden") === false;
  gearBtn.classList.toggle("is-active", isNowOpen);
  gearBtn.setAttribute("aria-expanded", String(isNowOpen));
});

openOptionsBtn.addEventListener("click", async () => {
  await browser.runtime.openOptionsPage();
  window.close();
});

openHelpPopupBtn.addEventListener("click", async () => {
  await browser.tabs.create({ url: browser.runtime.getURL("src/help/help.html") });
  window.close();
});

browser.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === "local" && changes[STORAGE_KEY]?.newValue) {
    currentState = changes[STORAGE_KEY].newValue;
    renderAll();
  }
});

modeManualBtn.addEventListener("click", () => {
  gpsConsentBox.classList.add("cp-hidden");
  showError("");
  void sendAction({ type: "SWITCH_TO_MANUAL" });
});

modeGpsBtn.addEventListener("click", () => {
  showError("");
  if (currentState?.gpsConsentGranted) {
    void requestAndSyncGpsLocation(modeGpsBtn, "Device Location (GPS)");
  } else {
    gpsConsentBox.classList.remove("cp-hidden");
    gpsConsentBox.focus();
  }
});

confirmGpsBtn.addEventListener("click", () => {
  void requestAndSyncGpsLocation(confirmGpsBtn, "Allow Device Location");
});

cancelGpsBtn.addEventListener("click", () => {
  hideAndKeepFocus(gpsConsentBox, modeGpsBtn);
});

updateGpsBtn.addEventListener("click", () => {
  void requestAndSyncGpsLocation(updateGpsBtn, "Update Device Location Now");
});

revokeGpsBtn.addEventListener("click", async () => {
  showError("");
  try {
    await browser.permissions.remove({ permissions: ["geolocation"] });
  } catch {
    // Ignore if already revoked
  }
  gpsConsentBox.classList.add("cp-hidden");
  await sendAction({ type: "REVOKE_GPS" });
});

for (const btn of modeButtons) {
  btn.addEventListener("click", () => {
    void sendAction({ type: "SET_APPEARANCE", appearanceMode: btn.dataset.mode });
  });
}

for (const btn of filterButtons) {
  btn.addEventListener("click", () => {
    currentFilter = btn.dataset.filter;
    renderFilterButtons();
    buildPresetButtons();
    renderPresets();
  });
}

for (const btn of intervalButtons) {
  btn.addEventListener("click", () => {
    void sendAction({ type: "SET_REFRESH_INTERVAL", intervalMinutes: Number(btn.dataset.minutes) });
  });
}

citySearchForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const query = cityInput.value.trim();
  cityResults.replaceChildren();
  cityResults.classList.add("cp-hidden");
  cityStatus.textContent = "";

  if (query.length < 2) {
    showError("Enter at least 2 characters to search for a city.");
    return;
  }

  showError("");
  if (!(await requestLocationConsent())) {
    showError(CONSENT_DECLINED);
    return;
  }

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
        cityInput.focus();
        cityStatus.textContent = "";
        refreshWeatherBtn.textContent = "Syncing…";
        refreshWeatherBtn.disabled = true;
        await sendAction({ type: "SET_LOCATION", location: loc });
        refreshWeatherBtn.textContent = "Refresh Weather Now";
        refreshWeatherBtn.disabled = false;
      });
      cityResults.appendChild(btn);
    }
    cityResults.classList.remove("cp-hidden");
    const count = response.results.length;
    cityStatus.textContent = `${count} ${count === 1 ? "city" : "cities"} found. Choose one below.`;
  } catch {
    showError("City search failed. Please try again.");
  } finally {
    citySearchBtn.disabled = false;
    citySearchBtn.textContent = "Search";
  }
});

refreshWeatherBtn.addEventListener("click", async () => {
  showError("");
  if (currentState?.savedLocation && !(await requestLocationConsent())) {
    showError(CONSENT_DECLINED);
    return;
  }
  refreshWeatherBtn.disabled = true;
  refreshWeatherBtn.textContent = "Refreshing…";
  await sendAction({ type: "REFRESH_WEATHER" });
  refreshWeatherBtn.disabled = false;
  refreshWeatherBtn.textContent = "Refresh Weather Now";
});

resetBtn.addEventListener("click", () => {
  showError("");
  void sendAction({ type: "RESET_DEFAULT" });
});

clearLockBtn.addEventListener("click", async () => {
  showError("");
  if (currentState?.savedLocation) {
    await requestLocationConsent();
  }
  await sendAction({ type: "CLEAR_LOCK" });
});

async function init() {
  buildPresetButtons();
  currentState = await browser.runtime.sendMessage({ type: "GET_STATE" });
  watchSystemAppearance(() => currentState?.appearanceMode || "auto");
  renderAll();
}

void init();
