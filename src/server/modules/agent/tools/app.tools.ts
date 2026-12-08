import { z } from 'zod';
import { PLACE_TYPES } from '@/contracts/enums';
import { none, resolveVehicle, vehicleIdArg } from './shared';
import { toolGroup, type ToolContext } from './tool';

const tool = toolGroup('app');
export const SCREENS = ['Home', 'Garage', 'AddVehicle', 'Weather', 'WashHistory', 'Maintenance', 'Reminders', 'Fuel', 'Expenses', 'Nearby', 'Trip', 'Notifications', 'Profile', 'Settings'] as const;

/** Client tools only emit a validated event; the app decides whether and how to act on it. */
function navigate(context: ToolContext, screen: string, params?: Record<string, string>) {
  context.actions.push({ type: 'navigate', screen, ...(params && { params }) });
  return Promise.resolve({ opened: screen });
}

const opener = (name: string, screen: (typeof SCREENS)[number]) =>
  tool({ name, description: `Open the ${screen} screen in the app.`, input: none, run: (c) => navigate(c, screen) });

export const appTools = [
  tool({ name: 'navigate_to_screen', description: 'Open an app screen.', input: z.object({ screen: z.enum(SCREENS) }), run: (c, a) => navigate(c, a.screen) }),
  tool({
    name: 'open_vehicle_details', description: 'Open the details screen of a vehicle.', input: z.object({ vehicleId: vehicleIdArg }),
    run: async (c, a) => navigate(c, 'VehicleDetails', { vehicleId: (await resolveVehicle(c, a.vehicleId)).id }),
  }),
  opener('open_weather_screen', 'Weather'),
  opener('open_maintenance_screen', 'Maintenance'),
  opener('open_expenses_screen', 'Expenses'),
  opener('open_garage_screen', 'Garage'),
  tool({ name: 'open_nearby_services', description: 'Open nearby services, optionally filtered.', input: z.object({ type: z.enum(PLACE_TYPES).optional() }), run: (c, a) => navigate(c, 'Nearby', a.type ? { type: a.type } : undefined) }),
  tool({
    name: 'show_action_confirmation', description: 'Show the user a short confirmation notice about something just completed.', input: z.object({ message: z.string().max(200) }),
    run: (c, a) => { c.actions.push({ type: 'confirm', summary: a.message }); return Promise.resolve({ shown: true }); },
  }),
];
