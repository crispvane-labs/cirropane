/**
 * Maps Open-Meteo WMO weather codes + wind speed + day/night flag
 * into one of CirroPane's 18 static weather theme presets.
 */

export const HIGH_WIND_THRESHOLD_KMH = 40;

/**
 * Resolve a static preset ID from weather telemetry.
 * @param {{ weatherCode: number, windSpeedKmh?: number, isDay?: boolean }} input
 * @returns {string}
 */
export function mapWeatherToPresetId({ weatherCode, windSpeedKmh = 0, isDay = true }) {
  const suffix = isDay ? "day" : "night";
  const code = Number(weatherCode);
  const numericWind = Number(windSpeedKmh);
  const wind = Number.isFinite(numericWind) && numericWind > 0 ? numericWind : 0;

  // Thunderstorm (95, 96, 99)
  if (code === 95 || code === 96 || code === 99) {
    return `thunderstorm-${suffix}`;
  }

  // Heavy snow / Blizzard (75, 86, or any snow with >= 40 km/h wind)
  if (code === 75 || code === 86) {
    return `blizzard-${suffix}`;
  }
  if (code === 71 || code === 73 || code === 77 || code === 85) {
    return wind >= HIGH_WIND_THRESHOLD_KMH ? `blizzard-${suffix}` : `snow-${suffix}`;
  }

  // Rain / Drizzle / Showers (51-67, 80-82)
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) {
    return `rain-${suffix}`;
  }

  // High wind override for non-precipitation states
  if (wind >= HIGH_WIND_THRESHOLD_KMH) {
    return `windy-${suffix}`;
  }

  // Fog / Mist (45, 48)
  if (code === 45 || code === 48) {
    return `fog-${suffix}`;
  }

  // Overcast (3)
  if (code === 3) {
    return `overcast-${suffix}`;
  }

  // Partly Cloudy (2)
  if (code === 2) {
    return `partly-cloudy-${suffix}`;
  }

  // Clear / Mainly Clear (0, 1) and safe default
  return `clear-${suffix}`;
}
