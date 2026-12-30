/**
 * CirroPane Background Entry Point (Firefox Manifest V3 ES Module).
 * Static-image-based browser.theme.update() & reset() engine with persistent settings,
 * manual weather preview/lock, and accessible appearance mode persistence.
 */

import { loadSettings, saveSettings } from "../shared/storage.js";
import { getPreset } from "../themes/presets.js";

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
 * Restore the persisted static theme on browser launch or extension install.
 */
async function restorePersistedTheme() {
  const settings = await loadSettings();
  if (settings.enabled) {
    const targetId = settings.lockedPresetId || settings.activePresetId || "clear-day";
    await applyPreset(targetId, { force: true });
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

// Unassigned-by-default keyboard commands (mapped manually in Feature Slice 5)
browser.commands.onCommand.addListener(async (command) => {
  if (command === "reset-default-theme") {
    await resetToDefault();
  } else if (command === "refresh-weather-theme") {
    await restorePersistedTheme();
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
    return saveSettings({ lockedPresetId: null });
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

  return undefined;
});

// Immediate restore when MV3 background module wakes
void restorePersistedTheme();
