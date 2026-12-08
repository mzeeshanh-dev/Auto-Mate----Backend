import type { Coordinates } from '@/contracts/common';
import type { PlaceType } from '@/contracts/enums';
import type { Place, PlacesResult } from '@/contracts/places';
import { env } from '@/server/core/env';
import { forbidden, notFound, unavailable } from '@/server/core/errors';
import { defineModel, mixed } from '@/server/core/model';
import { ProviderError } from '@/server/modules/providers/provider.errors';
import { configService } from '@/server/modules/system/config.service';
import { GooglePlacesProvider, OpenStreetMapProvider, type PlacesProvider } from './places.providers';

const CACHE_HOURS = 12;
const Searches = defineModel<{ key: string; result: PlacesResult; expiresAt: Date }>(
  'PlaceSearch',
  { key: { type: String, required: true, unique: true }, result: mixed, expiresAt: Date },
  [[{ expiresAt: 1 }, { expireAfterSeconds: 0 }]],
);

export class PlacesService {
  constructor(private readonly factory: () => PlacesProvider = () => {
    const { GOOGLE_PLACES_API_KEY: key, OVERPASS_URL: url } = env();
    return key ? new GooglePlacesProvider(key) : new OpenStreetMapProvider(url);
  }) {}

  async search(type: PlaceType, at: Coordinates, radius = 5000): Promise<PlacesResult> {
    await this.assertEnabled();
    const provider = this.factory();
    const key = [provider.name, type, at.latitude.toFixed(3), at.longitude.toFixed(3), radius].join(':');
    const cached = await Searches.findOne({ key, expiresAt: { $gt: new Date() } }).lean();
    if (cached) return cached.result;
    const items = await this.guard(() => provider.search(type, at, radius));
    const result = { provider: provider.name, attribution: provider.attribution, items };
    await Searches.updateOne({ key }, { result, expiresAt: new Date(Date.now() + CACHE_HOURS * 3_600_000) }, { upsert: true });
    return result;
  }

  async details(id: string): Promise<Place> {
    await this.assertEnabled();
    const place = await this.guard(() => this.factory().details(id));
    if (!place) throw notFound('Place');
    return place;
  }

  private async assertEnabled(): Promise<void> {
    if (!(await configService.get()).features.places) throw forbidden('Nearby services are currently disabled');
  }

  private async guard<T>(run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (error) {
      if (error instanceof ProviderError) throw unavailable('PLACES_UNAVAILABLE', 'The places service is unavailable right now');
      throw error;
    }
  }
}

export const placesService = new PlacesService();
