/**
 * CirroPane Help Page Controller (Feature Slice 6).
 * Fixed Search Help box with MIT-style Boolean & operator search, followed alphabetically by:
 * 1. Features and Usage guide
 * 2. Legal & Licenses
 * 3. Privacy & Security
 * 4. Report a Concern
 * 5. Third Party Notices & Consent
 */

import { applyAppearanceMode, watchSystemAppearance } from "../shared/appearance.js";
import { compileSearchMatcher } from "../shared/search-engine.js";
import { STORAGE_KEY } from "../shared/storage.js";

const HELP_TOPICS = Object.freeze([
  {
    id: "features-and-usage",
    title: "Features and Usage guide",
    paragraphs: [
      "CirroPane updates your Firefox browser chrome (window frame, toolbar, tab strip, Vertical Tabs sidebar, and native New Tab background) using a static image for each weather state, with zero animations and WCAG 2.2 AA atmospheric color palettes.",
      "Supported static weather themes cover 9 weather conditions across Day and Night (18 presets total): Clear / Sunny, Partly Cloudy, Overcast / Cloudy, Fog / Mist, Rain / Drizzle, Thunderstorm, Snow, Blizzard / Heavy Snow, and Windy / Gale.",
      "Manual City Sync: Open the CirroPane toolbar popup, search for any city (for example, Melbourne), and select a result. CirroPane automatically polls Open-Meteo on your chosen interval (15, 30, or 60 minutes) and swaps the static chrome image only when the weather state changes.",
      "Opt-In Device Location (GPS): Switch to Device Location (GPS) in the popup to review the privacy consent notice and grant Firefox optional geolocation permission. Coordinates are rounded to 0.01 degrees (~1.1 km) before querying Open-Meteo, and you can revoke permission in one click at any time.",
      "Manual Preview & Lock: Click any of the 18 weather presets in the popup to preview and lock that static theme immediately. Click Unlock & Sync Live Weather to return to live weather updates, or Reset to Firefox Default to restore your standard Firefox theme.",
      "Settings & Shortcut Mapping: Click the top-right monochrome gear button to switch between Light mode, Dark mode, and Auto mode, or open Full Settings to manually assign keyboard shortcuts via Shortcut Mapping (all shortcuts remain unassigned by default).",
    ],
  },
  {
    id: "legal-and-licenses",
    title: "Legal & Licenses",
    paragraphs: [
      "CirroPane source code is licensed under the MIT License (see LICENSE in the repository).",
      "Trademark Notice: The CirroPane name, monochrome extension icons, static weather chrome artwork, and store listing assets are reserved by CrispVane Labs and are not licensed for third-party redistribution or clone store listings.",
      "CirroPane is designed to comply with Australian law (including the Privacy Act 1988 and Australian Consumer Law) and international software, copyright, accessibility (WCAG 2.2 AA), and Mozilla Add-ons (AMO) policies.",
      "Project homepage: https://www.crispvanelabs.com/cirropane",
    ],
  },
  {
    id: "privacy-and-security",
    title: "Privacy & Security",
    paragraphs: [
      "Zero Accounts & Zero Telemetry: CirroPane does not require an account, does not collect analytics, and never accesses your browsing history, open tabs, or visited web pages.",
      "Local-First Persistence: All user preferences (appearance mode, saved city, refresh interval, manual lock, and custom shortcuts) are stored strictly on your device using Firefox browser.storage.local.",
      "Coarse Location Privacy: Whether you use Manual City search or opt-in Device Location (GPS), CirroPane asks Firefox for optional locationInfo consent, rounds geographic coordinates to 0.01 degrees (~1.1 km), and sends only those coarse coordinates to Open-Meteo. CirroPane has no servers of its own; like any HTTPS service, Open-Meteo also receives your IP address and may retain short-term server logs (up to 90 days) under its terms (https://open-meteo.com/en/terms).",
      "Security Architecture: Built on Firefox Manifest V3 with a strict Content Security Policy (default-src 'self'; script-src 'self'; object-src 'none'; connect-src https://api.open-meteo.com https://geocoding-api.open-meteo.com; base-uri 'none'; form-action 'none'), zero remote executable code, zero eval, and unminified local ES modules.",
      "Public Privacy Policy: https://www.crispvanelabs.com/cirropane/privacy",
    ],
  },
  {
    id: "report-a-concern",
    title: "Report a Concern",
    paragraphs: [
      "If you encounter a bug, accessibility barrier, privacy question, or security vulnerability in CirroPane, please contact support.",
      "Support Portal: https://www.crispvanelabs.com/cirropane/support",
      "Security Response Target: Critical vulnerabilities are acknowledged within 24 hours and targeted for remediation within 72 hours.",
    ],
  },
  {
    id: "third-party-notices",
    title: "Third Party Notices & Consent",
    paragraphs: [
      "Weather & Geocoding Data: Weather data by Open-Meteo.com (https://open-meteo.com/), licensed under Creative Commons Attribution 4.0 (CC BY 4.0: https://creativecommons.org/licenses/by/4.0/). The free Open-Meteo API is for non-commercial use under Open-Meteo's terms (https://open-meteo.com/en/terms).",
      "User Consent: Network requests to Open-Meteo occur only after you grant Firefox's optional locationInfo consent during city search or Device Location (GPS) opt-in. Scheduled polling automatically stops when CirroPane is paused or locked to a manual theme, and permissions can be revoked at any time from the CirroPane popup or Firefox Add-ons Manager.",
      "Zero Third-Party Runtime Libraries: CirroPane bundles zero third-party JavaScript libraries, trackers, or remote fonts; all icons and 18 static weather chrome banners are original zero-EXIF PNG assets.",
    ],
  },
]);

const helpSearchInput = document.getElementById("helpSearchInput");
const clearSearchBtn = document.getElementById("clearSearchBtn");
const searchStatus = document.getElementById("searchStatus");
const helpContent = document.getElementById("helpContent");
const openSettingsFromHelpBtn = document.getElementById("openSettingsFromHelpBtn");
const topicButtons = Array.from(document.querySelectorAll(".cp-topic-btn"));

let currentState = null;
let selectedTopic = "all";

function setButtonLabelWithTick(button, baseLabel, isActive) {
  const cleanLabel = baseLabel.replace(/^✓\s*/, "");
  button.textContent = isActive ? `✓ ${cleanLabel}` : cleanLabel;
  button.classList.toggle("is-active", isActive);
  button.setAttribute("aria-pressed", String(isActive));
}

function renderTopicButtons() {
  const baseLabels = {
    all: "All Help Topics",
    "features-and-usage": "Features and Usage guide",
    "legal-and-licenses": "Legal & Licenses",
    "privacy-and-security": "Privacy & Security",
    "report-a-concern": "Report a Concern",
    "third-party-notices": "Third Party Notices & Consent",
  };

  for (const btn of topicButtons) {
    const topic = btn.dataset.topic;
    setButtonLabelWithTick(btn, baseLabels[topic], selectedTopic === topic);
  }
}

function renderHelpContent() {
  const query = helpSearchInput.value.trim();
  const matcher = compileSearchMatcher(query);

  const visibleTopics = HELP_TOPICS.filter((topic) => {
    if (selectedTopic !== "all" && topic.id !== selectedTopic) {
      return false;
    }
    return matcher({
      id: topic.id,
      title: topic.title,
      body: topic.paragraphs.join("\n"),
    });
  });

  if (query) {
    searchStatus.textContent =
      visibleTopics.length === 1
        ? `Showing 1 matching Help topic for: ${query}`
        : `Showing ${visibleTopics.length} matching Help topics for: ${query}`;
  } else if (selectedTopic === "all") {
    searchStatus.textContent = "Showing all 5 Help topics (alphabetical). Supports AND, OR, NOT, -term, (...), \"exact phrase\", *, ?, NEAR/n, and section:<name>.";
  } else {
    const found = HELP_TOPICS.find((t) => t.id === selectedTopic);
    searchStatus.textContent = found ? `Viewing: ${found.title}` : "";
  }

  helpContent.replaceChildren();

  if (visibleTopics.length === 0) {
    const emptyCard = document.createElement("section");
    emptyCard.className = "cp-card";
    const heading = document.createElement("h2");
    heading.className = "cp-section-title";
    heading.textContent = "No matching Help topics";
    const msg = document.createElement("p");
    msg.className = "cp-body";
    msg.textContent = "Try broadening your search with OR, truncation (*), or click Clear to view all Help topics.";
    emptyCard.append(heading, msg);
    helpContent.appendChild(emptyCard);
    return;
  }

  for (const topic of visibleTopics) {
    const card = document.createElement("article");
    card.className = "cp-card";
    card.id = topic.id;

    const h2 = document.createElement("h2");
    h2.className = "cp-section-title";
    h2.textContent = topic.title;
    card.appendChild(h2);

    for (const para of topic.paragraphs) {
      const p = document.createElement("p");
      p.className = "cp-body";
      p.textContent = para;
      card.appendChild(p);
    }

    helpContent.appendChild(card);
  }
}

for (const btn of topicButtons) {
  btn.addEventListener("click", () => {
    selectedTopic = btn.dataset.topic;
    renderTopicButtons();
    renderHelpContent();
  });
}

helpSearchInput.addEventListener("input", () => {
  if (helpSearchInput.value.trim() && selectedTopic !== "all") {
    selectedTopic = "all";
    renderTopicButtons();
  }
  renderHelpContent();
});

clearSearchBtn.addEventListener("click", () => {
  helpSearchInput.value = "";
  selectedTopic = "all";
  renderTopicButtons();
  renderHelpContent();
  helpSearchInput.focus();
});

openSettingsFromHelpBtn.addEventListener("click", async () => {
  await browser.runtime.openOptionsPage();
});

browser.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === "local" && changes[STORAGE_KEY]?.newValue) {
    currentState = changes[STORAGE_KEY].newValue;
    applyAppearanceMode(currentState.appearanceMode || "auto");
  }
});

async function init() {
  currentState = await browser.runtime.sendMessage({ type: "GET_STATE" });
  applyAppearanceMode(currentState?.appearanceMode || "auto");
  watchSystemAppearance(() => currentState?.appearanceMode || "auto");
  renderTopicButtons();
  renderHelpContent();
}

void init();
