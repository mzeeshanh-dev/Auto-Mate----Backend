import type { Model, PipelineStage } from 'mongoose';
import type { Demographics, Overview, Slice, Timeseries } from '@/contracts/admin';
import { Activities, ErrorLogs } from '@/server/core/telemetry';
import { Executions, ToolExecutions } from '@/server/modules/agent/agent.models';
import { Notifications } from '@/server/modules/notifications/notification.service';
import { Credentials, ProviderUsage } from '@/server/modules/providers/credential.model';
import { Users } from '@/server/modules/users/user.model';
import { UserVehicles } from '@/server/modules/vehicles/vehicle.service';

const DAY = 86_400_000;
const since = (days: number) => new Date(Date.now() - days * DAY);
const dayOf = { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } };

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyModel = Model<any>;

async function slices(model: AnyModel, group: unknown, match: Record<string, unknown> = {}, limit = 15): Promise<Slice[]> {
  const rows = await model.aggregate<{ _id: unknown; value: number }>([
    { $match: match }, { $group: { _id: group as string, value: { $sum: 1 } } }, { $sort: { value: -1 } }, { $limit: limit },
  ] as PipelineStage[]);
  return rows.map((r) => ({ label: String(r._id ?? 'unknown'), value: r.value }));
}

export class AnalyticsService {
  async overview(): Promise<Overview> {
    const day = { createdAt: { $gte: since(1) } };
    const [users, activeDay, activeMonth, vehicles, aiSuccess, aiFailed, tools, weatherCalls, notifications, tokenRows] = await Promise.all([
      Users.countDocuments(), Users.countDocuments({ lastActiveAt: { $gte: since(1) } }), Users.countDocuments({ lastActiveAt: { $gte: since(30) } }),
      UserVehicles.countDocuments(), Executions.countDocuments({ status: 'completed' }), Executions.countDocuments({ status: 'failed' }),
      ToolExecutions.countDocuments(), ProviderUsage.countDocuments({ kind: 'openmeteo', ...day }), Notifications.countDocuments(),
      Executions.aggregate<{ total: number }>([{ $match: day }, { $group: { _id: null, total: { $sum: '$tokens' } } }]),
    ]);
    const voiceUsage = await Activities.countDocuments({ type: 'assistant.message' });
    const [vehiclesByType, topTools, credentials, errors] = await Promise.all([
      slices(UserVehicles, '$type'), slices(ToolExecutions, '$tool', {}, 8),
      Credentials.find().select('kind health active'), ErrorLogs.find().sort({ createdAt: -1 }).limit(8),
    ]);
    const kinds = [...new Set(credentials.map((c) => c.kind))];
    return {
      totals: {
        users, activeToday: activeDay, activeThisMonth: activeMonth, vehicles, agentSuccess: aiSuccess, agentFailed: aiFailed,
        assistantMessages: voiceUsage, toolExecutions: tools, tokensToday: tokenRows[0]?.total ?? 0, weatherCallsToday: weatherCalls, notifications,
      },
      vehiclesByType, topTools,
      providers: kinds.map((kind) => {
        const list = credentials.filter((c) => c.kind === kind);
        return { kind, total: list.length, healthy: list.filter((c) => c.active && c.health === 'healthy').length };
      }),
      recentErrors: errors.map((e) => ({ path: e.path, code: e.code, message: e.message, at: e.createdAt.toISOString() })),
    };
  }

  async timeseries(days: number): Promise<Timeseries> {
    const labels = Array.from({ length: days }, (_, i) => new Date(Date.now() - (days - 1 - i) * DAY).toISOString().slice(0, 10));
    const match = { createdAt: { $gte: new Date(`${labels[0]}T00:00:00Z`) } };
    const daily = async (model: AnyModel, extra: Record<string, unknown> = {}, sum: unknown = 1) => {
      const rows = await model.aggregate<{ _id: string; v: number }>([{ $match: { ...match, ...extra } }, { $group: { _id: dayOf, v: { $sum: sum as number } } }] as PipelineStage[]);
      return labels.map((d) => rows.find((r) => r._id === d)?.v ?? 0);
    };
    const active = await Activities.aggregate<{ _id: string; v: number }>([
      { $match: match }, { $group: { _id: { day: dayOf, user: '$userId' } } }, { $group: { _id: '$_id.day', v: { $sum: 1 } } },
    ]);
    const [signups, aiSuccess, aiFailed, tokens, providerCalls, notifications] = await Promise.all([
      daily(Users), daily(Executions, { status: 'completed' }), daily(Executions, { status: 'failed' }),
      daily(Executions, {}, '$tokens'), daily(ProviderUsage), daily(Notifications),
    ]);
    return { days: labels, series: { signups, activeUsers: labels.map((d) => active.find((r) => r._id === d)?.v ?? 0), aiSuccess, aiFailed, tokens, providerCalls, notifications } };
  }

  async demographics(): Promise<Demographics> {
    const age = { $subtract: [new Date().getUTCFullYear(), '$demographics.birthYear'] };
    const ageGroup = {
      $switch: {
        branches: [
          { case: { $not: ['$demographics.birthYear'] }, then: 'unknown' },
          { case: { $lt: [age, 25] }, then: 'under 25' }, { case: { $lt: [age, 35] }, then: '25-34' },
          { case: { $lt: [age, 45] }, then: '35-44' }, { case: { $lt: [age, 55] }, then: '45-54' },
        ],
        default: '55+',
      },
    };
    const [country, city, ages, gender, language, vehicleType, vehicleMake] = await Promise.all([
      slices(Users, '$demographics.country'), slices(Users, '$demographics.city'), slices(Users, ageGroup),
      slices(Users, '$demographics.gender'), slices(Users, '$preferences.language'), slices(UserVehicles, '$type'), slices(UserVehicles, '$make'),
    ]);
    return { country, city, ageGroup: ages, gender, language, vehicleType, vehicleMake };
  }

  async toolStats() {
    return ToolExecutions.aggregate<{ _id: string; count: number; failures: number; averageMs: number }>([
      { $group: { _id: '$tool', count: { $sum: 1 }, failures: { $sum: { $cond: ['$ok', 0, 1] } }, averageMs: { $avg: '$ms' } } },
    ]);
  }
}

export const analyticsService = new AnalyticsService();
