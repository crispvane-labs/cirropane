/**
 * CirroPane Background Entry Point (Firefox Manifest V3 ES Module).
 * Static-image-based browser.theme.update() & reset() engine with persistent settings,
 * Open-Meteo live weather sync, browser.alarms polling, and manual preview/lock.
 */

import { loadSettings, resetAllSettings, saveSettings } from "../shared/storage.js";
import { getPreset } from "../themes/presets.js";
import { mapWeatherToPresetId } from "../themes/mapper.js";
import { fetchCurrentWeather, roundCoordinate, searchCities } from "./weather-client.js";

const WEATHER_ALARM_NAME = "cirropane_weather_refresh";
const ALLOWED_INTERVALS = new Set([15, 30, 60]);

let lastAppliedPresetId = null;

/**
 * Apply a static weather theme preset via browser.theme.update().
 * Uses zero-flicker caching so redundant identical updates are skipped unless forced.
 * @param {string} presetId
 * @param {{ force?: boolean, lockedPresetId?: string | null }} [options]
 */
export async function applyPreset(presetId, { force = false, lockedPresetId } = {}) {
  const preset = getPreset(presetId);

  if (force || lastAppliedPresetId !== preset.id) {
    await browser.theme.update(preset.theme);
    lastAppliedPresetId = preset.id;
  }

  const patch = {
    enabled: true,
    activePresetId: preset.id,
  };
  if (lockedPresetId !== undefined) {
    patch.lockedPresetId = lockedPresetId;
  }

  const nextState = await saveSettings(patch);

  await browser.action.setBadgeText({ text: preset.badge });
  await browser.action.setBadgeBackgroundColor({ color: "#000000" });
  await browser.action.setBadgeTextColor({ color: "#FFFFFF" });
  await browser.action.setTitle({
    title: `CirroPane: ${preset.label}`,
  });

  return nextState;
}

/**
 * Reset Firefox back to its native default theme cleanly.
 */
export async function resetToDefault() {
  await browser.theme.reset();
  lastAppliedPresetId = null;

  const nextState = await saveSettings({
    enabled: false,
  });

  await browser.action.setBadgeText({ text: "OFF" });
  await browser.action.setBadgeBackgroundColor({ color: "#000000" });
  await browser.action.setBadgeTextColor({ color: "#FFFFFF" });
  await browser.action.setTitle({
    title: "CirroPane: Default Firefox theme",
  });

  return nextState;
}

/**
 * Schedule periodic weather polling via browser.alarms.
 * @param {number} intervalMinutes
 */
async function scheduleWeatherAlarm(intervalMinutes) {
  const validInterval = ALLOWED_INTERVALS.has(Number(intervalMinutes))
    ? Number(intervalMinutes)
    : 30;
  await browser.alarms.clear(WEATHER_ALARM_NAME);
  browser.alarms.create(WEATHER_ALARM_NAME, {
    periodInMinutes: validInterval,
  });
}

/**
 * Fetch live weather from Open-Meteo for the saved location and refresh the static theme
 * (unless paused or manually locked to a preview preset).
 * @param {{ forceThemeUpdate?: boolean }} [options]
 */
export async function syncWeatherNow({ forceThemeUpdate = false } = {}) {
  const settings = await loadSettings();
  if (!settings.savedLocation) {
    return saveSettings({
      lastSyncError: "No city selected yet. Search and select a city to enable live weather sync.",
    });
  }

  try {
    const telemetry = await fetchCurrentWeather(
      settings.savedLocation.latitude,
      settings.savedLocation.longitude
    );
    const resolvedPresetId = mapWeatherToPresetId({
      weatherCode: telemetry.weatherCode,
      windSpeedKmh: telemetry.windSpeedKmh,
      isDay: telemetry.isDay,
    });

    const summary = {
      temperatureC: telemetry.temperatureC,
      windSpeedKmh: telemetry.windSpeedKmh,
      weatherCode: telemetry.weatherCode,
      isDay: telemetry.isDay,
      resolvedPresetId,
    };

    const updated = await saveSettings({
      lastUpdatedAt: telemetry.fetchedAt,
      lastWeatherSummary: summary,
      lastSyncError: null,
    });

    if (updated.enabled && !updated.lockedPresetId) {
      return applyPreset(resolvedPresetId, { force: forceThemeUpdate });
    }

    return updated;
  } catch (err) {
    return saveSettings({
      lastSyncError: err instanceof Error ? err.message : "Weather sync failed.",
    });
  }
}

/**
 * Restore the persisted static theme and alarm schedule on launch or install.
 */
async function restorePersistedTheme() {
  const settings = await loadSettings();
  await scheduleWeatherAlarm(settings.refreshIntervalMinutes);

  if (settings.enabled) {
    const targetId = settings.lockedPresetId || settings.activePresetId || "clear-day";
    await applyPreset(targetId, { force: true });
    if (settings.savedLocation && !settings.lockedPresetId) {
      void syncWeatherNow({ forceThemeUpdate: false });
    }
  } else {
    await resetToDefault();
  }
}

// Lifecycle hooks
browser.runtime.onInstalled.addListener(() => {
  void restorePersistedTheme();
});

browser.runtime.onStartup.addListener(() => {
  void restorePersistedTheme();
});

browser.alarms.onAlarm.addListener((alarm) => {
  if (alarm && alarm.name === WEATHER_ALARM_NAME) {
    void syncWeatherNow({ forceThemeUpdate: false });
  }
});

// Unassigned-by-default keyboard commands (mapped manually in Feature Slice 5)
browser.commands.onCommand.addListener(async (command) => {
  if (command === "reset-default-theme") {
    await resetToDefault();
  } else if (command === "refresh-weather-theme") {
    const settings = await loadSettings();
    if (settings.savedLocation && !settings.lockedPresetId) {
      await syncWeatherNow({ forceThemeUpdate: true });
    } else {
      await restorePersistedTheme();
    }
  }
});

// Secure internal message router (strict sender validation)
browser.runtime.onMessage.addListener((message, sender) => {
  if (!sender || sender.id !== browser.runtime.id || !message || typeof message.type !== "string") {
    return undefined;
  }

  if (message.type === "GET_STATE") {
    return loadSettings();
  }

  if (message.type === "APPLY_PRESET" && typeof message.presetId === "string") {
    return applyPreset(message.presetId, { force: true });
  }

  if (message.type === "LOCK_PRESET" && typeof message.presetId === "string") {
    return applyPreset(message.presetId, { force: true, lockedPresetId: message.presetId });
  }

  if (message.type === "CLEAR_LOCK") {
    return (async () => {
      const next = await saveSettings({ lockedPresetId: null, enabled: true });
      if (next.savedLocation) {
        return syncWeatherNow({ forceThemeUpdate: true });
      }
      return next;
    })();
  }

  if (message.type === "RESET_DEFAULT") {
    return resetToDefault();
  }

  if (
    message.type === "SET_APPEARANCE" &&
    (message.appearanceMode === "light" ||
      message.appearanceMode === "dark" ||
      message.appearanceMode === "auto")
  ) {
    return saveSettings({ appearanceMode: message.appearanceMode });
  }

  if (message.type === "SEARCH_CITIES" && typeof message.query === "string") {
    return (async () => {
      try {
        const results = await searchCities(message.query);
        return { ok: true, results };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : "City search failed.",
          results: [],
        };
      }
    })();
  }

  if (message.type === "SET_LOCATION" && message.location && typeof message.location === "object") {
    return (async () => {
      const loc = message.location;
      const sanitized = {
        name: String(loc.name || "").trim().slice(0, 80),
        admin1: String(loc.admin1 || "").trim().slice(0, 80),
        country: String(loc.country || "").trim().slice(0, 40),
        latitude: roundCoordinate(loc.latitude),
        longitude: roundCoordinate(loc.longitude),
      };
      const updated = await saveSettings({
        enabled: true,
        locationMode: "manual",
        savedLocation: sanitized,
        manualLocationBackup: sanitized,
        lockedPresetId: null,
        lastSyncError: null,
      });
      await scheduleWeatherAlarm(updated.refreshIntervalMinutes);
      return syncWeatherNow({ forceThemeUpdate: true });
    })();
  }

  if (
    message.type === "SET_GPS_LOCATION" &&
    Number.isFinite(Number(message.latitude)) &&
    Number.isFinite(Number(message.longitude))
  ) {
    return (async () => {
      const lat = roundCoordinate(message.latitude);
      const lon = roundCoordinate(message.longitude);
      const current = await loadSettings();
      const backup =
        current.locationMode === "manual" && current.savedLocation
          ? current.savedLocation
          : current.manualLocationBackup;

      const gpsLocation = {
        name: "Device Location",
        admin1: "",
        country: `${lat}, ${lon}`,
        latitude: lat,
        longitude: lon,
      };

      const updated = await saveSettings({
        enabled: true,
        locationMode: "gps",
        gpsConsentGranted: true,
        savedLocation: gpsLocation,
        manualLocationBackup: backup || null,
        lockedPresetId: null,
        lastSyncError: null,
      });
      await scheduleWeatherAlarm(updated.refreshIntervalMinutes);
      return syncWeatherNow({ forceThemeUpdate: true });
    })();
  }

  if (message.type === "SWITCH_TO_MANUAL") {
    return (async () => {
      const current = await loadSettings();
      const restored = current.manualLocationBackup || (current.locationMode === "manual" ? current.savedLocation : null);
      const updated = await saveSettings({
        locationMode: "manual",
        savedLocation: restored,
        lastSyncError: null,
      });
      if (updated.savedLocation && updated.enabled && !updated.lockedPresetId) {
        return syncWeatherNow({ forceThemeUpdate: true });
      }
      return updated;
    })();
  }

  if (message.type === "REVOKE_GPS") {
    return (async () => {
      const current = await loadSettings();
      const restored = current.manualLocationBackup || null;
      const updated = await saveSettings({
        locationMode: "manual",
        gpsConsentGranted: false,
        savedLocation: restored,
        lastSyncError: null,
      });
      if (updated.savedLocation && updated.enabled && !updated.lockedPresetId) {
        return syncWeatherNow({ forceThemeUpdate: true });
      }
      return updated;
    })();
  }

  if (message.type === "REFRESH_WEATHER") {
    return syncWeatherNow({ forceThemeUpdate: true });
  }

  if (message.type === "SET_REFRESH_INTERVAL") {
    const minutes = Number(message.intervalMinutes);
    if (!ALLOWED_INTERVALS.has(minutes)) {
      return loadSettings();
    }
    return (async () => {
      const updated = await saveSettings({ refreshIntervalMinutes: minutes });
      await scheduleWeatherAlarm(minutes);
      return updated;
    })();
  }

  if (message.type === "SAVE_CUSTOM_SHORTCUTS" && message.shortcuts && typeof message.shortcuts === "object") {
    const sanitized = {};
    for (const [cmd, key] of Object.entries(message.shortcuts)) {
      if (typeof cmd === "string" && typeof key === "string") {
        sanitized[cmd.slice(0, 64)] = key.slice(0, 64);
      }
    }
    return saveSettings({ customShortcuts: sanitized });
  }

  if (message.type === "RESET_ALL_SETTINGS") {
    return (async () => {
      await browser.theme.reset();
      lastAppliedPresetId = null;
      await browser.alarms.clear(WEATHER_ALARM_NAME);
      const fresh = await resetAllSettings();
      await scheduleWeatherAlarm(fresh.refreshIntervalMinutes);
      await applyPreset(fresh.activePresetId, { force: true });
      return loadSettings();
    })();
  }

  return undefined;
});

// Immediate restore when MV3 background module wakes
void restorePersistedTheme();
