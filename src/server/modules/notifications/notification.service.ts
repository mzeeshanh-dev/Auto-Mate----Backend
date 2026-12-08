import { CHANNELS, type AppNotification, type Channel } from '@/contracts/notifications';
import type { Pagination } from '@/contracts/common';
import { defineModel, mixed, ref, ttlDays } from '@/server/core/model';
import { logger } from '@/server/core/logger';
import { FcmSender, type PushSender } from './push.sender';

interface NotificationDoc {
  userId: string; channel: Channel; title: string; body: string; data: Record<string, string>; dedupeKey?: string;
  campaignId?: string; readAt?: Date; push: 'pending' | 'sent' | 'no_device' | 'not_configured' | 'failed'; createdAt: Date;
}
export const Notifications = defineModel<NotificationDoc>(
  'Notification',
  { userId: ref('User'), channel: { type: String, enum: CHANNELS }, title: String, body: String, data: { type: mixed, default: {} }, dedupeKey: String, campaignId: String, readAt: Date, push: { type: String, default: 'pending' } },
  [[{ userId: 1, createdAt: -1 }], [{ campaignId: 1, push: 1 }], [{ dedupeKey: 1 }, { unique: true, partialFilterExpression: { dedupeKey: { $type: 'string' } } }], ttlDays(180)],
);

export const DeviceTokens = defineModel<{ userId: string; token: string; platform: string }>(
  'DeviceToken',
  { userId: ref('User'), token: { type: String, required: true, unique: true }, platform: String },
  [[{ userId: 1 }]],
);

export interface NewNotification {
  channel: Channel; title: string; body: string; data?: Record<string, string>; dedupeKey?: string; campaignId?: string; imageUrl?: string | null;
}

export class NotificationService {
  constructor(private readonly push: PushSender = new FcmSender()) {}

  /** A token belongs to exactly one account: signing in on a device moves it. */
  async registerDevice(userId: string, token: string, platform: string): Promise<void> {
    await DeviceTokens.updateOne({ token }, { userId, platform }, { upsert: true });
  }
  async unregisterDevice(userId: string, token: string): Promise<void> {
    await DeviceTokens.deleteOne({ userId, token });
  }

  /** Stores the in-app notification, then pushes it. Returns false for a duplicate. */
  async notify(userId: string, input: NewNotification): Promise<boolean> {
    const { imageUrl, ...fields } = input;
    let doc;
    try {
      doc = await Notifications.create({ ...fields, userId });
    } catch (error) {
      if ((error as { code?: number }).code === 11000) return false;
      throw error;
    }
    await Notifications.updateOne({ _id: doc._id }, { push: await this.deliver(userId, input, String(doc._id), imageUrl) });
    return true;
  }

  async list(userId: string, { page, limit }: Pagination) {
    const [docs, total, unread] = await Promise.all([
      Notifications.find({ userId }).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit),
      Notifications.countDocuments({ userId }),
      Notifications.countDocuments({ userId, readAt: null }),
    ]);
    const items: AppNotification[] = docs.map((d) => ({ id: String(d._id), channel: d.channel, title: d.title, body: d.body, data: d.data ?? {}, read: Boolean(d.readAt), createdAt: d.createdAt.toISOString() }));
    return { items, page, limit, total, unread };
  }

  async markRead(userId: string, id?: string): Promise<void> {
    await Notifications.updateMany({ userId, readAt: null, ...(id && { _id: id }) }, { readAt: new Date() });
  }

  async removeAllFor(userId: string): Promise<void> {
    await Promise.all([Notifications.deleteMany({ userId }), DeviceTokens.deleteMany({ userId })]);
  }

  private async deliver(userId: string, input: NewNotification, id: string, imageUrl?: string | null): Promise<NotificationDoc['push']> {
    if (!this.push.isConfigured()) return 'not_configured';
    const devices = await DeviceTokens.find({ userId }).limit(5);
    if (!devices.length) return 'no_device';
    let delivered = false;
    for (const device of devices) {
      try {
        const result = await this.push.send(device.token, { title: input.title, body: input.body, channel: input.channel, data: { ...input.data, notificationId: id }, imageUrl });
        if (result === 'invalid_token') await DeviceTokens.deleteOne({ _id: device._id });
        else delivered = true;
      } catch (error) {
        logger.warn('push failed', { error: error as Error });
      }
    }
    return delivered ? 'sent' : 'failed';
  }
}

export const notificationService = new NotificationService();
