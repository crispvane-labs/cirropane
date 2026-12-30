/**
 * CirroPane Settings Controller (v1.0.0).
 * Implements Switch Light/Dark modes (Light/Dark/Auto), unassigned-by-default Shortcut Mapping
 * via browser.commands.update()/reset() with focus preservation, refresh interval sync,
 * and persistent settings memory.
 */

import { applyAppearanceMode, watchSystemAppearance } from "../shared/appearance.js";
import { STORAGE_KEY } from "../shared/storage.js";
import { getPreset } from "../themes/presets.js";

const openHelpBtn = document.getElementById("openHelpBtn");
const closeSettingsBtn = document.getElementById("closeSettingsBtn");
const modeButtons = Array.from(document.querySelectorAll(".cp-mode-btn"));
const intervalButtons = Array.from(document.querySelectorAll(".cp-interval-btn"));
const shortcutList = document.getElementById("shortcutList");
const shortcutStatus = document.getElementById("shortcutStatus");
const syncSummary = document.getElementById("syncSummary");
const resetThemeBtn = document.getElementById("resetThemeBtn");
const resetAllBtn = document.getElementById("resetAllBtn");
const resetConfirmBox = document.getElementById("resetConfirmBox");
const confirmResetAllBtn = document.getElementById("confirmResetAllBtn");
const cancelResetAllBtn = document.getElementById("cancelResetAllBtn");

const IS_MAC = navigator.platform.toUpperCase().includes("MAC");

let currentState = null;
let commandsList = [];
let listeningCommandName = null;

function setButtonLabelWithTick(button, baseLabel, isActive) {
  const cleanLabel = baseLabel.replace(/^✓\s*/, "");
  button.textContent = isActive ? `✓ ${cleanLabel}` : cleanLabel;
  button.classList.toggle("is-active", isActive);
  button.setAttribute("aria-pressed", String(isActive));
}

function showShortcutStatus(message) {
  if (!message) {
    shortcutStatus.textContent = "";
    shortcutStatus.classList.add("cp-hidden");
    return;
  }
  shortcutStatus.textContent = message;
  shortcutStatus.classList.remove("cp-hidden");
}

function formatKeyEventToFirefoxShortcut(event) {
  const ignoredKeys = new Set(["Shift", "Control", "Alt", "Meta", "CapsLock", "Tab"]);
  if (ignoredKeys.has(event.key)) {
    return null;
  }

  const modifiers = [];
  if (IS_MAC) {
    if (event.metaKey) modifiers.push("Command");
    if (event.ctrlKey) modifiers.push("MacCtrl");
  } else if (event.ctrlKey) {
    modifiers.push("Ctrl");
  }
  if (event.altKey) modifiers.push("Alt");
  if (event.shiftKey) modifiers.push("Shift");

  const hasPrimaryModifier = modifiers.some((m) => m !== "Shift");
  if (!hasPrimaryModifier) {
    return { error: "Include a primary modifier key (Alt, Ctrl, or Command) with your shortcut." };
  }

  let key = "";
  if (/^Key[A-Z]$/.test(event.code)) {
    key = event.code.slice(3);
  } else if (/^Digit[0-9]$/.test(event.code)) {
    key = event.code.slice(5);
  } else if (/^F([1-9]|1[0-2])$/.test(event.key)) {
    key = event.key;
  } else if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.key)) {
    key = event.key.replace("Arrow", "");
  } else if (["Home", "End", "PageUp", "PageDown", "Space", "Insert", "Delete"].includes(event.key)) {
    key = event.key;
  } else if (event.key === " ") {
    key = "Space";
  } else {
    return { error: `Key "${event.key}" is not supported by Firefox extension shortcuts. Use A–Z, 0–9, F1–F12, or arrow keys.` };
  }

  return { shortcut: [...modifiers, key].join("+") };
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

function renderIntervalButtons() {
  const currentInterval = Number(currentState?.refreshIntervalMinutes) || 30;
  for (const btn of intervalButtons) {
    const minutes = Number(btn.dataset.minutes);
    setButtonLabelWithTick(btn, `${minutes} min`, currentInterval === minutes);
  }
}

function renderSyncSummary() {
  const enabled = Boolean(currentState?.enabled);
  const loc = currentState?.savedLocation;
  const preset = getPreset(currentState?.lockedPresetId || currentState?.activePresetId || "clear-day");
  const modeLabel = currentState?.locationMode === "gps" ? "Device Location (GPS)" : "Manual City";
  const locText = loc ? `${loc.name} (${loc.latitude}, ${loc.longitude})` : "None selected";

  syncSummary.textContent = enabled
    ? `Active theme: ${preset.label} · Location mode: ${modeLabel} · Saved location: ${locText}`
    : `CirroPane is currently paused (Default Firefox Theme) · Saved location: ${locText}`;

  setButtonLabelWithTick(resetThemeBtn, "Reset to Firefox Default Theme", !enabled);
}

/** Rebuild rows while preserving keyboard focus (WCAG 2.4.3). */
function renderShortcuts() {
  const focused = shortcutList.contains(document.activeElement)
    ? { ...document.activeElement.dataset }
    : null;
  shortcutList.replaceChildren();

  for (const cmd of commandsList) {
    if (cmd.name === "_execute_action" || cmd.name === "_execute_browser_action") {
      continue;
    }

    const row = document.createElement("div");
    row.className = "cp-shortcut-row";

    const info = document.createElement("div");
    info.className = "cp-shortcut-info";

    const title = document.createElement("p");
    title.className = "cp-label";
    title.id = `shortcut-title-${cmd.name}`;
    title.textContent = cmd.description || cmd.name;

    const current = document.createElement("p");
    current.className = "cp-body";
    current.textContent = cmd.shortcut
      ? `Assigned shortcut: ${cmd.shortcut}`
      : "Assigned shortcut: Unassigned";

    info.append(title, current);

    const actions = document.createElement("div");
    actions.className = "cp-shortcut-actions";

    const assignBtn = document.createElement("button");
    assignBtn.type = "button";
    assignBtn.className = "cp-btn";
    assignBtn.dataset.command = cmd.name;
    assignBtn.dataset.role = "assign";
    assignBtn.setAttribute("aria-describedby", title.id);
    const isListening = listeningCommandName === cmd.name;
    setButtonLabelWithTick(
      assignBtn,
      isListening ? "Listening — Press shortcut keys…" : "Shortcut Mapping",
      isListening
    );
    assignBtn.addEventListener("click", () => {
      if (listeningCommandName === cmd.name) {
        listeningCommandName = null;
        showShortcutStatus("Shortcut capture cancelled.");
      } else {
        listeningCommandName = cmd.name;
        showShortcutStatus(`Listening for "${cmd.description || cmd.name}". Press your desired key combination or Escape to cancel.`);
      }
      renderShortcuts();
    });

    const clearBtn = document.createElement("button");
    clearBtn.type = "button";
    clearBtn.className = "cp-btn";
    clearBtn.dataset.command = cmd.name;
    clearBtn.dataset.role = "clear";
    clearBtn.setAttribute("aria-describedby", title.id);
    clearBtn.textContent = "Clear Shortcut";
    clearBtn.disabled = !cmd.shortcut;
    clearBtn.addEventListener("click", async () => {
      listeningCommandName = null;
      await browser.commands.reset(cmd.name);
      await refreshCommandsAndPersist();
      showShortcutStatus(`Cleared shortcut for "${cmd.description || cmd.name}".`);
    });

    actions.append(assignBtn, clearBtn);
    row.append(info, actions);
    shortcutList.appendChild(row);

    if (focused?.command === cmd.name) {
      (focused.role === "clear" && !clearBtn.disabled ? clearBtn : assignBtn).focus();
    }
  }
}

async function refreshCommandsAndPersist() {
  commandsList = await browser.commands.getAll();
  const shortcutMap = {};
  for (const cmd of commandsList) {
    if (cmd.shortcut) {
      shortcutMap[cmd.name] = cmd.shortcut;
    }
  }
  await browser.runtime.sendMessage({
    type: "SAVE_CUSTOM_SHORTCUTS",
    shortcuts: shortcutMap,
  });
  renderShortcuts();
}

function renderAll() {
  applyAppearanceMode(currentState?.appearanceMode || "auto");
  renderAppearanceButtons();
  renderIntervalButtons();
  renderSyncSummary();
  renderShortcuts();
}

window.addEventListener("keydown", async (event) => {
  if (!listeningCommandName) return;

  event.preventDefault();
  event.stopPropagation();

  if (event.key === "Escape") {
    listeningCommandName = null;
    showShortcutStatus("Shortcut capture cancelled.");
    renderShortcuts();
    return;
  }

  const parsed = formatKeyEventToFirefoxShortcut(event);
  if (!parsed) return;

  if (parsed.error) {
    showShortcutStatus(parsed.error);
    return;
  }

  const targetName = listeningCommandName;
  try {
    await browser.commands.update({
      name: targetName,
      shortcut: parsed.shortcut,
    });
    listeningCommandName = null;
    await refreshCommandsAndPersist();
    showShortcutStatus(`Assigned shortcut ${parsed.shortcut}.`);
  } catch (err) {
    showShortcutStatus(
      `Firefox rejected "${parsed.shortcut}": ${err instanceof Error ? err.message : "Invalid or reserved shortcut."}`
    );
  }
});

openHelpBtn.addEventListener("click", async () => {
  await browser.tabs.create({ url: browser.runtime.getURL("src/help/help.html") });
});

closeSettingsBtn.addEventListener("click", () => {
  window.close();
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

resetThemeBtn.addEventListener("click", async () => {
  const updated = await browser.runtime.sendMessage({ type: "RESET_DEFAULT" });
  if (updated) {
    currentState = updated;
    renderAll();
  }
});

resetAllBtn.addEventListener("click", () => {
  resetConfirmBox.classList.remove("cp-hidden");
  resetConfirmBox.focus();
});

cancelResetAllBtn.addEventListener("click", () => {
  resetAllBtn.focus();
  resetConfirmBox.classList.add("cp-hidden");
});

confirmResetAllBtn.addEventListener("click", async () => {
  listeningCommandName = null;
  for (const cmd of commandsList) {
    if (cmd.shortcut) {
      await browser.commands.reset(cmd.name);
    }
  }
  try {
    await browser.permissions.remove({
      permissions: ["geolocation"],
      data_collection: ["locationInfo"],
    });
  } catch {
    // Ignore if not granted
  }
  const updated = await browser.runtime.sendMessage({ type: "RESET_ALL_SETTINGS" });
  resetAllBtn.focus();
  resetConfirmBox.classList.add("cp-hidden");
  if (updated) {
    currentState = updated;
  }
  await refreshCommandsAndPersist();
  showShortcutStatus("All settings and shortcuts were reset to defaults.");
  renderAll();
});

browser.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === "local" && changes[STORAGE_KEY]?.newValue) {
    currentState = changes[STORAGE_KEY].newValue;
    renderAll();
  }
});

async function init() {
  currentState = await browser.runtime.sendMessage({ type: "GET_STATE" });
  commandsList = await browser.commands.getAll();
  watchSystemAppearance(() => currentState?.appearanceMode || "auto");
  renderAll();
}

void init();
