import { z } from 'zod';
import { objectId, patchOf } from './common';
import { FUEL_TYPES, VEHICLE_TYPES } from './enums';

const name = z.string().trim().min(1).max(80);
const url = z.url().max(500).refine((u) => u.startsWith('https://'), 'Must be an https URL');
const year = z.number().int().min(1950).max(2035);

export const makeInput = z.object({ name, types: z.array(z.enum(VEHICLE_TYPES)).min(1), logoUrl: url.optional(), published: z.boolean().default(false) });
export const modelInput = z.object({ makeId: objectId, name, type: z.enum(VEHICLE_TYPES), published: z.boolean().default(false) });
const variantFields = z.object({
  modelId: objectId,
  name,
  yearFrom: year,
  yearTo: year.nullable().default(null),
  fuelType: z.enum(FUEL_TYPES),
  engine: z.string().max(80).default(''),
  transmission: z.string().max(40).default(''),
  specifications: z.record(z.string().max(40), z.string().max(120)).default({}),
  imageUrl: url.nullable().default(null),
  gallery: z.array(url).max(20).default([]),
  model3dUrl: url.nullable().default(null),
  published: z.boolean().default(false),
});
export const variantInput = variantFields.refine((v) => v.yearTo === null || v.yearTo >= v.yearFrom, { message: 'End year is before start year', path: ['yearTo'] });
export const variantPatch = patchOf(variantFields);

const garageFields = z.object({
  variantId: objectId.nullable().optional(),
  type: z.enum(VEHICLE_TYPES),
  make: name,
  model: name,
  variant: z.string().trim().max(80).default(''),
  year,
  fuelType: z.enum(FUEL_TYPES),
  nickname: z.string().trim().max(40).default(''),
  registration: z.string().trim().max(20).default(''),
  odometer: z.number().min(0).max(10_000_000).default(0),
  photoUrl: url.nullable().default(null),
  inspectionNotes: z.string().max(500).default(''),
});
/** With a catalogue variant, the server fills make, model, type and fuel from the catalogue. */
export const vehicleInput = garageFields.partial({ type: true, make: true, model: true, fuelType: true }).refine(
  (v) => v.variantId || (v.type && v.make && v.model && v.fuelType),
  { message: 'Choose a catalogue variant, or provide type, make, model and fuel type' },
);
export const vehiclePatch = patchOf(garageFields.omit({ variantId: true }));

export type VehicleInput = z.infer<typeof vehicleInput>;
export type VehiclePatch = z.infer<typeof vehiclePatch>;

export interface Vehicle {
  id: string; variantId: string | null; type: (typeof VEHICLE_TYPES)[number]; make: string; model: string; variant: string;
  year: number; fuelType: string; nickname: string; registration: string; odometer: number; photoUrl: string | null;
  inspectionNotes: string; label: string; isActive: boolean;
}
export interface CatalogVariant {
  id: string; make: string; model: string; type: (typeof VEHICLE_TYPES)[number]; name: string; yearFrom: number; yearTo: number | null;
  fuelType: string; engine: string; transmission: string; specifications: Record<string, string>; imageUrl: string | null; gallery: string[]; model3dUrl: string | null;
}
