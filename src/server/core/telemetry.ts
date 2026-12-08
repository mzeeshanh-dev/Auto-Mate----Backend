import { defineModel, mixed, ttlDays } from './model';

export interface ErrorLogDoc { requestId: string; path: string; code: string; message: string; createdAt: Date }
export const ErrorLogs = defineModel<ErrorLogDoc>('ErrorLog', { requestId: String, path: String, code: String, message: String }, [ttlDays(30)]);

export interface ActivityDoc { userId?: string; type: string; meta?: Record<string, unknown>; createdAt: Date }
export const Activities = defineModel<ActivityDoc>(
  'ActivityEvent',
  { userId: { type: String, index: true }, type: { type: String, required: true }, meta: mixed },
  [[{ type: 1, createdAt: -1 }], ttlDays(180)],
);

export interface AuditDoc { actorId: string; action: string; target?: string; changes?: Record<string, unknown>; createdAt: Date }
export const AuditLogs = defineModel<AuditDoc>(
  'AuditLog',
  { actorId: { type: String, required: true }, action: { type: String, required: true }, target: String, changes: mixed },
  [[{ createdAt: -1 }]],
);

export async function recordError(requestId: string, path: string, code: string, message: string): Promise<void> {
  await ErrorLogs.create({ requestId, path, code, message: message.slice(0, 500) });
}
export async function track(userId: string, type: string, meta?: Record<string, unknown>): Promise<void> {
  await Activities.create({ userId, type, meta });
}
export async function audit(actorId: string, action: string, target?: string, changes?: Record<string, unknown>): Promise<void> {
  await AuditLogs.create({ actorId, action, target, changes });
}
