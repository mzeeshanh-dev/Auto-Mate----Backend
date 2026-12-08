import { z } from 'zod';
import { objectId } from '@/contracts/common';
import { VEHICLE_TYPES } from '@/contracts/enums';
import { vehicleInput, vehiclePatch } from '@/contracts/vehicles';
import { route, type AnyRoute } from '@/server/core/http';
import { catalogService } from '@/server/modules/catalog/catalog.service';
import { vehicleService } from './vehicle.service';

const catalogQuery = z.object({ search: z.string().max(80).optional(), type: z.enum(VEHICLE_TYPES).optional(), makeId: objectId.optional(), modelId: objectId.optional() });
const typeQuery = z.object({ type: z.enum(VEHICLE_TYPES).optional() });

export const vehicleRoutes: AnyRoute[] = [
  route({ method: 'GET', path: '/vehicle-catalog/makes', access: 'user', query: typeQuery, handler: ({ query }) => catalogService.listMakes(query.type) }),
  route({ method: 'GET', path: '/vehicle-catalog/makes/:id/models', access: 'user', handler: ({ params }) => catalogService.listModels(params.id!) }),
  route({ method: 'GET', path: '/vehicle-catalog/variants', access: 'user', query: catalogQuery, handler: ({ query }) => catalogService.search(query) }),
  route({ method: 'GET', path: '/vehicle-catalog/variants/:id', access: 'user', handler: ({ params }) => catalogService.getVariant(params.id!) }),

  route({ method: 'GET', path: '/vehicles', access: 'user', handler: ({ principal }) => vehicleService.list(principal.userId) }),
  route({ method: 'POST', path: '/vehicles', access: 'user', body: vehicleInput, status: 201, handler: ({ principal, body }) => vehicleService.create(principal.userId, body) }),
  route({ method: 'GET', path: '/vehicles/:id', access: 'user', handler: ({ principal, params }) => vehicleService.require(principal.userId, params.id!) }),
  route({ method: 'PATCH', path: '/vehicles/:id', access: 'user', body: vehiclePatch, handler: ({ principal, params, body }) => vehicleService.update(principal.userId, params.id!, body) }),
  route({ method: 'DELETE', path: '/vehicles/:id', access: 'user', handler: ({ principal, params }) => vehicleService.remove(principal.userId, params.id!) }),
  route({ method: 'POST', path: '/vehicles/:id/activate', access: 'user', handler: ({ principal, params }) => vehicleService.setActive(principal.userId, params.id!) }),
];
