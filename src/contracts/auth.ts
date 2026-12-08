import { z } from 'zod';
import { LANGUAGES } from './enums';

export const password = z.string().min(10, 'Use at least 10 characters').max(128)
  .regex(/[a-zA-Z]/, 'Include a letter').regex(/\d/, 'Include a number');

export const demographics = z.object({
  country: z.string().trim().length(2).toUpperCase().optional(),
  city: z.string().trim().max(60).optional(),
  birthYear: z.number().int().min(1920).max(2020).optional(),
  gender: z.enum(['male', 'female', 'other', 'undisclosed']).optional(),
});

const timezone = z.string().max(60).refine((tz) => {
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}, 'Unknown time zone');

export const registerInput = z.object({
  name: z.string().trim().min(2).max(80),
  email: z.email().max(120).toLowerCase(),
  password,
  timezone: timezone.default('Asia/Karachi'),
  demographics: demographics.default({}),
  marketingConsent: z.boolean().default(false),
});
export const loginInput = z.object({ email: z.email().toLowerCase(), password: z.string().min(1).max(128) });
export const refreshInput = z.object({ refreshToken: z.string().min(20).max(200) });
export const changePasswordInput = z.object({ currentPassword: z.string().min(1), newPassword: password });
export const passwordResetRequest = z.object({ email: z.email().toLowerCase() });
export const passwordResetConfirm = z.object({
  email: z.email().toLowerCase(),
  code: z.string().regex(/^\d{6}$/, 'Enter the 6-digit code'),
  newPassword: password,
});
export const deleteAccountInput = z.object({ password: z.string().min(1) });

export const preferences = z.object({
  language: z.enum([...LANGUAGES, 'auto']),
  voiceGender: z.enum(['male', 'female']),
  voiceEnabled: z.boolean(),
  autoPlay: z.boolean(),
  speechSpeed: z.number().min(0.5).max(1.5),
  currency: z.string().length(3),
  location: z.object({ latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180), label: z.string().max(80) }).nullable(),
  washWindow: z.object({ startHour: z.number().int().min(0).max(23), endHour: z.number().int().min(1).max(24) }),
  rainThreshold: z.number().int().min(10).max(90).nullable(),
  notifications: z.object({
    weatherAlerts: z.boolean(),
    washAlerts: z.boolean(),
    dailySummary: z.boolean(),
    maintenance: z.boolean(),
    announcements: z.boolean(),
    alertHour: z.number().int().min(0).max(23),
  }),
});

export const profileUpdate = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  timezone: timezone.optional(),
  demographics: demographics.optional(),
  marketingConsent: z.boolean().optional(),
});
export const preferencesUpdate = preferences.partial().extend({ notifications: preferences.shape.notifications.partial().optional() });

export type RegisterInput = z.infer<typeof registerInput>;
export type LoginInput = z.infer<typeof loginInput>;
export type Preferences = z.infer<typeof preferences>;

export const DEFAULT_PREFERENCES: Preferences = {
  language: 'auto', voiceGender: 'female', voiceEnabled: true, autoPlay: true, speechSpeed: 1, currency: 'PKR',
  location: null, washWindow: { startHour: 7, endHour: 19 }, rainThreshold: null,
  notifications: { weatherAlerts: true, washAlerts: false, dailySummary: false, maintenance: true, announcements: true, alertHour: 19 },
};

export interface PublicUser {
  id: string; name: string; email: string; role: string; status: string; timezone: string;
  demographics: z.infer<typeof demographics>; marketingConsent: boolean; preferences: Preferences;
  activeVehicleId: string | null; createdAt: string;
}
export interface AuthSession { user: PublicUser; accessToken: string; refreshToken: string; expiresIn: number }
