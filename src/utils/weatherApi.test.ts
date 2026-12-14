import assert from 'node:assert/strict';
import test from 'node:test';
import {
  NFA_WEATHER_PRESETS,
  doesCachedReportMatchPreference,
  isQuotaExceededApiError,
  isWeatherReportStale,
  parseCurrentConditionsPayload,
  parseDailyForecastPayload,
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
