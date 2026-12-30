# CirroPane

**CirroPane** (`v1.0.0`) is a Firefox Manifest V3 dynamic weather theme extension that updates your Firefox browser chrome (window frame, toolbar, tab strip, Vertical Tabs sidebar, and native New Tab accents) using **static, zero-animation weather-matched background images and WCAG 2.2 AA atmospheric color palettes**.

## Features
- **Zero-Animation Static Theme Refresh:** 18 crisp, zero-EXIF static PNG chrome backgrounds swapped cleanly via `browser.theme.update()` (no CSS, SVG, APNG, or Canvas animations).
- **18 Static Weather Presets (9 Conditions × Day/Night):** Clear/Sunny, Partly Cloudy, Overcast, Fog/Mist, Rain/Drizzle, Thunderstorm, Snow, Blizzard/Heavy Snow, and Windy — every palette pair and banner pixel meets WCAG 2.2 AA (`>= 4.5:1`) contrast.
- **Opt-In Location & Open-Meteo Sync:** Manual city search or optional coarse (`0.01°`) device geolocation gated behind Firefox's `locationInfo` data-collection consent, with pause/lock-aware `browser.alarms` polling (`15 / 30 / 60 min`).
- **Accessible Monochrome Extension UI:** High-contrast `#000000` / `#FFFFFF` extension UI (`Light`, `Dark`, and `Auto` modes, `>= 16 px` typography, `✓ ` active tick prefixes, unassigned-by-default `Shortcut Mapping`, and MIT-style Boolean `Search Help`).

## Build & Assets
- **Reproducible AMO Package:** `./scripts/package_amo.sh` writes `dist/amo/cirropane-firefox-v<version>.xpi` and its `.sha256`.
- **Regenerate Zero-EXIF Icons & Banners:** `python3 scripts/generate_static_assets.py`.

## Attribution, Documentation & Privacy
- Weather data by [Open-Meteo.com](https://open-meteo.com/), licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
- Homepage: `https://www.crispvanelabs.com/cirropane`
- Privacy Policy: `https://www.crispvanelabs.com/cirropane/privacy`
- Support: `https://www.crispvanelabs.com/cirropane/support`
