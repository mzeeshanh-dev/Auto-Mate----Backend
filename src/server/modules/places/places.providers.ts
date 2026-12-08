import type { Coordinates } from '@/contracts/common';
import type { PlaceType } from '@/contracts/enums';
import type { Place } from '@/contracts/places';
import { ProviderError, providerFetch } from '@/server/modules/providers/provider.errors';

export interface PlacesProvider {
  readonly name: string;
  readonly attribution: string;
  search(type: PlaceType, at: Coordinates, radius: number): Promise<Place[]>;
  details(id: string): Promise<Place | null>;
}

const TIMEOUT_MS = 12_000;
const RETRY_DELAY_MS = 2000;

export function distanceKm(a: Coordinates, b: Coordinates): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const h = Math.sin(rad(b.latitude - a.latitude) / 2) ** 2 + Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(rad(b.longitude - a.longitude) / 2) ** 2;
  return Math.round(2 * 6371 * Math.asin(Math.sqrt(h)) * 100) / 100;
}

const OSM_TAGS: Record<PlaceType, string[]> = {
  car_wash: ['["amenity"="car_wash"]'],
  mechanic: ['["shop"="car_repair"]', '["shop"="motorcycle_repair"]'],
  petrol_station: ['["amenity"="fuel"]'],
  tyre_shop: ['["shop"="tyres"]'],
};

interface OsmElement { type: string; id: number; lat?: number; lon?: number; center?: { lat: number; lon: number }; tags?: Record<string, string> }

export class OpenStreetMapProvider implements PlacesProvider {
  readonly name = 'openstreetmap';
  readonly attribution = '© OpenStreetMap contributors';
  constructor(private readonly endpoint: string) {}

  async search(type: PlaceType, at: Coordinates, radius: number): Promise<Place[]> {
    const filters = OSM_TAGS[type].map((tag) => `nwr${tag}(around:${radius},${at.latitude},${at.longitude});`).join('');
    const elements = await this.query(`[out:json][timeout:10];(${filters});out center 40;`);
    return elements.flatMap((e) => this.present(e, type, at)).sort((a, b) => a.distanceKm - b.distanceKm);
  }

  async details(id: string): Promise<Place | null> {
    const match = /^osm:(node|way|relation):(\d+):(\w+)$/.exec(id);
    if (!match) return null;
    const [element] = await this.query(`[out:json][timeout:10];${match[1]}(${match[2]});out center;`);
    if (!element) return null;
    const lat = element.lat ?? element.center!.lat, lon = element.lon ?? element.center!.lon;
    return this.present(element, match[3] as PlaceType, { latitude: lat, longitude: lon })[0] ?? null;
  }

  private async query(ql: string): Promise<OsmElement[]> {
    const send = () => providerFetch(
      this.endpoint,
      { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', 'user-agent': 'AutoMate/1.0' }, body: new URLSearchParams({ data: ql }) },
      TIMEOUT_MS, 'Overpass',
    );
    // The public server is often briefly at capacity; it asks clients to back off and retry.
    const response = await send().catch(async (error: unknown) => {
      if (!(error instanceof ProviderError) || error.kind === 'client' || error.kind === 'auth') throw error;
      await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
      return send();
    });
    return ((await response.json()) as { elements?: OsmElement[] }).elements ?? [];
  }

  /** Only facts present in the map data are returned; nothing is filled in. */
  private present(e: OsmElement, type: PlaceType, origin: Coordinates): Place[] {
    const latitude = e.lat ?? e.center?.lat, longitude = e.lon ?? e.center?.lon;
    if (latitude === undefined || longitude === undefined) return [];
    const tags = e.tags ?? {};
    const address = [tags['addr:housenumber'], tags['addr:street'], tags['addr:city']].filter(Boolean).join(' ');
    return [{
      id: `osm:${e.type}:${e.id}:${type}`, name: tags.name ?? tags.brand ?? 'Unnamed place', type, latitude, longitude,
      distanceKm: distanceKm(origin, { latitude, longitude }), address: address || null,
      phone: tags.phone ?? tags['contact:phone'] ?? null, openingHours: tags.opening_hours ?? null, rating: null, openNow: null,
    }];
  }
}

const GOOGLE_TYPES: Record<PlaceType, string> = { car_wash: 'car wash', mechanic: 'car or motorcycle mechanic', petrol_station: 'petrol station', tyre_shop: 'tyre shop' };
const GOOGLE_FIELDS = ['id', 'displayName', 'location', 'formattedAddress', 'nationalPhoneNumber', 'rating', 'currentOpeningHours'];

interface GooglePlace {
  id: string; displayName?: { text: string }; location: { latitude: number; longitude: number }; formattedAddress?: string;
  nationalPhoneNumber?: string; rating?: number; currentOpeningHours?: { openNow?: boolean; weekdayDescriptions?: string[] };
}

export class GooglePlacesProvider implements PlacesProvider {
  readonly name = 'google';
  readonly attribution = 'Powered by Google';
  constructor(private readonly apiKey: string) {}

  async search(type: PlaceType, at: Coordinates, radius: number): Promise<Place[]> {
    const response = await providerFetch('https://places.googleapis.com/v1/places:searchText', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': this.apiKey, 'x-goog-fieldmask': GOOGLE_FIELDS.map((f) => `places.${f}`).join(',') },
      body: JSON.stringify({ textQuery: GOOGLE_TYPES[type], maxResultCount: 20, locationBias: { circle: { center: at, radius } } }),
    }, TIMEOUT_MS, 'Google Places');
    const places = ((await response.json()) as { places?: GooglePlace[] }).places ?? [];
    return places.map((p) => this.present(p, type, at)).sort((a, b) => a.distanceKm - b.distanceKm);
  }

  async details(id: string): Promise<Place | null> {
    const match = /^google:([\w-]+):(\w+)$/.exec(id);
    if (!match) return null;
    const response = await providerFetch(`https://places.googleapis.com/v1/places/${match[1]}`, {
      headers: { 'x-goog-api-key': this.apiKey, 'x-goog-fieldmask': GOOGLE_FIELDS.join(',') },
    }, TIMEOUT_MS, 'Google Places');
    const place = (await response.json()) as GooglePlace;
    return this.present(place, match[2] as PlaceType, place.location);
  }

  private present(p: GooglePlace, type: PlaceType, origin: Coordinates): Place {
    return {
      id: `google:${p.id}:${type}`, name: p.displayName?.text ?? 'Unnamed place', type, latitude: p.location.latitude, longitude: p.location.longitude,
      distanceKm: distanceKm(origin, p.location), address: p.formattedAddress ?? null, phone: p.nationalPhoneNumber ?? null,
      openingHours: p.currentOpeningHours?.weekdayDescriptions?.join('; ') ?? null, rating: p.rating ?? null, openNow: p.currentOpeningHours?.openNow ?? null,
    };
  }
}
