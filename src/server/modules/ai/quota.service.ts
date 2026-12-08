import { tooMany } from '@/server/core/errors';
import { defineModel } from '@/server/core/model';
import { rateLimiter } from '@/server/core/rate-limit';
import { configService } from '@/server/modules/system/config.service';

const DAY = 86_400;
export type Metric = 'requests' | 'tokens' | 'voiceRequests' | 'audioSeconds';
const LIMIT_KEYS = { requests: 'dailyRequests', tokens: 'dailyTokens', voiceRequests: 'dailyVoiceRequests', audioSeconds: 'dailyAudioSeconds' } as const;

const Slots = defineModel<{ key: string; expiresAt: Date }>(
  'ConcurrencySlot',
  { key: { type: String, required: true, unique: true }, expiresAt: Date },
  [[{ expiresAt: 1 }, { expireAfterSeconds: 0 }]],
);

/** Per-user daily allowances. Days reset at 00:00 UTC. */
export class QuotaService {
  async status(userId: string, metric: Metric) {
    const limit = (await configService.get()).ai[LIMIT_KEYS[metric]];
    const { count, resetAt } = await rateLimiter.peek(this.key(userId, metric), DAY);
    return { used: count, limit, remaining: Math.max(limit - count, 0), resetAt: resetAt.toISOString() };
  }

  async all(userId: string) {
    const metrics = Object.keys(LIMIT_KEYS) as Metric[];
    return Object.fromEntries(await Promise.all(metrics.map(async (m) => [m, await this.status(userId, m)] as const)));
  }

  async assertAvailable(userId: string, metric: Metric): Promise<void> {
    const status = await this.status(userId, metric);
    if (status.remaining <= 0) {
      throw tooMany('You have used today’s AI allowance. Everything else in the app keeps working.', { metric, ...status });
    }
  }

  async record(userId: string, metric: Metric, amount = 1): Promise<void> {
    if (amount > 0) await rateLimiter.increment(this.key(userId, metric), DAY, Math.ceil(amount));
  }

  /** Atomically claims one of the user's concurrent-request slots. */
  async withSlot<T>(userId: string, run: () => Promise<T>): Promise<T> {
    const { maxConcurrent } = (await configService.get()).ai;
    await Slots.deleteMany({ expiresAt: { $lt: new Date() } });
    for (let i = 0; i < maxConcurrent; i++) {
      const key = `${userId}:${i}`;
      const claimed = await Slots.create({ key, expiresAt: new Date(Date.now() + 70_000) }).then(() => true, () => false);
      if (!claimed) continue;
      try {
        return await run();
      } finally {
        await Slots.deleteOne({ key });
      }
    }
    throw tooMany('Please wait for your previous request to finish');
  }

  private key(userId: string, metric: Metric) {
    return `quota:${metric}:${userId}`;
  }
}

export const quotaService = new QuotaService();
