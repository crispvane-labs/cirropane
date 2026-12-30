/**
 * Persistent local storage schema and helpers for CirroPane.
 * Stores all user settings durably in browser.storage.local (zero PII, zero remote sync).
 */

export const STORAGE_KEY = "cirropane_settings_v1";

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

/**
 * Load merged settings from browser.storage.local.
 * @returns {Promise<typeof DEFAULT_SETTINGS>}
 */
export async function loadSettings() {
  const result = await browser.storage.local.get(STORAGE_KEY);
  const stored = result && typeof result[STORAGE_KEY] === "object" ? result[STORAGE_KEY] : {};
  return {
    ...DEFAULT_SETTINGS,
    ...stored,
    customShortcuts: {
      ...(stored.customShortcuts && typeof stored.customShortcuts === "object"
        ? stored.customShortcuts
        : {}),
    },
  };
}

/**
 * Reset all stored CirroPane settings back to clean defaults.
 * @returns {Promise<typeof DEFAULT_SETTINGS>}
 */
export async function resetAllSettings() {
  const fresh = {
    ...DEFAULT_SETTINGS,
    customShortcuts: {},
  };
  await browser.storage.local.set({ [STORAGE_KEY]: fresh });
  return fresh;
}

/**
 * Persist partial setting updates to browser.storage.local.
 * @param {Partial<typeof DEFAULT_SETTINGS>} patch
 * @returns {Promise<typeof DEFAULT_SETTINGS>}
 */
export async function saveSettings(patch) {
  const current = await loadSettings();
  const next = {
    ...current,
    ...patch,
  };
  await browser.storage.local.set({ [STORAGE_KEY]: next });
  return next;
}
