/**
 * Privacy-preserving Open-Meteo Forecast & Geocoding client for CirroPane.
 * Enforces Firefox optional locationInfo data-collection consent, rounds all coordinates
 * to 0.01 degrees (~1.1 km), enforces timeouts, and strictly validates JSON payloads.
 */

const GEOCODING_BASE = "https://geocoding-api.open-meteo.com/v1/search";
const FORECAST_BASE = "https://api.open-meteo.com/v1/forecast";
const REQUEST_TIMEOUT_MS = 10000;

/** Firefox built-in data-collection consent covering Open-Meteo location queries. */
export const LOCATION_DATA_CONSENT = Object.freeze({ data_collection: ["locationInfo"] });

const isFiniteNumber = (value) => typeof value === "number" && Number.isFinite(value);

/**
 * Round a numeric coordinate to 0.01 degrees (~1.1 km precision) for privacy minimization.
 * Rejects null, booleans, empty strings, and non-finite inputs.
 * @param {number | string} value
 * @returns {number}
 */
export function roundCoordinate(value) {
  if (typeof value !== "number" && typeof value !== "string") {
    throw new Error("Invalid geographic coordinate.");
  }
  if (typeof value === "string" && value.trim() === "") {
    throw new Error("Invalid geographic coordinate.");
  }
  const num = Number(value);
  if (!Number.isFinite(num)) {
    throw new Error("Invalid geographic coordinate.");
  }
  return Math.round(num * 100) / 100;
}

/**
 * Check whether latitude and longitude are valid finite WGS-84 coordinates.
 * @param {unknown} latitude
 * @param {unknown} longitude
 * @returns {boolean}
 */
export function isValidLatLon(latitude, longitude) {
  try {
    const lat = roundCoordinate(latitude);
    const lon = roundCoordinate(longitude);
    return lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180;
  } catch {
    return false;
  }
}

/**
 * Throw if coordinates fall outside WGS-84 bounds.
 * @param {number} latitude
 * @param {number} longitude
 */
export function assertCoordinateRange(latitude, longitude) {
  if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
    throw new Error("Location coordinates are out of valid range.");
  }
}

/**
 * Refuse to transmit any location data unless Firefox's locationInfo consent is granted.
 */
async function requireLocationConsent() {
  if (
    typeof browser !== "undefined" &&
    browser?.permissions?.contains &&
    !(await browser.permissions.contains(LOCATION_DATA_CONSENT))
  ) {
    throw new Error(
      "Weather sync needs your permission to share coarse location data with Open-Meteo. Click Refresh Weather Now or search a city to allow it."
    );
  }
}

async function fetchJsonWithTimeout(url) {
  await requireLocationConsent();

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  let httpStatus = 0;

  try {
    const response = await fetch(url, {
      method: "GET",
      cache: "no-store",
      credentials: "omit",
      signal: controller.signal,
    });

    httpStatus = response.status;
    if (!response.ok) {
      throw new Error(`Open-Meteo returned HTTP ${httpStatus}. Try again later.`);
    }

    try {
      return await response.json();
    } catch {
      throw new Error("Received an unexpected weather data format from Open-Meteo.");
    }
  } catch (err) {
    if (err && err.name === "AbortError") {
      throw new Error("Weather request timed out. Check your connection and try again.");
    }
    if (
      err instanceof Error &&
      (err.message.startsWith("Open-Meteo returned HTTP") ||
        err.message.startsWith("Received an unexpected weather data format") ||
        err.message.startsWith("Weather sync needs your permission"))
    ) {
      throw err;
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
  if (query.length < 2) {
    throw new Error("Enter at least 2 characters for a city name.");
  }
  if (query.length > 80) {
    throw new Error("City name must be 80 characters or fewer.");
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
    .filter((item) => item && typeof item.name === "string" && isValidLatLon(item.latitude, item.longitude))
    .map((item) => ({
      name: item.name.trim(),
      admin1: typeof item.admin1 === "string" ? item.admin1.trim() : "",
      country:
        typeof item.country_code === "string"
          ? item.country_code.trim()
          : typeof item.country === "string"
            ? item.country.trim()
            : "",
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
  assertCoordinateRange(lat, lon);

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
    !Number.isInteger(current.weather_code) ||
    current.weather_code < 0 ||
    current.weather_code > 99 ||
    !isFiniteNumber(current.temperature_2m) ||
    !isFiniteNumber(current.wind_speed_10m) ||
    current.wind_speed_10m < 0 ||
    (current.is_day !== 0 && current.is_day !== 1)
  ) {
    throw new Error("Received an unexpected weather data format from Open-Meteo.");
  }

  return {
    weatherCode: current.weather_code,
    isDay: current.is_day === 1,
    windSpeedKmh: Math.round(current.wind_speed_10m),
    temperatureC: Math.round(current.temperature_2m * 10) / 10,
    fetchedAt: new Date().toISOString(),
  };
}
