import type { Types } from 'mongoose';
import type { Audience, CampaignInput } from '@/contracts/notifications';
import { badRequest, notFound } from '@/server/core/errors';
import { defineModel, mixed } from '@/server/core/model';
import { audit } from '@/server/core/telemetry';
import { jobQueue, type JobQueue } from '@/server/modules/jobs/job.queue';
import { Users } from '@/server/modules/users/user.model';
import { UserVehicles } from '@/server/modules/vehicles/vehicle.service';
import { Notifications, notificationService, type NotificationService } from './notification.service';

interface CampaignDoc extends Omit<CampaignInput, 'sendAt'> { _id: Types.ObjectId; sendAt: Date; status: 'scheduled' | 'sending' | 'sent' | 'cancelled'; recipients: number; createdBy: string }
export const Campaigns = defineModel<CampaignDoc>(
  'NotificationCampaign',
  { title: String, body: String, imageUrl: String, marketing: Boolean, audience: mixed, sendAt: Date, status: { type: String, default: 'scheduled' }, recipients: { type: Number, default: 0 }, createdBy: String },
  [[{ status: 1, sendAt: 1 }]],
);

const BATCH = 100;
const ACTIVE_DAYS = 30;

export class CampaignService {
  constructor(private readonly queue: JobQueue = jobQueue, private readonly notifications: NotificationService = notificationService) {
    queue.register('campaign.batch', (p) => this.sendBatch(String(p.campaignId), p.after ? String(p.after) : undefined));
  }

  async create(actorId: string, input: CampaignInput) {
    const sendAt = input.sendAt ? new Date(input.sendAt) : new Date();
    const campaign = await Campaigns.create({ ...input, sendAt, createdBy: actorId });
    await audit(actorId, 'campaign.create', String(campaign._id), { title: input.title, segment: input.audience.segment });
    if (sendAt <= new Date()) await this.dispatchDue();
    return campaign;
  }

  async cancel(actorId: string, id: string): Promise<void> {
    const found = await Campaigns.findOneAndUpdate({ _id: id, status: 'scheduled' }, { status: 'cancelled' });
    if (!found) throw badRequest('Only scheduled campaigns can be cancelled');
    await audit(actorId, 'campaign.cancel', id);
  }

  async list() {
    const campaigns = await Campaigns.find().sort({ createdAt: -1 }).limit(100);
    const stats = await Notifications.aggregate<{ _id: { campaignId: string; push: string }; count: number; read: number }>([
      { $match: { campaignId: { $in: campaigns.map((c) => String(c._id)) } } },
      { $group: { _id: { campaignId: '$campaignId', push: '$push' }, count: { $sum: 1 }, read: { $sum: { $cond: [{ $ifNull: ['$readAt', false] }, 1, 0] } } } },
    ]);
    return campaigns.map((c) => {
      const rows = stats.filter((s) => s._id.campaignId === String(c._id));
      return { ...c.toJSON(), delivery: Object.fromEntries(rows.map((r) => [r._id.push, r.count])), read: rows.reduce((n, r) => n + r.read, 0) };
    });
  }

  async dispatchDue(): Promise<void> {
    const due = await Campaigns.find({ status: 'scheduled', sendAt: { $lte: new Date() } });
    for (const campaign of due) {
      const claimed = await Campaigns.findOneAndUpdate({ _id: campaign._id, status: 'scheduled' }, { status: 'sending' });
      if (claimed) await this.queue.enqueue('campaign.batch', `campaign:${campaign._id}:start`, { campaignId: String(campaign._id) });
    }
  }

  /** Each batch is its own job, so no single request ever fans out to the whole user base. */
  private async sendBatch(campaignId: string, after?: string): Promise<void> {
    const campaign = await Campaigns.findById(campaignId).lean<CampaignDoc>();
    if (!campaign) throw notFound('Campaign');
    if (campaign.status !== 'sending') return;
    const users = await Users.find({ ...(await this.filter(campaign.audience, campaign.marketing)), ...(after && { _id: { $gt: after } }) })
      .sort({ _id: 1 }).limit(BATCH).select('_id');
    for (const user of users) {
      const added = await this.notifications.notify(String(user._id), {
        channel: 'announcements', title: campaign.title, body: campaign.body, imageUrl: campaign.imageUrl,
        campaignId, dedupeKey: `campaign:${campaignId}:${user._id}`,
      });
      if (added) await Campaigns.updateOne({ _id: campaignId }, { $inc: { recipients: 1 } });
    }
    const last = users.at(-1);
    if (users.length === BATCH && last) await this.queue.enqueue('campaign.batch', `campaign:${campaignId}:${last._id}`, { campaignId, after: String(last._id) });
    else await Campaigns.updateOne({ _id: campaignId }, { status: 'sent' });
  }

  private async filter(audience: Audience, marketing: boolean): Promise<Record<string, unknown>> {
    const base: Record<string, unknown> = { status: 'active', 'preferences.notifications.announcements': { $ne: false }, ...(marketing && { marketingConsent: true }) };
    switch (audience.segment) {
      case 'active': return { ...base, lastActiveAt: { $gte: new Date(Date.now() - ACTIVE_DAYS * 86_400_000) } };
      case 'vehicle_type': return { ...base, _id: { $in: await UserVehicles.distinct('userId', { type: audience.vehicleType }) } };
      case 'vehicle_make': return { ...base, _id: { $in: await UserVehicles.distinct('userId', { make: audience.make }) } };
      case 'location': return { ...base, 'demographics.country': audience.country, ...(audience.city && { 'demographics.city': audience.city }) };
      default: return base;
    }
  }
}

export const campaignService = new CampaignService();
