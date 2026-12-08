import { defineModel } from './model';
import { tooMany } from './errors';

interface Counter {
  key: string;
  count: number;
  expiresAt: Date;
}

const Counters = defineModel<Counter>(
  'RateCounter',
  { key: { type: String, required: true, unique: true }, count: { type: Number, default: 0 }, expiresAt: { type: Date, required: true } },
  [[{ expiresAt: 1 }, { expireAfterSeconds: 0 }]],
);

/** Fixed-window counters in MongoDB, so limits and quotas hold across serverless instances. */
export class RateLimiter {
  async increment(key: string, windowSeconds: number, by = 1): Promise<{ count: number; resetAt: Date }> {
    const { id, resetAt } = this.window(key, windowSeconds);
    const update = () =>
      Counters.findOneAndUpdate(
        { key: id },
        { $inc: { count: by }, $setOnInsert: { expiresAt: resetAt } },
        { upsert: true, returnDocument: 'after' },
      );
    // Two concurrent upserts can race on the unique index; the retry then finds the document.
    const doc = await update().catch(() => update());
    return { count: doc!.count, resetAt };
  }

  async peek(key: string, windowSeconds: number): Promise<{ count: number; resetAt: Date }> {
    const { id, resetAt } = this.window(key, windowSeconds);
    return { count: (await Counters.findOne({ key: id }))?.count ?? 0, resetAt };
  }

  async consume(key: string, max: number, windowSeconds: number): Promise<void> {
    const { count, resetAt } = await this.increment(key, windowSeconds);
    if (count > max) throw tooMany('Too many requests, please slow down', { resetAt });
  }

  private window(key: string, windowSeconds: number) {
    const index = Math.floor(Date.now() / (windowSeconds * 1000));
    return { id: `${key}:${index}`, resetAt: new Date((index + 1) * windowSeconds * 1000) };
  }
}

export const rateLimiter = new RateLimiter();
