import { z } from 'zod';
import type { Coordinates } from '@/contracts/common';
import type { Forecast, GeoPlace } from '@/contracts/weather';
import { ProviderError, providerFetch } from '@/server/modules/providers/provider.errors';

export const PUBLIC_FORECAST_URL = 'https://api.open-meteo.com/v1/forecast';
const GEOCODING_URL = 'https://geocoding-api.open-meteo.com/v1/search';
export const ATTRIBUTION = 'Weather data by Open-Meteo.com (CC BY 4.0)';

const HOURLY = 'temperature_2m,relative_humidity_2m,precipitation_probability,precipitation,wind_speed_10m,weather_code';
const DAILY = 'temperature_2m_min,temperature_2m_max,precipitation_probability_max,precipitation_sum,wind_speed_10m_max,weather_code';

const series = z.array(z.number().nullable());
const payload = z.object({
  latitude: z.number(), longitude: z.number(), timezone: z.string(), utc_offset_seconds: z.number(),
  current: z.object({ time: z.number(), temperature_2m: z.number(), relative_humidity_2m: z.number(), precipitation: z.number(), wind_speed_10m: z.number(), weather_code: z.number() }),
  hourly: z.object({ time: z.array(z.number()), temperature_2m: series, relative_humidity_2m: series, precipitation_probability: series, precipitation: series, wind_speed_10m: series, weather_code: series }),
  daily: z.object({ time: z.array(z.number()), temperature_2m_min: series, temperature_2m_max: series, precipitation_probability_max: series, precipitation_sum: series, wind_speed_10m_max: series, weather_code: series }),
});

export function describeCode(code: number): string {
  if (code === 0) return 'Clear';
  if (code <= 2) return 'Partly cloudy';
  if (code === 3) return 'Overcast';
  if (code <= 48) return 'Fog';
  if (code <= 57) return 'Drizzle';
  if (code <= 67) return 'Rain';
  if (code <= 77) return 'Snow';
  if (code <= 82) return 'Rain showers';
  if (code <= 86) return 'Snow showers';
  return 'Thunderstorm';
}

/** Hourly timestamps are returned as UTC instants; daily entries as local calendar dates. */
export function parseForecast(json: unknown, now = Date.now()): Forecast {
  const parsed = payload.safeParse(json);
  if (!parsed.success) throw new ProviderError('transient', 'Open-Meteo returned an unexpected payload');
  const d = parsed.data;
  const at = (values: Array<number | null>, i: number) => values[i] ?? 0;
  const hourly = d.hourly.time.map((time, i) => ({
    time: new Date(time * 1000).toISOString(), temperature: at(d.hourly.temperature_2m, i), humidity: at(d.hourly.relative_humidity_2m, i),
    rainProbability: at(d.hourly.precipitation_probability, i), precipitation: at(d.hourly.precipitation, i),
    windSpeed: at(d.hourly.wind_speed_10m, i), weatherCode: at(d.hourly.weather_code, i),
  }));
  const daily = d.daily.time.map((time, i) => ({
    date: new Date((time + d.utc_offset_seconds) * 1000).toISOString().slice(0, 10), min: at(d.daily.temperature_2m_min, i), max: at(d.daily.temperature_2m_max, i),
    rainProbability: at(d.daily.precipitation_probability_max, i), precipitation: at(d.daily.precipitation_sum, i),
    windSpeed: at(d.daily.wind_speed_10m_max, i), weatherCode: at(d.daily.weather_code, i),
  }));
  const hourNow = hourly.find((h) => Date.parse(h.time) + 3_600_000 > now);
  const c = d.current;
  return {
    latitude: d.latitude, longitude: d.longitude, timezone: d.timezone, fetchedAt: new Date(now).toISOString(), stale: false, attribution: ATTRIBUTION,
    current: {
      time: new Date(c.time * 1000).toISOString(), temperature: c.temperature_2m, humidity: c.relative_humidity_2m, precipitation: c.precipitation,
      windSpeed: c.wind_speed_10m, weatherCode: c.weather_code, rainProbability: hourNow?.rainProbability ?? 0, condition: describeCode(c.weather_code),
    },
    hourly, daily,
  };
}

export class OpenMeteoClient {
  async forecast(at: Coordinates, timeoutMs: number, customer?: { endpoint: string; apiKey: string }): Promise<Forecast> {
    const url = new URL(customer?.endpoint || PUBLIC_FORECAST_URL);
    url.search = new URLSearchParams({
      latitude: String(at.latitude), longitude: String(at.longitude), hourly: HOURLY, daily: DAILY,
      current: 'temperature_2m,relative_humidity_2m,precipitation,wind_speed_10m,weather_code',
      forecast_days: '7', timezone: 'auto', timeformat: 'unixtime',
      ...(customer && { apikey: customer.apiKey }),
    }).toString();
    const response = await providerFetch(url.toString(), {}, timeoutMs, 'Open-Meteo');
    return parseForecast(await response.json());
  }

  async geocode(name: string, timeoutMs: number): Promise<GeoPlace[]> {
    const url = `${GEOCODING_URL}?${new URLSearchParams({ name, count: '8', language: 'en' })}`;
    const json = (await (await providerFetch(url, {}, timeoutMs, 'Open-Meteo geocoding')).json()) as { results?: Array<Record<string, unknown>> };
    return (json.results ?? []).map((r) => ({
      name: String(r.name), country: String(r.country ?? ''), admin: String(r.admin1 ?? ''), latitude: Number(r.latitude), longitude: Number(r.longitude),
    }));
  }
}
