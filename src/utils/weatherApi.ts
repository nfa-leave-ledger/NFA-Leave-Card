export interface WeatherBranchPreset {
  id: string;
  label: string;
  city: string;
  latitude: number;
  longitude: number;
}

export const NFA_WEATHER_PRESETS: readonly WeatherBranchPreset[] = [
  {
    id: 'tagum',
    label: 'Davao del Norte (Tagum City)',
    city: 'Tagum City, Davao del Norte',
    latitude: 7.4479,
    longitude: 125.8078,
  },
  {
    id: 'qc',
    label: 'NFA Central Office (Quezon City)',
    city: 'Quezon City, Metro Manila',
    latitude: 14.651,
    longitude: 121.0493,
  },
  {
    id: 'davao',
    label: 'Region XI (Davao City)',
    city: 'Davao City',
    latitude: 7.0731,
    longitude: 125.6128,
  },
  {
    id: 'cebu',
    label: 'Region VII (Cebu City)',
    city: 'Cebu City',
    latitude: 10.3157,
    longitude: 123.8854,
  },
  {
    id: 'iloilo',
    label: 'Region VI (Iloilo City)',
    city: 'Iloilo City',
    latitude: 10.7202,
    longitude: 122.5621,
  },
  {
    id: 'cdo',
    label: 'Region X (Cagayan de Oro)',
    city: 'Cagayan de Oro',
    latitude: 8.4542,
    longitude: 124.6319,
  },
] as const;

export interface WeatherForecastDaySummary {
  dateKey?: string;
  dateLabel: string;
  conditionText: string;
  conditionType: string;
  iconUrl: string;
  maxTempC: number | null;
  minTempC: number | null;
  rainChancePercent: number | null;
}

export interface WeatherReport {
  locationLabel: string;
  latitude: number;
  longitude: number;
  observedAtIso: string;
  fetchedAtIso: string;
  timeZoneId: string;
  isDaytime: boolean;
  temperatureC: number | null;
  feelsLikeC: number | null;
  conditionText: string;
  conditionType: string;
  iconUrl: string;
  humidityPercent: number | null;
  windKph: number | null;
  windCardinal: string;
  rainChancePercent: number | null;
  uvIndex: number | null;
  forecastDays: WeatherForecastDaySummary[];
}

export interface SavedWeatherPreference {
  mode: 'preset' | 'custom';
  presetId: string;
  label: string;
  latitude: number;
  longitude: number;
}

const PREF_STORAGE_KEY = 'nfa-leave-weather-pref-v1';
const CACHE_STORAGE_KEY = 'nfa-leave-weather-cache-v1';
const ATTRIBUTION_HEADER_ID = 'gmp_mcp_codeassist_v1_aistudio';
const DEFAULT_STALE_AGE_MS = 10 * 60 * 1000;

function normalizeWeatherIconUrl(rawBaseUri: unknown): string {
  if (typeof rawBaseUri !== 'string') return '';
  const trimmed = rawBaseUri.trim();
  if (!trimmed.startsWith('https://')) return '';
  return trimmed.endsWith('.svg') || trimmed.endsWith('.png') ? trimmed : `${trimmed}.svg`;
}

function readFiniteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function formatForecastDateMeta(raw: unknown): { dateKey: string; dateLabel: string } {
  if (!raw || typeof raw !== 'object') return { dateKey: '', dateLabel: '—' };
  const d = raw as { year?: unknown; month?: unknown; day?: unknown };
  if (
    typeof d.year === 'number' &&
    typeof d.month === 'number' &&
    typeof d.day === 'number'
  ) {
    const dt = new Date(d.year, d.month - 1, d.day);
    const mm = String(d.month).padStart(2, '0');
    const dd = String(d.day).padStart(2, '0');
    return {
      dateKey: `${d.year}-${mm}-${dd}`,
      dateLabel: dt.toLocaleDateString(undefined, {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
      }),
    };
  }
  return { dateKey: '', dateLabel: '—' };
}

function formatWindCardinal(raw: unknown): string {
  if (typeof raw !== 'string' || !raw.trim()) return '';
  const map: Record<string, string> = {
    NORTH: 'N',
    NORTH_NORTHEAST: 'NNE',
    NORTHEAST: 'NE',
    EAST_NORTHEAST: 'ENE',
    EAST: 'E',
    EAST_SOUTHEAST: 'ESE',
    SOUTHEAST: 'SE',
    SOUTH_SOUTHEAST: 'SSE',
    SOUTH: 'S',
    SOUTH_SOUTHWEST: 'SSW',
    SOUTHWEST: 'SW',
    WEST_SOUTHWEST: 'WSW',
    WEST: 'W',
    WEST_NORTHWEST: 'WNW',
    NORTHWEST: 'NW',
    NORTH_NORTHWEST: 'NNW',
  };
  return map[raw.toUpperCase()] ?? raw.replace(/_/g, ' ');
}

export function isQuotaExceededApiError(status: number, payload: unknown): boolean {
  if (status === 429) return true;
  if (payload && typeof payload === 'object' && 'error' in payload) {
    const errObj = (payload as { error?: { status?: unknown; code?: unknown } }).error;
    if (errObj?.code === 429 || errObj?.status === 'RESOURCE_EXHAUSTED') {
      return true;
    }
  }
  return false;
}

export function parseDailyForecastPayload(payload: unknown): WeatherForecastDaySummary[] {
  if (!payload || typeof payload !== 'object') return [];
  const rawList = (payload as { forecastDays?: unknown }).forecastDays;
  if (!Array.isArray(rawList) || rawList.length === 0) return [];

  return rawList.slice(0, 3).map((item) => {
    const dayObj = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
    const daytime = (dayObj.daytimeForecast && typeof dayObj.daytimeForecast === 'object'
      ? dayObj.daytimeForecast
      : null) as Record<string, unknown> | null;
    const nighttime = (dayObj.nighttimeForecast && typeof dayObj.nighttimeForecast === 'object'
      ? dayObj.nighttimeForecast
      : null) as Record<string, unknown> | null;

    // Day 0 late at night may omit daytimeForecast; fall back cleanly to nighttimeForecast
    const preferredWindow =
      (daytime?.weatherCondition ? daytime : nighttime) ?? daytime ?? nighttime ?? {};

    const weatherCondition = (preferredWindow.weatherCondition &&
    typeof preferredWindow.weatherCondition === 'object'
      ? preferredWindow.weatherCondition
      : {}) as Record<string, unknown>;
    const descObj = (weatherCondition.description && typeof weatherCondition.description === 'object'
      ? weatherCondition.description
      : {}) as Record<string, unknown>;
    const precip = (preferredWindow.precipitation &&
    typeof preferredWindow.precipitation === 'object'
      ? preferredWindow.precipitation
      : {}) as Record<string, unknown>;
    const precipProb = (precip.probability && typeof precip.probability === 'object'
      ? precip.probability
      : {}) as Record<string, unknown>;
    const maxTemp = (dayObj.maxTemperature && typeof dayObj.maxTemperature === 'object'
      ? dayObj.maxTemperature
      : {}) as Record<string, unknown>;
    const minTemp = (dayObj.minTemperature && typeof dayObj.minTemperature === 'object'
      ? dayObj.minTemperature
      : {}) as Record<string, unknown>;
    const dateMeta = formatForecastDateMeta(dayObj.displayDate);

    return {
      dateKey: dateMeta.dateKey || undefined,
      dateLabel: dateMeta.dateLabel,
      conditionText:
        typeof descObj.text === 'string' && descObj.text.trim()
          ? descObj.text.trim()
          : 'Forecast',
      conditionType: typeof weatherCondition.type === 'string' ? weatherCondition.type : 'CLEAR',
      iconUrl: normalizeWeatherIconUrl(weatherCondition.iconBaseUri),
      maxTempC: readFiniteNumber(maxTemp.degrees),
      minTempC: readFiniteNumber(minTemp.degrees),
      rainChancePercent: readFiniteNumber(precipProb.percent),
    };
  });
}

export function parseCurrentConditionsPayload(
  payload: unknown,
  location: { label: string; latitude: number; longitude: number },
  forecastDays: WeatherForecastDaySummary[] = [],
  fetchedAtIso: string = new Date().toISOString(),
): WeatherReport {
  const root = (payload && typeof payload === 'object' ? payload : {}) as Record<string, unknown>;
  const tz = (root.timeZone && typeof root.timeZone === 'object' ? root.timeZone : {}) as Record<
    string,
    unknown
  >;
  const cond = (root.weatherCondition && typeof root.weatherCondition === 'object'
    ? root.weatherCondition
    : {}) as Record<string, unknown>;
  const desc = (cond.description && typeof cond.description === 'object'
    ? cond.description
    : {}) as Record<string, unknown>;
  const temp = (root.temperature && typeof root.temperature === 'object'
    ? root.temperature
    : {}) as Record<string, unknown>;
  const feels = (root.feelsLikeTemperature && typeof root.feelsLikeTemperature === 'object'
    ? root.feelsLikeTemperature
    : {}) as Record<string, unknown>;
  const precip = (root.precipitation && typeof root.precipitation === 'object'
    ? root.precipitation
    : {}) as Record<string, unknown>;
  const precipProb = (precip.probability && typeof precip.probability === 'object'
    ? precip.probability
    : {}) as Record<string, unknown>;
  const wind = (root.wind && typeof root.wind === 'object' ? root.wind : {}) as Record<
    string,
    unknown
  >;
  const windSpeed = (wind.speed && typeof wind.speed === 'object' ? wind.speed : {}) as Record<
    string,
    unknown
  >;
  const windDir = (wind.direction && typeof wind.direction === 'object'
    ? wind.direction
    : {}) as Record<string, unknown>;

  return {
    locationLabel: location.label,
    latitude: location.latitude,
    longitude: location.longitude,
    observedAtIso:
      typeof root.currentTime === 'string' && root.currentTime.trim()
        ? root.currentTime
        : fetchedAtIso,
    fetchedAtIso,
    timeZoneId: typeof tz.id === 'string' ? tz.id : 'Asia/Manila',
    isDaytime: typeof root.isDaytime === 'boolean' ? root.isDaytime : true,
    temperatureC: readFiniteNumber(temp.degrees),
    feelsLikeC: readFiniteNumber(feels.degrees),
    conditionText:
      typeof desc.text === 'string' && desc.text.trim() ? desc.text.trim() : 'Current Conditions',
    conditionType: typeof cond.type === 'string' ? cond.type : 'CLEAR',
    iconUrl: normalizeWeatherIconUrl(cond.iconBaseUri),
    humidityPercent: readFiniteNumber(root.relativeHumidity),
    windKph: readFiniteNumber(windSpeed.value),
    windCardinal: formatWindCardinal(windDir.cardinal),
    rainChancePercent: readFiniteNumber(precipProb.percent),
    uvIndex: readFiniteNumber(root.uvIndex),
    forecastDays,
  };
}

export function doesCachedReportMatchPreference(
  report: WeatherReport | null,
  pref: SavedWeatherPreference,
): boolean {
  if (!report) return false;
  return (
    Math.abs(report.latitude - pref.latitude) < 0.0005 &&
    Math.abs(report.longitude - pref.longitude) < 0.0005
  );
}

export function isWeatherReportStale(
  report: WeatherReport | null,
  nowMs: number = Date.now(),
  maxAgeMs: number = DEFAULT_STALE_AGE_MS,
): boolean {
  if (!report) return true;
  const timestamp = Date.parse(report.fetchedAtIso || report.observedAtIso || '');
  if (!Number.isFinite(timestamp)) return true;
  return nowMs - timestamp >= maxAgeMs;
}

export function loadWeatherLocationPreference(): SavedWeatherPreference {
  const fallbackPreset = NFA_WEATHER_PRESETS[0];
  const fallback: SavedWeatherPreference = {
    mode: 'preset',
    presetId: fallbackPreset.id,
    label: fallbackPreset.city,
    latitude: fallbackPreset.latitude,
    longitude: fallbackPreset.longitude,
  };

  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(PREF_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<SavedWeatherPreference>;
    if (
      typeof parsed.latitude === 'number' &&
      Number.isFinite(parsed.latitude) &&
      typeof parsed.longitude === 'number' &&
      Number.isFinite(parsed.longitude) &&
      typeof parsed.label === 'string' &&
      parsed.label.trim()
    ) {
      return {
        mode: parsed.mode === 'custom' ? 'custom' : 'preset',
        presetId: typeof parsed.presetId === 'string' ? parsed.presetId : fallbackPreset.id,
        label: parsed.label.trim(),
        latitude: parsed.latitude,
        longitude: parsed.longitude,
      };
    }
  } catch {
    // Ignore storage read failures
  }
  return fallback;
}

export function saveWeatherLocationPreference(pref: SavedWeatherPreference): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PREF_STORAGE_KEY, JSON.stringify(pref));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadCachedWeatherReport(): WeatherReport | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(CACHE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<WeatherReport>;
    if (parsed && typeof parsed.locationLabel === 'string') {
      return {
        ...(parsed as WeatherReport),
        forecastDays: Array.isArray(parsed.forecastDays) ? parsed.forecastDays : [],
        fetchedAtIso:
          typeof parsed.fetchedAtIso === 'string' && parsed.fetchedAtIso.trim()
            ? parsed.fetchedAtIso
            : typeof parsed.observedAtIso === 'string'
              ? parsed.observedAtIso
              : '',
      };
    }
  } catch {
    // Ignore parse errors
  }
  return null;
}

export function saveCachedWeatherReport(report: WeatherReport): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(CACHE_STORAGE_KEY, JSON.stringify(report));
  } catch {
    // Ignore storage quota errors
  }
}

export function mapWmoWeatherCode(code: unknown): { conditionText: string; conditionType: string } {
  const numeric = typeof code === 'number' && Number.isFinite(code) ? Math.round(code) : -1;
  switch (numeric) {
    case 0:
      return { conditionText: 'Clear sky', conditionType: 'CLEAR' };
    case 1:
      return { conditionText: 'Mainly clear', conditionType: 'MOSTLY_CLEAR' };
    case 2:
      return { conditionText: 'Partly cloudy', conditionType: 'PARTLY_CLOUDY' };
    case 3:
      return { conditionText: 'Overcast', conditionType: 'CLOUDY' };
    case 45:
    case 48:
      return { conditionText: 'Foggy', conditionType: 'FOG' };
    case 51:
      return { conditionText: 'Light drizzle', conditionType: 'DRIZZLE' };
    case 53:
      return { conditionText: 'Moderate drizzle', conditionType: 'DRIZZLE' };
    case 55:
      return { conditionText: 'Dense drizzle', conditionType: 'DRIZZLE' };
    case 56:
    case 57:
      return { conditionText: 'Freezing drizzle', conditionType: 'DRIZZLE' };
    case 61:
      return { conditionText: 'Light rain', conditionType: 'RAIN' };
    case 63:
      return { conditionText: 'Moderate rain', conditionType: 'RAIN' };
    case 65:
      return { conditionText: 'Heavy rain', conditionType: 'RAIN' };
    case 66:
    case 67:
      return { conditionText: 'Freezing rain', conditionType: 'RAIN' };
    case 71:
    case 73:
    case 75:
    case 77:
      return { conditionText: 'Snow', conditionType: 'SNOW' };
    case 80:
      return { conditionText: 'Light rain showers', conditionType: 'RAIN' };
    case 81:
      return { conditionText: 'Rain showers', conditionType: 'RAIN' };
    case 82:
      return { conditionText: 'Heavy rain showers', conditionType: 'RAIN' };
    case 85:
    case 86:
      return { conditionText: 'Snow showers', conditionType: 'SNOW' };
    case 95:
      return { conditionText: 'Thunderstorm', conditionType: 'THUNDERSTORM' };
    case 96:
    case 99:
      return { conditionText: 'Thunderstorm with hail', conditionType: 'THUNDERSTORM' };
    default:
      return { conditionText: 'Current Conditions', conditionType: 'CLEAR' };
  }
}

function degreesToCardinal(deg: unknown): string {
  if (typeof deg !== 'number' || !Number.isFinite(deg)) return '';
  const dirs = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
  const normalized = ((deg % 360) + 360) % 360;
  return dirs[Math.round(normalized / 22.5) % 16];
}

function formatIsoDateKeyToShortLabel(dateKey: string): string {
  const parts = dateKey.split('-').map((p) => Number.parseInt(p, 10));
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return dateKey;
  const [y, m, d] = parts;
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
}

export function parseOpenMeteoPayload(
  payload: unknown,
  location: { label: string; latitude: number; longitude: number },
  fetchedAtIso: string = new Date().toISOString(),
): WeatherReport {
  const root = (payload && typeof payload === 'object' ? payload : {}) as Record<string, unknown>;
  const current = (root.current && typeof root.current === 'object' ? root.current : {}) as Record<
    string,
    unknown
  >;
  const daily = (root.daily && typeof root.daily === 'object' ? root.daily : {}) as Record<
    string,
    unknown
  >;
  const hourly = (root.hourly && typeof root.hourly === 'object' ? root.hourly : {}) as Record<
    string,
    unknown
  >;

  const dailyTimes = Array.isArray(daily.time) ? daily.time : [];
  const dailyCodes = Array.isArray(daily.weather_code) ? daily.weather_code : [];
  const dailyMax = Array.isArray(daily.temperature_2m_max) ? daily.temperature_2m_max : [];
  const dailyMin = Array.isArray(daily.temperature_2m_min) ? daily.temperature_2m_min : [];
  const dailyRain = Array.isArray(daily.precipitation_probability_max)
    ? daily.precipitation_probability_max
    : [];

  const forecastDays: WeatherForecastDaySummary[] = dailyTimes.slice(0, 3).map((rawDate, idx) => {
    const dateKey = typeof rawDate === 'string' ? rawDate : '';
    const mapped = mapWmoWeatherCode(dailyCodes[idx]);
    return {
      dateKey: dateKey || undefined,
      dateLabel: dateKey ? formatIsoDateKeyToShortLabel(dateKey) : '—',
      conditionText: mapped.conditionText,
      conditionType: mapped.conditionType,
      iconUrl: '',
      maxTempC: readFiniteNumber(dailyMax[idx]),
      minTempC: readFiniteNumber(dailyMin[idx]),
      rainChancePercent: readFiniteNumber(dailyRain[idx]),
    };
  });

  // Match current hour precipitation probability if available
  let currentRainProb: number | null = readFiniteNumber(dailyRain[0]);
  const currentTimeStr = typeof current.time === 'string' ? current.time : '';
  const hourlyTimes = Array.isArray(hourly.time) ? hourly.time : [];
  const hourlyProbs = Array.isArray(hourly.precipitation_probability)
    ? hourly.precipitation_probability
    : [];
  if (currentTimeStr && hourlyTimes.length > 0) {
    const hourPrefix = currentTimeStr.slice(0, 13);
    const matchIdx = hourlyTimes.findIndex(
      (t) => typeof t === 'string' && t.startsWith(hourPrefix),
    );
    if (matchIdx >= 0) {
      const matchedProb = readFiniteNumber(hourlyProbs[matchIdx]);
      if (matchedProb !== null) currentRainProb = matchedProb;
    }
  }

  const currentCond = mapWmoWeatherCode(current.weather_code);
  return {
    locationLabel: location.label,
    latitude: location.latitude,
    longitude: location.longitude,
    observedAtIso: fetchedAtIso,
    fetchedAtIso,
    timeZoneId: typeof root.timezone === 'string' && root.timezone ? root.timezone : 'Asia/Manila',
    isDaytime: current.is_day === 0 ? false : true,
    temperatureC: readFiniteNumber(current.temperature_2m),
    feelsLikeC: readFiniteNumber(current.apparent_temperature),
    conditionText: currentCond.conditionText,
    conditionType: currentCond.conditionType,
    iconUrl: '',
    humidityPercent: readFiniteNumber(current.relative_humidity_2m),
    windKph: readFiniteNumber(current.wind_speed_10m),
    windCardinal: degreesToCardinal(current.wind_direction_10m),
    rainChancePercent: currentRainProb,
    uvIndex: null,
    forecastDays,
  };
}

async function fetchOpenMeteoWeatherReport(location: {
  label: string;
  latitude: number;
  longitude: number;
}): Promise<WeatherReport> {
  const url = new URL('https://api.open-meteo.com/v1/forecast');
  url.searchParams.set('latitude', String(location.latitude));
  url.searchParams.set('longitude', String(location.longitude));
  url.searchParams.set(
    'current',
    'temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,weather_code,wind_speed_10m,wind_direction_10m',
  );
  url.searchParams.set(
    'daily',
    'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max',
  );
  url.searchParams.set('hourly', 'precipitation_probability');
  url.searchParams.set('forecast_days', '3');
  url.searchParams.set('timezone', 'auto');

  const res = await fetch(url.toString(), { method: 'GET', cache: 'no-store' });
  if (!res.ok) {
    throw new Error(`Unable to fetch live weather (${res.status}).`);
  }
  const payload = await res.json();
  const report = parseOpenMeteoPayload(payload, location, new Date().toISOString());
  saveCachedWeatherReport(report);
  return report;
}

export async function fetchGoogleWeatherReport(location: {
  label: string;
  latitude: number;
  longitude: number;
}): Promise<WeatherReport> {
  const rawKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY?.trim() ?? '';
  const hasUsableGoogleKey = Boolean(rawKey && rawKey !== 'MY_GOOGLE_MAPS_API_KEY');
  if (!hasUsableGoogleKey) {
    return fetchOpenMeteoWeatherReport(location);
  }

  const currentUrl = new URL('https://weather.googleapis.com/v1/currentConditions:lookup');
  currentUrl.searchParams.set('key', rawKey);
  currentUrl.searchParams.set('location.latitude', String(location.latitude));
  currentUrl.searchParams.set('location.longitude', String(location.longitude));
  currentUrl.searchParams.set('unitsSystem', 'METRIC');

  const dailyUrl = new URL('https://weather.googleapis.com/v1/forecast/days:lookup');
  dailyUrl.searchParams.set('key', rawKey);
  dailyUrl.searchParams.set('location.latitude', String(location.latitude));
  dailyUrl.searchParams.set('location.longitude', String(location.longitude));
  dailyUrl.searchParams.set('unitsSystem', 'METRIC');
  dailyUrl.searchParams.set('days', '3');

  const requestInit: RequestInit = {
    method: 'GET',
    cache: 'no-store',
    headers: {
      'X-Goog-Maps-Solution-ID': ATTRIBUTION_HEADER_ID,
    },
  };

  let currentRes: Response;
  let dailyRes: Response | null = null;
  try {
    [currentRes, dailyRes] = await Promise.all([
      fetch(currentUrl.toString(), requestInit),
      fetch(dailyUrl.toString(), requestInit).catch(() => null),
    ]);
  } catch {
    return fetchOpenMeteoWeatherReport(location);
  }

  let currentPayload: unknown = null;
  try {
    currentPayload = await currentRes.json();
  } catch {
    currentPayload = null;
  }

  if (isQuotaExceededApiError(currentRes.status, currentPayload)) {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
    }
    throw new Error('Google Maps Weather API quota reached for today.');
  }

  if (!currentRes.ok) {
    // If key is restricted or rejected on an external origin (e.g., GitHub Pages), fall back to live Open-Meteo
    if (currentRes.status === 400 || currentRes.status === 401 || currentRes.status === 403) {
      return fetchOpenMeteoWeatherReport(location);
    }
    throw new Error(`Unable to fetch current weather (${currentRes.status}).`);
  }

  let forecastDays: WeatherForecastDaySummary[] = [];
  if (dailyRes) {
    let dailyPayload: unknown = null;
    try {
      dailyPayload = await dailyRes.json();
    } catch {
      dailyPayload = null;
    }

    if (isQuotaExceededApiError(dailyRes.status, dailyPayload)) {
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
      }
    } else if (dailyRes.ok && dailyPayload) {
      forecastDays = parseDailyForecastPayload(dailyPayload);
    }
  }

  const report = parseCurrentConditionsPayload(
    currentPayload,
    location,
    forecastDays,
    new Date().toISOString(),
  );
  saveCachedWeatherReport(report);
  return report;
}

export function requestBrowserCoordinates(): Promise<{ latitude: number; longitude: number }> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject(new Error('Location services are not available in this browser.'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) => {
        resolve({
          latitude: Number(position.coords.latitude.toFixed(4)),
          longitude: Number(position.coords.longitude.toFixed(4)),
        });
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          reject(new Error('Location permission was denied. Select a branch city preset instead.'));
        } else {
          reject(new Error('Unable to read your current device location.'));
        }
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 },
    );
  });
}
