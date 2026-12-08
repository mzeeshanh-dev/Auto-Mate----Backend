import { z } from 'zod';
import { FUEL_TYPES, VEHICLE_TYPES } from '@/contracts/enums';
import { vehicleInput, vehiclePatch, type VehiclePatch } from '@/contracts/vehicles';
import { catalogService } from '@/server/modules/catalog/catalog.service';
import { vehicleService } from '@/server/modules/vehicles/vehicle.service';
import { forVehicle, none, resolveVehicle, vehicleIdArg } from './shared';
import { toolGroup } from './tool';

const tool = toolGroup('vehicles');
const requiredId = z.string().describe('Vehicle id from get_user_vehicles');

export const vehicleTools = [
  tool({ name: 'get_user_vehicles', description: "List the user's registered vehicles with ids and which one is active.", input: none, run: (c) => vehicleService.list(c.userId) }),
  tool({ name: 'get_vehicle_details', description: 'Saved details of one vehicle, including odometer and registration.', input: forVehicle, run: (c, a) => resolveVehicle(c, a.vehicleId) }),
  tool({
    name: 'add_vehicle', effect: 'write',
    description: 'Register a new vehicle. Prefer a variantId from search_vehicle_catalog; otherwise give type, make, model and fuelType. Ask for the year if unknown.',
    input: z.object({
      variantId: z.string().optional(), type: z.enum(VEHICLE_TYPES).optional(), make: z.string().optional(), model: z.string().optional(),
      fuelType: z.enum(FUEL_TYPES).optional(), year: z.number().int(), nickname: z.string().optional(), registration: z.string().optional(), odometer: z.number().optional(),
    }),
    run: (c, a) => vehicleService.create(c.userId, vehicleInput.parse(a)),
  }),
  tool({
    name: 'update_vehicle', effect: 'write', description: 'Change saved details of a vehicle such as odometer, nickname or registration.',
    input: z.object({ vehicleId: vehicleIdArg, odometer: z.number().optional(), nickname: z.string().optional(), registration: z.string().optional(), inspectionNotes: z.string().optional() }),
    run: async (c, { vehicleId, ...changes }) => {
      const patch: VehiclePatch = vehiclePatch.parse(changes);
      return vehicleService.update(c.userId, (await resolveVehicle(c, vehicleId)).id, patch);
    },
  }),
  tool({
    name: 'remove_vehicle', effect: 'destructive', description: 'Delete a vehicle and all of its records.',
    input: z.object({ vehicleId: requiredId, label: z.string().describe('Vehicle name, shown to the user for confirmation') }),
    confirmation: (a) => `Delete ${a.label} and all of its history? This cannot be undone.`,
    run: async (c, a) => { await vehicleService.remove(c.userId, a.vehicleId); return { removed: true }; },
  }),
  tool({ name: 'set_active_vehicle', effect: 'write', description: 'Select which vehicle is active.', input: z.object({ vehicleId: requiredId }), run: (c, a) => vehicleService.setActive(c.userId, a.vehicleId) }),
  tool({
    name: 'search_vehicle_catalog', description: 'Search the published catalogue of makes, models and variants that can be added to the garage.',
    input: z.object({ search: z.string().optional(), type: z.enum(VEHICLE_TYPES).optional() }),
    run: (_c, a) => catalogService.search({ ...a, limit: 10 }),
  }),
  tool({ name: 'get_vehicle_specifications', description: 'Engine, transmission and specifications of a catalogue variant, or of a garage vehicle linked to one.', input: z.object({ variantId: z.string().optional(), vehicleId: vehicleIdArg }),
    run: async (c, a) => {
      const variantId = a.variantId ?? (await resolveVehicle(c, a.vehicleId)).variantId;
      return variantId ? catalogService.getVariant(variantId) : { available: false, reason: 'This vehicle was entered manually, so there are no catalogue specifications.' };
    },
  }),
];
