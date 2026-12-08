import type { z } from 'zod';
import type { userPatch, userQuery } from '@/contracts/admin';
import { badRequest, forbidden } from '@/server/core/errors';
import type { Principal } from '@/server/core/http';
import { Activities, audit, AuditLogs } from '@/server/core/telemetry';
import { quotaService } from '@/server/modules/ai/quota.service';
import { sessionService } from '@/server/modules/auth/session.service';
import { Users, type UserDoc } from '@/server/modules/users/user.model';
import { userService } from '@/server/modules/users/user.service';
import { vehicleService } from '@/server/modules/vehicles/vehicle.service';

const escapeRegex = (v: string) => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export class UserAdminService {
  async list({ page, limit, search, status }: z.infer<typeof userQuery>) {
    const filter = {
      ...(status && { status }),
      ...(search && { $or: [{ name: { $regex: escapeRegex(search), $options: 'i' } }, { email: { $regex: escapeRegex(search), $options: 'i' } }] }),
    };
    const [docs, total] = await Promise.all([
      Users.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean<UserDoc[]>(),
      Users.countDocuments(filter),
    ]);
    const items = docs.map((u) => ({ ...userService.toPublic(u), lastActiveAt: u.lastActiveAt?.toISOString() ?? null }));
    return { items, page, limit, total };
  }

  /** Account, vehicles, usage and activity types. Conversation content is deliberately not exposed. */
  async detail(userId: string) {
    const [user, vehicles, usage, activity, history] = await Promise.all([
      userService.get(userId), vehicleService.list(userId), quotaService.all(userId),
      Activities.find({ userId }).sort({ createdAt: -1 }).limit(40).select('type createdAt'),
      AuditLogs.find({ target: userId }).sort({ createdAt: -1 }).limit(20),
    ]);
    return { user, vehicles, usage, activity, history };
  }

  async update(actor: Principal, userId: string, patch: z.infer<typeof userPatch>) {
    const target = await userService.require(userId);
    if (actor.userId === userId) throw badRequest('You cannot change your own role or status');
    if ((patch.role || target.role !== 'user') && actor.role !== 'super_admin') throw forbidden('Only a super administrator can manage administrators');
    await Users.updateOne({ _id: userId }, patch);
    if (patch.status === 'disabled' || patch.role) await sessionService.revokeAll(userId);
    await audit(actor.userId, 'user.update', userId, patch);
    return userService.get(userId);
  }
}

export const userAdminService = new UserAdminService();
