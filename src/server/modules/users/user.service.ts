import type { z } from 'zod';
import { DEFAULT_PREFERENCES, type PublicUser, type preferencesUpdate, type profileUpdate } from '@/contracts/auth';
import { forbidden, notFound, unauthorized } from '@/server/core/errors';
import type { Principal } from '@/server/core/http';
import { Users, type UserDoc } from './user.model';

const TOUCH_INTERVAL_MS = 5 * 60 * 1000;

export class UserService {
  toPublic(user: UserDoc): PublicUser {
    return {
      id: String(user._id), name: user.name, email: user.email, role: user.role, status: user.status,
      timezone: user.timezone, demographics: user.demographics ?? {}, marketingConsent: user.marketingConsent,
      preferences: { ...DEFAULT_PREFERENCES, ...user.preferences },
      activeVehicleId: user.activeVehicleId ? String(user.activeVehicleId) : null,
      createdAt: user.createdAt.toISOString(),
    };
  }

  async require(userId: string): Promise<UserDoc> {
    const user = await Users.findById(userId).lean<UserDoc>();
    if (!user) throw notFound('User');
    return user;
  }

  async get(userId: string): Promise<PublicUser> {
    return this.toPublic(await this.require(userId));
  }

  async updateProfile(userId: string, changes: z.infer<typeof profileUpdate>): Promise<PublicUser> {
    const { demographics, ...rest } = changes;
    const current = await this.require(userId);
    await Users.updateOne({ _id: userId }, { ...rest, demographics: { ...current.demographics, ...demographics } });
    return this.get(userId);
  }

  async updatePreferences(userId: string, changes: z.infer<typeof preferencesUpdate>): Promise<PublicUser> {
    const current = (await this.get(userId)).preferences;
    const next = { ...current, ...changes, notifications: { ...current.notifications, ...changes.notifications } };
    await Users.updateOne({ _id: userId }, { preferences: next });
    return this.get(userId);
  }

  /** Used by the HTTP layer on every authenticated request. */
  resolvePrincipal = async (userId: string): Promise<Principal> => {
    const user = await Users.findById(userId).select('role status lastActiveAt').lean<UserDoc>();
    if (!user) throw unauthorized('Account no longer exists');
    if (user.status !== 'active') throw forbidden('This account has been disabled');
    if (!user.lastActiveAt || Date.now() - user.lastActiveAt.getTime() > TOUCH_INTERVAL_MS) {
      await Users.updateOne({ _id: userId }, { lastActiveAt: new Date() });
    }
    return { userId, role: user.role };
  };
}

export const userService = new UserService();
