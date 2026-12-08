import { z } from 'zod';
import { coordinates, isoDate, objectId } from './common';
import { PLACE_TYPES, type PlaceType } from './enums';

export const placesQuery = z.object({
  type: z.enum(PLACE_TYPES),
  latitude: coordinates.shape.latitude.optional(),
  longitude: coordinates.shape.longitude.optional(),
  radius: z.coerce.number().int().min(500).max(20_000).default(5000),
});
export const tripInput = z.object({
  origin: z.string().trim().min(2).max(80),
  destination: z.string().trim().min(2).max(80),
  vehicleId: objectId.optional(),
  departureDate: isoDate.optional(),
});
export type TripInput = z.infer<typeof tripInput>;

export interface Place {
  id: string; name: string; type: PlaceType; latitude: number; longitude: number; distanceKm: number;
  address: string | null; phone: string | null; openingHours: string | null; rating: number | null; openNow: boolean | null;
}
export interface PlacesResult { provider: string; attribution: string; items: Place[] }
export interface TripReport {
  origin: string; destination: string; directDistanceKm: number; vehicle: string;
  weather: { date: string; origin: string; destination: string; midpoint: string; warnings: string[] };
  maintenance: string[]; inspectionNotes: string; fuel: string; checklist: string[]; limitations: string[];
}
