/**
 * Persistent local storage schema, sanitization, and serialized write queue for CirroPane.
 * Stores all user settings durably in browser.storage.local (zero PII, zero remote sync).
 */

import { isPresetId } from "../themes/presets.js";

export const STORAGE_KEY = "cirropane_settings_v1";

const APPEARANCE_MODES = new Set(["light", "dark", "auto"]);
const LOCATION_MODES = new Set(["manual", "gps"]);
const ALLOWED_INTERVALS = new Set([15, 30, 60]);

export const DEFAULT_SETTINGS = Object.freeze({
  enabled: true,
  activePresetId: "clear-day",
  lockedPresetId: null,
  appearanceMode: "auto", // "light" | "dark" | "auto"
  locationMode: "manual", // "manual" | "gps"
  gpsConsentGranted: false,
  savedLocation: null, // { name, admin1, country, latitude, longitude }
  manualLocationBackup: null,
  refreshIntervalMinutes: 30,
  lastUpdatedAt: null,
  lastWeatherSummary: null,
  lastSyncError: null,
  customShortcuts: {},
});

function sanitizeLocation(loc) {
  if (!loc || typeof loc !== "object" || Array.isArray(loc)) return null;
  if (
    (typeof loc.latitude !== "number" && typeof loc.latitude !== "string") ||
    (typeof loc.longitude !== "number" && typeof loc.longitude !== "string")
  ) {
    return null;
  }
  if (
    (typeof loc.latitude === "string" && loc.latitude.trim() === "") ||
    (typeof loc.longitude === "string" && loc.longitude.trim() === "")
  ) {
    return null;
  }
  const latitude = Number(loc.latitude);
  const longitude = Number(loc.longitude);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) return null;
  const name = String(loc.name || "").trim().slice(0, 80);
  if (!name) return null;
  return {
    name,
    admin1: String(loc.admin1 || "").trim().slice(0, 80),
    country: String(loc.country || "").trim().slice(0, 40),
    latitude: Math.round(latitude * 100) / 100,
    longitude: Math.round(longitude * 100) / 100,
  };
}

function sanitizeShortcuts(value) {
  const out = {};
  if (!value || typeof value !== "object" || Array.isArray(value)) return out;
  for (const [cmd, key] of Object.entries(value)) {
    if (typeof cmd === "string" && typeof key === "string") {
      out[cmd.slice(0, 64)] = key.slice(0, 64);
    }
  }
  return out;
}

function sanitizeWeatherSummary(summary) {
  if (!summary || typeof summary !== "object" || Array.isArray(summary)) return null;
  if (
    !Number.isFinite(Number(summary.temperatureC)) ||
    !Number.isFinite(Number(summary.windSpeedKmh)) ||
    !Number.isInteger(Number(summary.weatherCode)) ||
    !isPresetId(summary.resolvedPresetId)
  ) {
    return null;
  }
  return {
    temperatureC: Number(summary.temperatureC),
    windSpeedKmh: Number(summary.windSpeedKmh),
    weatherCode: Number(summary.weatherCode),
    isDay: Boolean(summary.isDay),
    resolvedPresetId: summary.resolvedPresetId,
  };
}

export function sanitizeSettings(stored) {
  const src = stored && typeof stored === "object" && !Array.isArray(stored) ? stored : {};
  const activePresetId = isPresetId(src.activePresetId)
    ? src.activePresetId
    : DEFAULT_SETTINGS.activePresetId;
  const lockedPresetId = isPresetId(src.lockedPresetId) ? src.lockedPresetId : null;
  const appearanceMode = APPEARANCE_MODES.has(src.appearanceMode)
    ? src.appearanceMode
    : DEFAULT_SETTINGS.appearanceMode;
  const locationMode = LOCATION_MODES.has(src.locationMode)
    ? src.locationMode
    : DEFAULT_SETTINGS.locationMode;
  const refreshIntervalMinutes = ALLOWED_INTERVALS.has(Number(src.refreshIntervalMinutes))
    ? Number(src.refreshIntervalMinutes)
    : DEFAULT_SETTINGS.refreshIntervalMinutes;

  return {
    enabled: src.enabled !== false,
    activePresetId,
    lockedPresetId,
    appearanceMode,
    locationMode,
    gpsConsentGranted: src.gpsConsentGranted === true,
    savedLocation: sanitizeLocation(src.savedLocation),
    manualLocationBackup: sanitizeLocation(src.manualLocationBackup),
    refreshIntervalMinutes,
    lastUpdatedAt: typeof src.lastUpdatedAt === "string" ? src.lastUpdatedAt : null,
    lastWeatherSummary: sanitizeWeatherSummary(src.lastWeatherSummary),
    lastSyncError: typeof src.lastSyncError === "string" ? src.lastSyncError : null,
    customShortcuts: sanitizeShortcuts(src.customShortcuts),
  };
}

/**
 * Load sanitized settings from browser.storage.local.
 * @returns {Promise<typeof DEFAULT_SETTINGS>}
 */
export async function loadSettings() {
  const result = await browser.storage.local.get(STORAGE_KEY);
  return sanitizeSettings(result?.[STORAGE_KEY]);
}

// Serialize read-modify-write operations so concurrent updates never overwrite each other.
let writeQueue = Promise.resolve();

function enqueueWrite(task) {
  const result = writeQueue.then(task);
  writeQueue = result.catch(() => {});
  return result;
}

/**
 * Reset all stored CirroPane settings back to clean defaults.
 * @returns {Promise<typeof DEFAULT_SETTINGS>}
 */
export function resetAllSettings() {
  return enqueueWrite(async () => {
    const fresh = sanitizeSettings(DEFAULT_SETTINGS);
    await browser.storage.local.set({ [STORAGE_KEY]: fresh });
    return fresh;
  });
}

/**
 * Persist partial setting updates to browser.storage.local.
 * Pass a function to derive the patch from current state at write time.
 * @param {Partial<typeof DEFAULT_SETTINGS> | ((current: typeof DEFAULT_SETTINGS) => Partial<typeof DEFAULT_SETTINGS>)} patch
 * @returns {Promise<typeof DEFAULT_SETTINGS>}
 */
export function saveSettings(patch) {
  return enqueueWrite(async () => {
    const current = await loadSettings();
    const delta = typeof patch === "function" ? patch(current) : patch;
    const next = sanitizeSettings({
      ...current,
      ...(delta && typeof delta === "object" ? delta : {}),
    });
    await browser.storage.local.set({ [STORAGE_KEY]: next });
    return next;
  });
}
