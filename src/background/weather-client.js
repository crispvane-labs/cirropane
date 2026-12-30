/**
 * Privacy-preserving Open-Meteo Forecast & Geocoding client for CirroPane.
 * Rounds all coordinates to 0.01 degrees (~1.1 km), enforces request timeouts,
 * and strictly validates API JSON payloads before use.
 */

const GEOCODING_BASE = "https://geocoding-api.open-meteo.com/v1/search";
const FORECAST_BASE = "https://api.open-meteo.com/v1/forecast";
const REQUEST_TIMEOUT_MS = 10000;

/**
 * Round a coordinate to 0.01 degrees (~1.1 km precision) for privacy minimization.
 * @param {number} value
 * @returns {number}
 */
export function roundCoordinate(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) {
    throw new Error("Invalid geographic coordinate.");
  }
  return Math.round(num * 100) / 100;
}

async function fetchJsonWithTimeout(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(url, {
      method: "GET",
      cache: "no-store",
      credentials: "omit",
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new Error(`Weather service returned HTTP ${response.status}.`);
    }

    return await response.json();
  } catch (err) {
    if (err && err.name === "AbortError") {
      throw new Error("Weather request timed out. Check your connection and try again.");
    }
    throw new Error("Could not reach Open-Meteo. Check your internet connection.");
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Search cities by name using Open-Meteo Geocoding API.
 * @param {string} rawQuery
 * @returns {Promise<Array<{ name: string, admin1: string, country: string, latitude: number, longitude: number }>>}
 */
export async function searchCities(rawQuery) {
  const query = typeof rawQuery === "string" ? rawQuery.trim() : "";
  if (query.length < 2 || query.length > 80) {
    throw new Error("Enter at least 2 characters for a city name.");
  }

  const params = new URLSearchParams({
    name: query,
    count: "5",
    language: "en",
    format: "json",
  });

  const data = await fetchJsonWithTimeout(`${GEOCODING_BASE}?${params.toString()}`);
  const results = Array.isArray(data?.results) ? data.results : [];

  return results
    .filter(
      (item) =>
        item &&
        typeof item.name === "string" &&
        Number.isFinite(Number(item.latitude)) &&
        Number.isFinite(Number(item.longitude))
    )
    .map((item) => ({
      name: item.name.trim(),
      admin1: typeof item.admin1 === "string" ? item.admin1.trim() : "",
      country: typeof item.country_code === "string" ? item.country_code.trim() : (typeof item.country === "string" ? item.country.trim() : ""),
      latitude: roundCoordinate(item.latitude),
      longitude: roundCoordinate(item.longitude),
    }));
}

/**
 * Fetch current weather telemetry from Open-Meteo using coarse rounded coordinates.
 * @param {number} latitude
 * @param {number} longitude
 * @returns {Promise<{ weatherCode: number, isDay: boolean, windSpeedKmh: number, temperatureC: number, fetchedAt: string }>}
 */
export async function fetchCurrentWeather(latitude, longitude) {
  const lat = roundCoordinate(latitude);
  const lon = roundCoordinate(longitude);

  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) {
    throw new Error("Location coordinates are out of valid range.");
  }

  const params = new URLSearchParams({
    latitude: String(lat),
    longitude: String(lon),
    current: "weather_code,is_day,wind_speed_10m,temperature_2m",
    timezone: "auto",
  });

  const data = await fetchJsonWithTimeout(`${FORECAST_BASE}?${params.toString()}`);
  const current = data && typeof data.current === "object" ? data.current : null;

  if (
    !current ||
    !Number.isFinite(Number(current.weather_code)) ||
    !Number.isFinite(Number(current.temperature_2m)) ||
    !Number.isFinite(Number(current.wind_speed_10m)) ||
    (current.is_day !== 0 && current.is_day !== 1)
  ) {
    throw new Error("Received an unexpected weather data format from Open-Meteo.");
  }

  return {
    weatherCode: Number(current.weather_code),
    isDay: current.is_day === 1,
    windSpeedKmh: Math.round(Number(current.wind_speed_10m)),
    temperatureC: Math.round(Number(current.temperature_2m) * 10) / 10,
    fetchedAt: new Date().toISOString(),
  };
}
