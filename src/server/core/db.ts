import mongoose from 'mongoose';
import { env } from './env';

/** One connection per warm serverless instance, shared across invocations. */
const holder = globalThis as unknown as { mongo?: Promise<typeof mongoose> };

export function connectDb(): Promise<typeof mongoose> {
  holder.mongo ??= mongoose
    .connect(env().MONGODB_URI, { maxPoolSize: 10, serverSelectionTimeoutMS: 8000 })
    .catch((error: unknown) => {
      holder.mongo = undefined;
      throw error;
    });
  return holder.mongo;
}

export async function disconnectDb(): Promise<void> {
  holder.mongo = undefined;
  await mongoose.disconnect();
}
