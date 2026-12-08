import { pagination } from '@/contracts/common';
import { deviceTokenInput } from '@/contracts/notifications';
import { route, type AnyRoute } from '@/server/core/http';
import { schedulerService } from '@/server/modules/jobs/scheduler.service';
import { notificationService } from './notification.service';

export const notificationRoutes: AnyRoute[] = [
  route({ method: 'GET', path: '/notifications', access: 'user', query: pagination, handler: ({ principal, query }) => notificationService.list(principal.userId, query) }),
  route({ method: 'POST', path: '/notifications/read-all', access: 'user', handler: ({ principal }) => notificationService.markRead(principal.userId) }),
  route({ method: 'POST', path: '/notifications/:id/read', access: 'user', handler: ({ principal, params }) => notificationService.markRead(principal.userId, params.id) }),
  route({ method: 'POST', path: '/device-tokens', access: 'user', body: deviceTokenInput, handler: ({ principal, body }) => notificationService.registerDevice(principal.userId, body.token, body.platform) }),
  route({ method: 'POST', path: '/device-tokens/remove', access: 'user', body: deviceTokenInput, handler: ({ principal, body }) => notificationService.unregisterDevice(principal.userId, body.token) }),
  route({ method: 'GET', path: '/cron/tick', access: 'cron', handler: () => schedulerService.tick() }),
];
