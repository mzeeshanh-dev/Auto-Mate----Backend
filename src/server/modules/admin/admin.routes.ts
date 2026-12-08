import { credentialInput, credentialPatch, rangeQuery, userPatch, userQuery, voiceTestInput } from '@/contracts/admin';
import { pagination } from '@/contracts/common';
import { campaignInput } from '@/contracts/notifications';
import { badRequest } from '@/server/core/errors';
import { route, type AnyRoute } from '@/server/core/http';
import { audit, AuditLogs, ErrorLogs } from '@/server/core/telemetry';
import { Executions } from '@/server/modules/agent/agent.models';
import { toolRegistry } from '@/server/modules/agent/tools/registry';
import { groqGateway } from '@/server/modules/ai/ai.gateway';
import { Jobs, jobQueue } from '@/server/modules/jobs/job.queue';
import { schedulerService } from '@/server/modules/jobs/scheduler.service';
import { campaignService } from '@/server/modules/notifications/campaign.service';
import { ProviderUsage } from '@/server/modules/providers/credential.model';
import { configService } from '@/server/modules/system/config.service';
import { userService } from '@/server/modules/users/user.service';
import { voiceService } from '@/server/modules/voice/voice.service';
import { analyticsService } from './analytics.service';
import { catalogAdminRoutes } from './catalog-admin.routes';
import { credentialService } from './credential.service';
import { fileFrom, mediaService } from './media.service';
import { userAdminService } from './user-admin.service';

export const adminRoutes: AnyRoute[] = [
  route({ method: 'GET', path: '/admin/me', access: 'admin', handler: ({ principal }) => userService.get(principal.userId) }),
  route({ method: 'GET', path: '/admin/analytics/overview', access: 'admin', handler: () => analyticsService.overview() }),
  route({ method: 'GET', path: '/admin/analytics/timeseries', access: 'admin', query: rangeQuery, handler: ({ query }) => analyticsService.timeseries(query.days) }),
  route({ method: 'GET', path: '/admin/analytics/demographics', access: 'admin', handler: () => analyticsService.demographics() }),

  route({ method: 'GET', path: '/admin/users', access: 'admin', query: userQuery, handler: ({ query }) => userAdminService.list(query) }),
  route({ method: 'GET', path: '/admin/users/:id', access: 'admin', handler: ({ params }) => userAdminService.detail(params.id!) }),
  route({ method: 'PATCH', path: '/admin/users/:id', access: 'admin', body: userPatch, handler: ({ principal, params, body }) => userAdminService.update(principal, params.id!, body) }),

  route({ method: 'GET', path: '/admin/providers', access: 'admin', handler: () => credentialService.list() }),
  route({ method: 'POST', path: '/admin/providers', access: 'admin', body: credentialInput, status: 201, handler: ({ principal, body }) => credentialService.create(principal.userId, body) }),
  route({ method: 'PATCH', path: '/admin/providers/:id', access: 'admin', body: credentialPatch, handler: ({ principal, params, body }) => credentialService.update(principal.userId, params.id!, body) }),
  route({ method: 'DELETE', path: '/admin/providers/:id', access: 'admin', handler: ({ principal, params }) => credentialService.remove(principal.userId, params.id!) }),
  route({ method: 'POST', path: '/admin/providers/:id/test', access: 'admin', limit: { max: 20, windowSeconds: 300 }, handler: ({ principal, params }) => credentialService.test(principal.userId, params.id!) }),

  route({ method: 'GET', path: '/admin/models', access: 'admin', handler: () => groqGateway.catalog() }),
  route({ method: 'POST', path: '/admin/models/refresh', access: 'admin', handler: () => groqGateway.refreshModels() }),

  route({ method: 'GET', path: '/admin/config', access: 'admin', handler: () => configService.get() }),
  route({
    method: 'PATCH', path: '/admin/config', access: 'admin',
    handler: async ({ principal, request }) => {
      // Validated as a whole after merging, inside ConfigService.
      const patch: unknown = await request.json().catch(() => null);
      if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw badRequest('Send a settings object');
      return configService.update(principal.userId, patch as Record<string, unknown>);
    },
  }),

  route({
    method: 'GET', path: '/admin/tools', access: 'admin',
    handler: async () => {
      const [stats, { ai }] = await Promise.all([analyticsService.toolStats(), configService.get()]);
      return toolRegistry.all().map((t) => {
        const s = stats.find((row) => row._id === t.name);
        return { name: t.name, description: t.description, group: t.group, effect: t.effect, enabled: !ai.disabledTools.includes(t.name), count: s?.count ?? 0, failures: s?.failures ?? 0, averageMs: Math.round(s?.averageMs ?? 0) };
      });
    },
  }),

  route({
    method: 'GET', path: '/admin/logs/executions', access: 'admin', query: pagination,
    // Metadata only: message text and tool arguments stay private.
    handler: ({ query }) => Executions.find().sort({ createdAt: -1 }).skip((query.page - 1) * query.limit).limit(query.limit).select('-reply'),
  }),
  route({ method: 'GET', path: '/admin/logs/errors', access: 'admin', query: pagination, handler: ({ query }) => ErrorLogs.find().sort({ createdAt: -1 }).skip((query.page - 1) * query.limit).limit(query.limit) }),
  route({ method: 'GET', path: '/admin/logs/audit', access: 'admin', query: pagination, handler: ({ query }) => AuditLogs.find().sort({ createdAt: -1 }).skip((query.page - 1) * query.limit).limit(query.limit) }),
  route({ method: 'GET', path: '/admin/logs/providers', access: 'admin', query: pagination, handler: ({ query }) => ProviderUsage.find().sort({ createdAt: -1 }).skip((query.page - 1) * query.limit).limit(query.limit) }),

  route({ method: 'GET', path: '/admin/jobs', access: 'admin', handler: () => Jobs.find().sort({ createdAt: -1 }).limit(100) }),
  route({ method: 'POST', path: '/admin/jobs/run', access: 'admin', handler: async ({ principal }) => { await audit(principal.userId, 'jobs.run'); return schedulerService.tick(); } }),
  route({ method: 'POST', path: '/admin/jobs/:id/retry', access: 'admin', handler: ({ params }) => jobQueue.retry(params.id!) }),

  route({ method: 'GET', path: '/admin/campaigns', access: 'admin', handler: () => campaignService.list() }),
  route({ method: 'POST', path: '/admin/campaigns', access: 'admin', body: campaignInput, status: 201, handler: ({ principal, body }) => campaignService.create(principal.userId, body) }),
  route({ method: 'POST', path: '/admin/campaigns/:id/cancel', access: 'admin', handler: ({ principal, params }) => campaignService.cancel(principal.userId, params.id!) }),

  route({ method: 'GET', path: '/admin/voices', access: 'admin', handler: () => voiceService.voices() }),
  route({ method: 'POST', path: '/admin/voices/test', access: 'admin', body: voiceTestInput, limit: { max: 10, windowSeconds: 300 }, handler: ({ body }) => voiceService.test(body.language, body.gender) }),

  route({ method: 'GET', path: '/admin/media', access: 'admin', handler: () => mediaService.list() }),
  route({ method: 'POST', path: '/admin/media', access: 'admin', status: 201, handler: async ({ principal, request }) => mediaService.upload(principal.userId, await fileFrom(request), 'catalog') }),
  route({ method: 'POST', path: '/uploads/vehicle-photo', access: 'user', status: 201, limit: { max: 20, windowSeconds: 3600 }, handler: async ({ principal, request }) => mediaService.upload(principal.userId, await fileFrom(request), 'vehicles') }),

  ...catalogAdminRoutes,
];
