/**
 * CirroPane Background Entry Point (Firefox Manifest V3 ES Module).
 * Static-image-based browser.theme.update() & reset() engine with serialized theme tasks,
 * session-persisted applied state, Open-Meteo live sync, pause/lock-aware browser.alarms,
 * and strict sender/permission validation.
 */

import { loadSettings, resetAllSettings, saveSettings } from "../shared/storage.js";
import { getPreset, isPresetId } from "../themes/presets.js";
import { mapWeatherToPresetId } from "../themes/mapper.js";
import {
  assertCoordinateRange,
  fetchCurrentWeather,
  isValidLatLon,
  roundCoordinate,
  searchCities,
} from "./weather-client.js";

const WEATHER_ALARM_NAME = "cirropane_weather_refresh";
const ALLOWED_INTERVALS = new Set([15, 30, 60]);
const APPLIED_KEY = "cirropane_applied_theme";
const APPLIED_NONE = "none";

const NO_WEATHER = Object.freeze({
  lastUpdatedAt: null,
  lastWeatherSummary: null,
  lastSyncError: null,
});

async function getApplied() {
  if (!browser.storage?.session) return null;
  const stored = await browser.storage.session.get(APPLIED_KEY);
  return stored?.[APPLIED_KEY] ?? null;
}

async function setApplied(value) {
  if (!browser.storage?.session) return;
  await browser.storage.session.set({ [APPLIED_KEY]: value });
}

// Serialize all theme mutations so a reset can never be overtaken by an older update.
let themeQueue = Promise.resolve();

function runThemeTask(task) {
  const result = themeQueue.then(task);
  themeQueue = result.catch(() => {});
  return result;
}

async function setToolbarStatus(badge, title) {
  await browser.action.setBadgeText({ text: badge });
  await browser.action.setBadgeBackgroundColor({ color: "#000000" });
  await browser.action.setBadgeTextColor({ color: "#FFFFFF" });
  await browser.action.setTitle({ title });
}

/** Call only inside runThemeTask(). */
async function paintPreset(presetId, force) {
  const preset = getPreset(presetId);
  if (force || (await getApplied()) !== preset.id) {
    await browser.theme.update(preset.theme);
    await setApplied(preset.id);
    await setToolbarStatus(preset.badge, `CirroPane: ${preset.label}`);
  }
}

const wantsScheduledSync = (settings) =>
  Boolean(settings.enabled && !settings.lockedPresetId && settings.savedLocation);

const isSamePlace = (a, b) =>
  Boolean(a && b && a.latitude === b.latitude && a.longitude === b.longitude);

/**
 * Reconcile polling alarm with current settings. Preserves an existing alarm
 * if its interval already matches so event-page wakes never reset the countdown.
 */
async function reconcileWeatherAlarm() {
  const settings = await loadSettings();
  if (!wantsScheduledSync(settings)) {
    await browser.alarms.clear(WEATHER_ALARM_NAME);
    return;
  }
  const minutes = Number(settings.refreshIntervalMinutes);
  const periodInMinutes = ALLOWED_INTERVALS.has(minutes) ? minutes : 30;
  const existing = await browser.alarms.get(WEATHER_ALARM_NAME);
  if (existing?.periodInMinutes !== periodInMinutes) {
    browser.alarms.create(WEATHER_ALARM_NAME, { periodInMinutes });
  }
}

/**
 * Apply a static weather theme preset via browser.theme.update().
 * @param {string} presetId
 * @param {{ force?: boolean, lockedPresetId?: string | null }} [options]
 */
export async function applyPreset(presetId, { force = false, lockedPresetId } = {}) {
  const safeId = getPreset(presetId).id;
  const updated = await runThemeTask(async () => {
    await paintPreset(safeId, force);
    const patch = { enabled: true, activePresetId: safeId };
    if (lockedPresetId !== undefined) {
      patch.lockedPresetId = lockedPresetId === null ? null : getPreset(lockedPresetId).id;
    }
    return saveSettings(patch);
  });
  await reconcileWeatherAlarm();
  return updated;
}

/**
 * Reset Firefox back to its native default theme and stop scheduled weather polling.
 */
export async function resetToDefault() {
  const updated = await runThemeTask(async () => {
    await browser.theme.reset();
    await setApplied(APPLIED_NONE);
    await setToolbarStatus("OFF", "CirroPane: Default Firefox theme");
    return saveSettings({ enabled: false });
  });
  await reconcileWeatherAlarm();
  return updated;
}

/**
 * Fetch live weather from Open-Meteo for the saved location and refresh the static theme
 * (unless paused or manually locked, and dropping stale replies if the location changed).
 * @param {{ forceThemeUpdate?: boolean }} [options]
 */
export async function syncWeatherNow({ forceThemeUpdate = false } = {}) {
  const initial = await loadSettings();
  if (!initial.enabled && !forceThemeUpdate) {
    return initial;
  }

  const { savedLocation } = initial;
  if (!savedLocation) {
    return saveSettings({
      lastSyncError: "No city selected yet. Search and select a city to enable live weather sync.",
    });
  }

  let patch;
  try {
    const { fetchedAt, ...weather } = await fetchCurrentWeather(
      savedLocation.latitude,
      savedLocation.longitude
    );
    patch = {
      lastUpdatedAt: fetchedAt,
      lastWeatherSummary: { ...weather, resolvedPresetId: mapWeatherToPresetId(weather) },
      lastSyncError: null,
    };
  } catch (err) {
    patch = { lastSyncError: err instanceof Error ? err.message : "Weather sync failed." };
  }

  const isCurrent = (settings) => isSamePlace(settings.savedLocation, savedLocation);
  const updated = await saveSettings((current) => (isCurrent(current) ? patch : {}));
  if (!patch.lastWeatherSummary) {
    return updated;
  }

  return runThemeTask(async () => {
    const latest = await loadSettings();
    if (!wantsScheduledSync(latest) || !isCurrent(latest)) {
      return latest;
    }
    const { resolvedPresetId } = patch.lastWeatherSummary;
    await paintPreset(resolvedPresetId, forceThemeUpdate);
    return saveSettings({ activePresetId: resolvedPresetId });
  });
}

/**
 * Resume live weather sync after location change, unlock, or unpause.
 * If offline/sync fails, still restores the last static theme instead of leaving Firefox unthemed.
 */
async function resumeLiveWeather() {
  await reconcileWeatherAlarm();
  let settings = await loadSettings();
  if (settings.savedLocation) {
    settings = await syncWeatherNow({ forceThemeUpdate: true });
  }
  if (settings.enabled && (await getApplied()) === APPLIED_NONE) {
    return applyPreset(settings.lockedPresetId || settings.activePresetId, { force: true });
  }
  return settings;
}

/** Re-apply whatever persisted settings indicate. */
async function restoreTheme() {
  const settings = await loadSettings();
  if (!settings.enabled) {
    return resetToDefault();
  }
  return applyPreset(settings.lockedPresetId || settings.activePresetId, { force: true });
}

/** Leave Device Location mode, dropping device coordinates and restoring any manual city backup. */
async function leaveGpsMode({ revokeConsent }) {
  const before = await loadSettings();
  const updated = await saveSettings((current) => ({
    ...(revokeConsent ? { gpsConsentGranted: false } : {}),
    ...(current.locationMode === "gps"
      ? { ...NO_WEATHER, locationMode: "manual", savedLocation: current.manualLocationBackup || null }
      : {}),
  }));
  await reconcileWeatherAlarm();
  if (before.locationMode === "gps" && wantsScheduledSync(updated)) {
    return syncWeatherNow({ forceThemeUpdate: true });
  }
  return updated;
}

/** First load of the browser session: restore theme and sync once; later event-page wakes skip repaint. */
async function initialize() {
  if ((await getApplied()) !== null) {
    await reconcileWeatherAlarm();
    return;
  }
  const settings = await restoreTheme();
  if (wantsScheduledSync(settings)) {
    void syncWeatherNow();
  }
}

const ready = initialize().catch(() => {});

browser.runtime.onInstalled.addListener(() => ready);
browser.runtime.onStartup.addListener(() => ready);

browser.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm?.name !== WEATHER_ALARM_NAME) return;
  await ready;
  if (wantsScheduledSync(await loadSettings())) {
    await syncWeatherNow();
  }
});

// React immediately if permissions or data_collection consent are revoked in Firefox Add-ons Manager.
if (browser.permissions?.onRemoved) {
  browser.permissions.onRemoved.addListener(async ({ permissions = [], data_collection = [] }) => {
    await ready;
    if (permissions.includes("geolocation")) {
      await leaveGpsMode({ revokeConsent: true });
    }
    if (data_collection.includes("locationInfo")) {
      await browser.alarms.clear(WEATHER_ALARM_NAME);
    }
  });
}

// Unassigned-by-default keyboard commands (mapped manually in Settings)
browser.commands.onCommand.addListener(async (command) => {
  await ready;
  if (command === "reset-default-theme") {
    await resetToDefault();
  } else if (command === "refresh-weather-theme") {
    const settings = await loadSettings();
    if (settings.enabled && settings.savedLocation && !settings.lockedPresetId) {
      await syncWeatherNow({ forceThemeUpdate: true });
    } else if (settings.enabled) {
      await restoreTheme();
    }
  }
});

function isTrustedExtensionSender(sender) {
  if (!sender || sender.id !== browser.runtime.id) {
    return false;
  }
  if (typeof sender.url === "string" && typeof browser.runtime.getURL === "function") {
    return sender.url.startsWith(browser.runtime.getURL(""));
  }
  return true;
}

const MESSAGE_HANDLERS = {
  GET_STATE: () => loadSettings(),

  APPLY_PRESET: ({ presetId }) =>
    isPresetId(presetId) ? applyPreset(presetId, { force: true }) : loadSettings(),

  LOCK_PRESET: ({ presetId }) =>
    isPresetId(presetId)
      ? applyPreset(presetId, { force: true, lockedPresetId: presetId })
      : loadSettings(),

  async CLEAR_LOCK() {
    await saveSettings({ lockedPresetId: null, enabled: true });
    return resumeLiveWeather();
  },

  RESET_DEFAULT: () => resetToDefault(),

  SET_APPEARANCE: ({ appearanceMode }) =>
    ["light", "dark", "auto"].includes(appearanceMode)
      ? saveSettings({ appearanceMode })
      : loadSettings(),

  async SEARCH_CITIES({ query }) {
    try {
      return { ok: true, results: await searchCities(query) };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : "City search failed.",
        results: [],
      };
    }
  },

  async SET_LOCATION({ location }) {
    if (!location || typeof location !== "object" || !isValidLatLon(location.latitude, location.longitude)) {
      return saveSettings({ lastSyncError: "Invalid city coordinates." });
    }
    const name = String(location.name || "").trim().slice(0, 80);
    if (!name) {
      return saveSettings({ lastSyncError: "City name is required." });
    }
    const latitude = roundCoordinate(location.latitude);
    const longitude = roundCoordinate(location.longitude);
    assertCoordinateRange(latitude, longitude);
    const sanitized = {
      name,
      admin1: String(location.admin1 || "").trim().slice(0, 80),
      country: String(location.country || "").trim().slice(0, 40),
      latitude,
      longitude,
    };
    await saveSettings({
      ...NO_WEATHER,
      enabled: true,
      locationMode: "manual",
      savedLocation: sanitized,
      manualLocationBackup: sanitized,
      lockedPresetId: null,
    });
    return resumeLiveWeather();
  },

  async SET_GPS_LOCATION({ latitude, longitude }) {
    if (
      browser.permissions?.contains &&
      !(await browser.permissions.contains({ permissions: ["geolocation"] }))
    ) {
      return saveSettings({
        lastSyncError: "Device location permission is not granted. CirroPane will keep using Manual City mode.",
      });
    }
    if (!isValidLatLon(latitude, longitude)) {
      return saveSettings({ lastSyncError: "Invalid geographic coordinate." });
    }
    const lat = roundCoordinate(latitude);
    const lon = roundCoordinate(longitude);
    assertCoordinateRange(lat, lon);
    await saveSettings((current) => ({
      ...NO_WEATHER,
      enabled: true,
      locationMode: "gps",
      gpsConsentGranted: true,
      savedLocation: {
        name: "Device Location",
        admin1: "",
        country: "",
        latitude: lat,
        longitude: lon,
      },
      manualLocationBackup:
        (current.locationMode === "manual" && current.savedLocation) ||
        current.manualLocationBackup ||
        null,
      lockedPresetId: null,
    }));
    return resumeLiveWeather();
  },

  SWITCH_TO_MANUAL: () => leaveGpsMode({ revokeConsent: false }),

  REVOKE_GPS: () => leaveGpsMode({ revokeConsent: true }),

  REFRESH_WEATHER: () => syncWeatherNow({ forceThemeUpdate: true }),

  async SET_REFRESH_INTERVAL({ intervalMinutes }) {
    const minutes = Number(intervalMinutes);
    if (!ALLOWED_INTERVALS.has(minutes)) {
      return loadSettings();
    }
    const updated = await saveSettings({ refreshIntervalMinutes: minutes });
    await reconcileWeatherAlarm();
    return updated;
  },

  SAVE_CUSTOM_SHORTCUTS({ shortcuts }) {
    const entries = Object.entries(shortcuts && typeof shortcuts === "object" ? shortcuts : {})
      .filter(([, key]) => typeof key === "string")
      .map(([cmd, key]) => [cmd.slice(0, 64), key.slice(0, 64)]);
    return saveSettings({ customShortcuts: Object.fromEntries(entries) });
  },

  async RESET_ALL_SETTINGS() {
    await resetAllSettings();
    return restoreTheme();
  },
};

browser.runtime.onMessage.addListener((message, sender) => {
  if (!isTrustedExtensionSender(sender) || !message || typeof message.type !== "string") {
    return undefined;
  }
  if (!Object.hasOwn(MESSAGE_HANDLERS, message.type)) {
    return undefined;
  }
  return ready.then(() => MESSAGE_HANDLERS[message.type](message));
});
