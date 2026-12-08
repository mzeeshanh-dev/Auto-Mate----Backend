import { z } from 'zod';
import { VEHICLE_TYPES } from './enums';

export const CHANNELS = ['weather_alerts', 'maintenance_reminders', 'custom_reminders', 'announcements', 'ai_status', 'general'] as const;
export type Channel = (typeof CHANNELS)[number];

export const deviceTokenInput = z.object({ token: z.string().min(20).max(4096), platform: z.enum(['android']).default('android') });

export const audience = z.object({
  segment: z.enum(['all', 'active', 'vehicle_type', 'vehicle_make', 'location']),
  vehicleType: z.enum(VEHICLE_TYPES).optional(),
  make: z.string().max(60).optional(),
  country: z.string().length(2).toUpperCase().optional(),
  city: z.string().max(60).optional(),
}).refine((a) => (a.segment !== 'vehicle_type' || a.vehicleType) && (a.segment !== 'vehicle_make' || a.make) && (a.segment !== 'location' || a.country), 'Complete the audience details');

export const campaignInput = z.object({
  title: z.string().trim().min(3).max(80),
  body: z.string().trim().min(3).max(240),
  imageUrl: z.url().startsWith('https://').nullable().default(null),
  marketing: z.boolean().default(false),
  audience,
  sendAt: z.iso.datetime({ offset: true }).nullable().default(null),
});
export type CampaignInput = z.infer<typeof campaignInput>;
export type Audience = z.infer<typeof audience>;

export interface AppNotification { id: string; channel: Channel; title: string; body: string; data: Record<string, string>; read: boolean; createdAt: string }
