import { afterEach, describe, expect, it, vi } from 'vitest';
import { systemConfig } from '@/contracts/system';
import { detectFileType } from '@/server/modules/admin/media.service';
import { OpenStreetMapProvider } from '@/server/modules/places/places.providers';
import { parseForecast } from '@/server/modules/weather/open-meteo.client';
import { washRecommendationService } from '@/server/modules/weather/wash-advisor';
import { openMeteoPayload } from './helpers';

const rules = systemConfig.parse({}).wash;
const prefs = { startHour: 0, endHour: 24, rainThreshold: null };
const advise = (rain: (hour: number) => number) => washRecommendationService.evaluate(parseForecast(openMeteoPayload(rain)), rules, prefs);

afterEach(() => vi.unstubAllGlobals());

describe('wash advisor', () => {
  it.each([
    ['dry all week', () => 5, 'GOOD_TO_WASH'],
    ['dry for a day, then rain', (h: number) => (h > 28 && h < 60 ? 90 : 5), 'WASH_SOON'],
    ['rain now, dry later', (h: number) => (h < 40 ? 90 : 5), 'WAIT_FOR_BETTER_WEATHER'],
    ['rain throughout', () => 90, 'POSTPONE'],
  ])('%s', (_name, rain, verdict) => expect(advise(rain).verdict).toBe(verdict));

  it('refuses to judge without enough forecast data', () => {
    const forecast = parseForecast(openMeteoPayload());
    expect(washRecommendationService.evaluate({ ...forecast, hourly: forecast.hourly.slice(0, 10) }, rules, prefs).verdict).toBe('INSUFFICIENT_FORECAST_DATA');
  });
});

describe('places', () => {
  it('reports only facts present in the map data', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ elements: [
      { type: 'node', id: 2, lat: 31.6, lon: 74.36, tags: {} },
      { type: 'way', id: 1, center: { lat: 31.521, lon: 74.36 }, tags: { name: 'Shell', phone: '123' } },
    ] })));
    const found = await new OpenStreetMapProvider('https://overpass.test').search('petrol_station', { latitude: 31.52, longitude: 74.36 }, 5000);
    expect(found.map((p) => p.name)).toEqual(['Shell', 'Unnamed place']);
    expect(found[0]).toMatchObject({ phone: '123', rating: null, openNow: null, address: null });
  });
});

describe('uploads', () => {
  it('trusts file signatures, not names', () => {
    expect(detectFileType(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))?.mime).toBe('image/jpeg');
    expect(detectFileType(Buffer.from('<svg onload=alert(1)>'))).toBeUndefined();
  });
});
