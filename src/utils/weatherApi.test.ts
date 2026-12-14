import assert from 'node:assert/strict';
import test from 'node:test';
import {
  NFA_WEATHER_PRESETS,
  doesCachedReportMatchPreference,
  isQuotaExceededApiError,
  isWeatherReportStale,
  mapWmoWeatherCode,
  parseCurrentConditionsPayload,
  parseDailyForecastPayload,
  parseOpenMeteoPayload,
} from './weatherApi';

test('isQuotaExceededApiError flags 429 and RESOURCE_EXHAUSTED without false positives on 404/500', () => {
  assert.equal(isQuotaExceededApiError(429, {}), true);
  assert.equal(
    isQuotaExceededApiError(403, { error: { status: 'RESOURCE_EXHAUSTED', code: 429 } }),
    true,
  );
  assert.equal(isQuotaExceededApiError(404, { error: { status: 'NOT_FOUND' } }), false);
  assert.equal(isQuotaExceededApiError(500, null), false);
});

test('parseDailyForecastPayload bounds-checks empty arrays, parses 3-day outlook, and falls back to nighttimeForecast', () => {
  assert.deepEqual(parseDailyForecastPayload({}), []);
  assert.deepEqual(parseDailyForecastPayload({ forecastDays: [] }), []);

  const parsed = parseDailyForecastPayload({
    forecastDays: [
      {
        displayDate: { year: 2026, month: 12, day: 10 },
        daytimeForecast: {
          weatherCondition: {
            iconBaseUri: 'https://maps.gstatic.com/weather/v1/partly_cloudy',
            description: { text: 'Partly sunny' },
            type: 'PARTLY_CLOUDY',
          },
          precipitation: { probability: { percent: 25 } },
        },
        maxTemperature: { degrees: 32.4 },
        minTemperature: { degrees: 24.1 },
      },
      {
        displayDate: { year: 2026, month: 12, day: 11 },
        nighttimeForecast: {
          weatherCondition: {
            iconBaseUri: 'https://maps.gstatic.com/weather/v1/clear_night',
            description: { text: 'Clear tonight' },
            type: 'CLEAR',
          },
          precipitation: { probability: { percent: 10 } },
        },
        maxTemperature: { degrees: 31.0 },
        minTemperature: { degrees: 23.5 },
      },
    ],
  });

  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].dateKey, '2026-12-10');
  assert.equal(parsed[0].conditionText, 'Partly sunny');
  assert.equal(parsed[0].iconUrl, 'https://maps.gstatic.com/weather/v1/partly_cloudy.svg');
  assert.equal(parsed[0].maxTempC, 32.4);
  assert.equal(parsed[0].minTempC, 24.1);
  assert.equal(parsed[0].rainChancePercent, 25);

  assert.equal(parsed[1].dateKey, '2026-12-11');
  assert.equal(parsed[1].conditionText, 'Clear tonight');
  assert.equal(parsed[1].iconUrl, 'https://maps.gstatic.com/weather/v1/clear_night.svg');
  assert.equal(parsed[1].rainChancePercent, 10);
});

test('parseCurrentConditionsPayload formats Google Weather API payload and staleness helpers behave accurately', () => {
  const preset = NFA_WEATHER_PRESETS[0];
  const fetchedAt = '2026-12-13T16:00:00.000Z';
  const report = parseCurrentConditionsPayload(
    {
      currentTime: '2026-12-13T15:55:00Z',
      timeZone: { id: 'Asia/Manila' },
      isDaytime: true,
      weatherCondition: {
        iconBaseUri: 'https://maps.gstatic.com/weather/v1/sunny',
        description: { text: 'Sunny' },
        type: 'CLEAR',
      },
      temperature: { degrees: 31.2 },
      feelsLikeTemperature: { degrees: 34.5 },
      relativeHumidity: 68,
      uvIndex: 7,
      precipitation: { probability: { percent: 15 } },
      wind: {
        direction: { cardinal: 'EAST_NORTHEAST' },
        speed: { value: 14 },
      },
    },
    { label: preset.city, latitude: preset.latitude, longitude: preset.longitude },
    [],
    fetchedAt,
  );

  assert.equal(report.locationLabel, preset.city);
  assert.equal(report.fetchedAtIso, fetchedAt);
  assert.equal(report.temperatureC, 31.2);
  assert.equal(report.feelsLikeC, 34.5);
  assert.equal(report.humidityPercent, 68);
  assert.equal(report.windKph, 14);
  assert.equal(report.windCardinal, 'ENE');
  assert.equal(report.rainChancePercent, 15);
  assert.equal(report.iconUrl, 'https://maps.gstatic.com/weather/v1/sunny.svg');

  assert.equal(
    doesCachedReportMatchPreference(report, {
      mode: 'preset',
      presetId: preset.id,
      label: preset.city,
      latitude: preset.latitude,
      longitude: preset.longitude,
    }),
    true,
  );
  assert.equal(
    doesCachedReportMatchPreference(report, {
      mode: 'preset',
      presetId: NFA_WEATHER_PRESETS[1].id,
      label: NFA_WEATHER_PRESETS[1].city,
      latitude: NFA_WEATHER_PRESETS[1].latitude,
      longitude: NFA_WEATHER_PRESETS[1].longitude,
    }),
    false,
  );

  const fetchedMs = Date.parse(fetchedAt);
  assert.equal(isWeatherReportStale(report, fetchedMs + 2 * 60 * 1000), false);
  assert.equal(isWeatherReportStale(report, fetchedMs + 15 * 60 * 1000), true);
});

test('parseOpenMeteoPayload and mapWmoWeatherCode produce complete live WeatherReport', () => {
  assert.equal(mapWmoWeatherCode(51).conditionType, 'DRIZZLE');
  assert.equal(mapWmoWeatherCode(95).conditionText, 'Thunderstorm');

  const report = parseOpenMeteoPayload(
    {
      timezone: 'Asia/Manila',
      current: {
        time: '2026-12-14T08:30',
        temperature_2m: 27.1,
        relative_humidity_2m: 84,
        apparent_temperature: 31.9,
        is_day: 1,
        weather_code: 51,
        wind_speed_10m: 9.1,
        wind_direction_10m: 30,
      },
      hourly: {
        time: ['2026-12-14T08:00'],
        precipitation_probability: [42],
      },
      daily: {
        time: ['2026-12-14', '2026-12-15', '2026-12-16'],
        weather_code: [51, 2, 0],
        temperature_2m_max: [31.5, 32.0, 32.8],
        temperature_2m_min: [24.0, 23.8, 24.2],
        precipitation_probability_max: [65, 20, 10],
      },
    },
    { label: 'Tagum City', latitude: 7.47, longitude: 125.83 },
    '2026-12-14T00:35:00.000Z',
  );

  assert.equal(report.locationLabel, 'Tagum City');
  assert.equal(report.temperatureC, 27.1);
  assert.equal(report.feelsLikeC, 31.9);
  assert.equal(report.conditionText, 'Light drizzle');
  assert.equal(report.humidityPercent, 84);
  assert.equal(report.windKph, 9.1);
  assert.equal(report.windCardinal, 'NNE');
  assert.equal(report.rainChancePercent, 42);
  assert.equal(report.forecastDays.length, 3);
  assert.equal(report.forecastDays[0].dateKey, '2026-12-14');
  assert.equal(report.forecastDays[1].conditionText, 'Partly cloudy');
  assert.equal(report.forecastDays[2].maxTempC, 32.8);
});
