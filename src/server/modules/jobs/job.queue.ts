import { defineModel, mixed, ttlDays } from '@/server/core/model';
import { logger } from '@/server/core/logger';

export interface JobDoc {
  type: string; key: string; payload: Record<string, unknown>; status: 'pending' | 'running' | 'done' | 'failed';
  runAt: Date; attempts: number; lockedUntil?: Date; lastError?: string; createdAt: Date;
}
export const Jobs = defineModel<JobDoc>(
  'Job',
  { type: String, key: { type: String, required: true, unique: true }, payload: mixed, status: { type: String, default: 'pending' }, runAt: Date, attempts: { type: Number, default: 0 }, lockedUntil: Date, lastError: String },
  [[{ status: 1, runAt: 1 }], ttlDays(30)],
);

export type JobHandler = (payload: Record<string, unknown>) => Promise<void>;
const MAX_ATTEMPTS = 5;
const LEASE_MS = 90_000;

/** Durable queue for serverless: unique keys prevent duplicates, leases recover crashed runs. */
export class JobQueue {
  private readonly handlers = new Map<string, JobHandler>();

  register(type: string, handler: JobHandler): void {
    this.handlers.set(type, handler);
  }

  async enqueue(type: string, key: string, payload: Record<string, unknown> = {}, runAt = new Date()): Promise<void> {
    const upsert = () => Jobs.updateOne({ key }, { $setOnInsert: { type, payload, runAt, status: 'pending', attempts: 0 } }, { upsert: true });
    await upsert().catch((e: { code?: number }) => { if (e.code !== 11000) throw e; });
  }

  async drain(budgetMs: number): Promise<{ done: number; failed: number }> {
    const deadline = Date.now() + budgetMs;
    let done = 0, failed = 0;
    while (Date.now() < deadline) {
      const job = await this.claim();
      if (!job) break;
      try {
        const handler = this.handlers.get(job.type);
        if (!handler) throw new Error(`No handler for ${job.type}`);
        await handler(job.payload);
        await Jobs.updateOne({ _id: job._id }, { status: 'done', lockedUntil: null });
        done++;
      } catch (error) {
        const exhausted = job.attempts >= MAX_ATTEMPTS;
        await Jobs.updateOne({ _id: job._id }, {
          status: exhausted ? 'failed' : 'pending', lockedUntil: null, lastError: (error as Error).message.slice(0, 300),
          runAt: new Date(Date.now() + 60_000 * 2 ** job.attempts),
        });
        logger.warn('job failed', { type: job.type, attempts: job.attempts, error: error as Error });
        failed++;
      }
    }
    return { done, failed };
  }

  async retry(id: string): Promise<void> {
    await Jobs.updateOne({ _id: id, status: 'failed' }, { status: 'pending', attempts: 0, runAt: new Date() });
  }

  private claim() {
    const now = new Date();
    return Jobs.findOneAndUpdate(
      { $or: [{ status: 'pending', runAt: { $lte: now } }, { status: 'running', lockedUntil: { $lt: now } }] },
      { status: 'running', lockedUntil: new Date(now.getTime() + LEASE_MS), $inc: { attempts: 1 } },
      { sort: { runAt: 1 }, returnDocument: 'after' },
    );
  }
}

export const jobQueue = new JobQueue();
