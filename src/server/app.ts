/** Composition root: the only place that knows every module. */
import { z } from 'zod';
import { forbidden } from './core/errors';
import { Router, route, type AnyRoute } from './core/http';
import { adminRoutes } from './modules/admin/admin.routes';
import { agentRoutes } from './modules/agent/agent.routes';
import { authRoutes } from './modules/auth/auth.routes';
import { notificationRoutes } from './modules/notifications/notification.routes';
import { placesRoutes } from './modules/places/places.routes';
import { recordRoutes } from './modules/records/record.routes';
import { configService } from './modules/system/config.service';
import { userService } from './modules/users/user.service';
import { vehicleRoutes } from './modules/vehicles/vehicle.routes';
import { weatherRoutes } from './modules/weather/weather.routes';

const systemRoutes: AnyRoute[] = [
  route({ method: 'GET', path: '/health', access: 'public', handler: () => Promise.resolve({ status: 'ok', time: new Date().toISOString() }) }),
  route({ method: 'GET', path: '/config/public', access: 'public', handler: async () => ({ features: (await configService.get()).features }) }),
  route({ method: 'GET', path: '/openapi.json', access: 'admin', handler: () => Promise.resolve(openApi()) }),
];

/** Registration can be switched off from the admin panel. */
const guarded = authRoutes.map((definition) =>
  definition.path !== '/auth/register' ? definition : {
    ...definition,
    handler: async (ctx: Parameters<AnyRoute['handler']>[0]) => {
      if (!(await configService.get()).features.registration) throw forbidden('New registrations are currently closed');
      return definition.handler(ctx);
    },
  },
);

export const router = new Router(
  [...systemRoutes, ...guarded, ...vehicleRoutes, ...recordRoutes, ...weatherRoutes, ...placesRoutes, ...agentRoutes, ...notificationRoutes, ...adminRoutes],
  userService.resolvePrincipal,
);

function openApi() {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const r of router.list()) {
    const path = r.path.replace(/:(\w+)/g, '{$1}');
    const parameters = [...r.path.matchAll(/:(\w+)/g)].map((m) => ({ name: m[1], in: 'path', required: true, schema: { type: 'string' } }));
    (paths[path] ??= {})[r.method.toLowerCase()] = {
      tags: [r.path.split('/')[1]], parameters, security: r.access === 'public' ? [] : [{ bearer: [] }],
      description: `Access: ${r.access}`,
      ...(r.body && { requestBody: { content: { 'application/json': { schema: jsonSchema(r.body) } } } }),
      responses: { [r.status ?? 200]: { description: 'Success envelope' } },
    };
  }
  return { openapi: '3.1.0', info: { title: 'AutoMate AI API', version: '1.0.0' }, servers: [{ url: '/api/v1' }], components: { securitySchemes: { bearer: { type: 'http', scheme: 'bearer' } } }, paths };
}

function jsonSchema(schema: NonNullable<AnyRoute['body']>) {
  try {
    return z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' });
  } catch {
    return { type: 'object' };
  }
}
