# Privacy Policy — CirroPane

**Effective Date:** 30 December 2026  
**Public Policy URL:** `https://www.crispvanelabs.com/cirropane/privacy`

## Summary

- **Zero Accounts & Zero Telemetry:** CirroPane does not require an account, does not collect analytics, and does not track your browsing history, tabs, or visited websites.
- **Local-First Storage:** All user preferences (saved city, appearance mode, refresh interval, locked weather preset, and custom keyboard shortcuts) are stored locally in Firefox via `browser.storage.local`.
- **Optional Coarse Location for Weather Lookup:**
  - When you enter a city name, CirroPane queries the public Open-Meteo Geocoding API (`geocoding-api.open-meteo.com`) to resolve coarse coordinates.
  - When you explicitly opt in to **Device Location**, CirroPane requests Firefox's optional `geolocation` permission, rounds your coordinates to `0.01°` (~1.1 km), and queries Open-Meteo (`api.open-meteo.com`) solely to fetch the current weather condition code, wind speed, and day/night state.
- **Automated Decision-Making (Australia Privacy Act APP 1.7–1.9):** CirroPane does not perform automated decision-making with legal or similarly significant effects on individuals.
- **Support:** `https://www.crispvanelabs.com/cirropane/support`
