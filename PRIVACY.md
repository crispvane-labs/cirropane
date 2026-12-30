# Privacy Policy — CirroPane

**Effective Date:** 30 December 2026  
**Public Policy URL:** `https://www.crispvanelabs.com/cirropane/privacy`

## Summary

- **Zero Accounts & Zero Telemetry:** CirroPane does not require an account, does not collect analytics, and does not track your browsing history, tabs, or visited websites.
- **Local-First Storage:** All user preferences (saved city, appearance mode, refresh interval, locked weather preset, and custom keyboard shortcuts) are stored locally in Firefox via `browser.storage.local`.
- **Optional Coarse Location for Weather Lookup (`locationInfo`):**
  - When you enter a city name, CirroPane queries the public Open-Meteo Geocoding API (`geocoding-api.open-meteo.com`) to resolve coarse coordinates, then sends the selected city's coordinates rounded to `0.01°` (~1.1 km) to `api.open-meteo.com` to fetch current weather conditions.
  - When you explicitly opt in to **Device Location**, CirroPane requests Firefox's optional `geolocation` permission, rounds your coordinates to `0.01°` (~1.1 km), and queries Open-Meteo (`api.open-meteo.com`) solely for current weather condition code, temperature, wind speed, and day/night state.
  - **Consent & Polling Controls:** Nothing is transmitted to Open-Meteo until you grant Firefox's built-in optional `locationInfo` consent prompt. You may withdraw consent or revoke `geolocation` at any time in the CirroPane popup or Firefox Add-ons Manager, and CirroPane immediately clears scheduled polling and deletes device coordinates. Scheduled polling also stops automatically while CirroPane is paused or locked to a manual theme.
  - **What Open-Meteo Receives:** Open-Meteo receives the submitted city query or coarse coordinates and standard HTTPS connection metadata, including your IP address. Per Open-Meteo's terms (`https://open-meteo.com/en/terms`), server logs may include coordinates and are retained for up to 90 days. CirroPane operates no servers of its own.
- **Automated Decision-Making (Australia Privacy Act APP 1.7–1.9):** CirroPane does not perform automated decision-making with legal or similarly significant effects on individuals.
- **Support:** `https://www.crispvanelabs.com/cirropane/support`
