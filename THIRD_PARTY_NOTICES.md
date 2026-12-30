# Third-Party Notices & Consent — CirroPane

## Runtime JavaScript & CSS Dependencies
- **None.** CirroPane is implemented in 100% unminified vanilla ES modules, HTML, and CSS with zero bundled third-party runtime libraries.

## External Data Services (User-Initiated / Opt-In)
- **Open-Meteo Weather & Geocoding APIs** (`https://open-meteo.com/`):
  - Used strictly to resolve user-entered city queries (`geocoding-api.open-meteo.com`) and fetch current weather condition codes, wind speed, temperature, and day/night state (`api.open-meteo.com`) using coarse coordinates rounded to `0.01°` (~1.1 km).
  - No API keys, user accounts, cookies, or tracking identifiers are sent (`credentials: "omit"`).

## Assets & Icons
- All monochrome extension icons (`assets/icons/*.png`) and 18 static weather chrome banners (`assets/themes/*.png`) are original, zero-EXIF PNGs generated locally by `scripts/generate_static_assets.py` using Python 3 standard library modules only.
