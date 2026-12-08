import { z } from 'zod';
import { vehicleService } from '@/server/modules/vehicles/vehicle.service';
import type { ToolContext } from './tool';

export const none = z.object({});
export const vehicleIdArg = z.string().optional().describe('Vehicle id from get_user_vehicles. Omit to use the selected or active vehicle.');
export const forVehicle = z.object({ vehicleId: vehicleIdArg });
export const dateArg = z.string().describe('Date as YYYY-MM-DD, resolved from the current date in the system message');

export const resolveVehicle = (ctx: ToolContext, vehicleId?: string) => vehicleService.resolve(ctx.userId, vehicleId || ctx.vehicleId);

export function today(timezone: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: timezone }).format(new Date());
}
