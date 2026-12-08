import { z } from 'zod';
import { objectId, patchOf } from '@/contracts/common';
import { expenseInput, expenseReportQuery, fuelInput, maintenanceInput, recordQuery, reminderInput, reminderPatch, washInput } from '@/contracts/records';
import { route, type AnyRoute } from '@/server/core/http';
import { expenseReportService } from './expense-report.service';
import type { OwnedRecordService } from './owned-record.service';
import { expenseService, fuelService, maintenanceService, reminderService, washService } from './record.services';

const vehicleQuery = z.object({ vehicleId: objectId.optional() });

function crudRoutes<V extends { id: string }, I extends object>(path: string, service: OwnedRecordService<V, I>, input: z.ZodObject, patch: z.ZodType = patchOf(input)): AnyRoute[] {
  return [
    route({ method: 'GET', path, access: 'user', query: recordQuery, handler: ({ principal, query }) => service.list(principal.userId, query) }),
    route({ method: 'POST', path, access: 'user', body: input as z.ZodType, status: 201, handler: ({ principal, body }) => service.create(principal.userId, body as I) }),
    route({ method: 'GET', path: `${path}/:id`, access: 'user', handler: ({ principal, params }) => service.get(principal.userId, params.id!) }),
    route({ method: 'PATCH', path: `${path}/:id`, access: 'user', body: patch, handler: ({ principal, params, body }) => service.update(principal.userId, params.id!, body as Partial<I>) }),
    route({ method: 'DELETE', path: `${path}/:id`, access: 'user', handler: ({ principal, params }) => service.remove(principal.userId, params.id!) }),
  ];
}

export const recordRoutes: AnyRoute[] = [
  route({ method: 'GET', path: '/maintenance/due', access: 'user', query: vehicleQuery, handler: ({ principal, query }) => maintenanceService.due(principal.userId, query.vehicleId) }),
  ...crudRoutes('/maintenance', maintenanceService, maintenanceInput),
  route({ method: 'GET', path: '/fuel/efficiency', access: 'user', query: vehicleQuery, handler: ({ principal, query }) => fuelService.efficiency(principal.userId, query.vehicleId) }),
  ...crudRoutes('/fuel', fuelService, fuelInput),
  route({ method: 'GET', path: '/expenses/summary', access: 'user', query: expenseReportQuery, handler: ({ principal, query }) => expenseReportService.summary(principal.userId, query) }),
  ...crudRoutes('/expenses', expenseService, expenseInput),
  ...crudRoutes('/wash-history', washService, washInput),
  route({ method: 'GET', path: '/reminders/pending', access: 'user', query: vehicleQuery, handler: ({ principal, query }) => reminderService.pending(principal.userId, query.vehicleId) }),
  route({ method: 'POST', path: '/reminders/:id/complete', access: 'user', handler: ({ principal, params }) => reminderService.setStatus(principal.userId, params.id!, 'completed') }),
  route({ method: 'POST', path: '/reminders/:id/cancel', access: 'user', handler: ({ principal, params }) => reminderService.setStatus(principal.userId, params.id!, 'cancelled') }),
  ...crudRoutes('/reminders', reminderService, reminderInput, reminderPatch),
];
