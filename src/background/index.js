/**
 * CirroPane Background Entry Point (Firefox Manifest V3 ES Module).
 * Feature Slice 1: Static-image-based browser.theme.update() & reset() engine
 * with zero-flicker state persistence and toolbar click cycling for manual verification.
 */

import { loadSettings, saveSettings } from "../shared/storage.js";
import { PRESET_ORDER, getPreset } from "../themes/presets.js";

let lastAppliedPresetId = null;

/**
 * Apply a static weather theme preset via browser.theme.update().
 * Uses zero-flicker caching so redundant identical updates are skipped unless forced.
 * @param {string} presetId
 * @param {{ force?: boolean }} [options]
 */
export async function applyPreset(presetId, { force = false } = {}) {
  const preset = getPreset(presetId);

  if (!force && lastAppliedPresetId === preset.id) {
    return preset;
  }

  await browser.theme.update(preset.theme);
  lastAppliedPresetId = preset.id;

  await saveSettings({
    enabled: true,
    activePresetId: preset.id,
  });

  await browser.action.setBadgeText({ text: preset.badge });
  await browser.action.setBadgeBackgroundColor({ color: "#000000" });
  await browser.action.setBadgeTextColor({ color: "#FFFFFF" });
  await browser.action.setTitle({
    title: `CirroPane: ${preset.label} (Click to preview next static theme)`,
  });

  return preset;
}

/**
 * Reset Firefox back to its native default theme cleanly.
 */
export async function resetToDefault() {
  await browser.theme.reset();
  lastAppliedPresetId = null;

  await saveSettings({
    enabled: false,
  });

  await browser.action.setBadgeText({ text: "OFF" });
  await browser.action.setBadgeBackgroundColor({ color: "#000000" });
  await browser.action.setBadgeTextColor({ color: "#FFFFFF" });
  await browser.action.setTitle({
    title: "CirroPane: Default Firefox theme (Click to enable Clear / Sunny)",
  });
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

// Feature Slice 1 toolbar click handler: cycles cleanly through all 18 static presets + Default Reset
// (Replaced by the accessible monochrome popup in Feature Slice 2)
browser.action.onClicked.addListener(async () => {
  const settings = await loadSettings();
  if (!settings.enabled) {
    await applyPreset(PRESET_ORDER[0], { force: true });
    return;
  }

  const currentIdx = PRESET_ORDER.indexOf(settings.activePresetId);
  if (currentIdx === -1 || currentIdx === PRESET_ORDER.length - 1) {
    await resetToDefault();
    return;
  }

  await applyPreset(PRESET_ORDER[currentIdx + 1], { force: true });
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

  if (message.type === "APPLY_PRESET" && typeof message.presetId === "string") {
    return applyPreset(message.presetId, { force: true });
  }

  if (message.type === "RESET_DEFAULT") {
    return resetToDefault();
  }

  if (message.type === "GET_STATE") {
    return loadSettings();
  }

  return undefined;
});

// Immediate restore when MV3 background module wakes
void restorePersistedTheme();
