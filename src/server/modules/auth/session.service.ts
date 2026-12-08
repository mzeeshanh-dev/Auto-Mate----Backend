import { randomUUID } from 'node:crypto';
import { randomToken, sha256 } from '@/server/core/crypto';
import { unauthorized } from '@/server/core/errors';
import { defineModel } from '@/server/core/model';
import { logger } from '@/server/core/logger';

export const REFRESH_TTL_SECONDS = 30 * 86_400;
/** A just-rotated token may be replayed by a client whose response was lost. */
const REUSE_GRACE_MS = 10_000;

interface SessionDoc { userId: string; familyId: string; tokenHash: string; expiresAt: Date; rotatedAt?: Date; revoked: boolean }
const Sessions = defineModel<SessionDoc>(
  'Session',
  {
    userId: { type: String, required: true, index: true },
    familyId: { type: String, required: true, index: true },
    tokenHash: { type: String, required: true, unique: true },
    expiresAt: { type: Date, required: true },
    rotatedAt: Date,
    revoked: { type: Boolean, default: false },
  },
  [[{ expiresAt: 1 }, { expireAfterSeconds: 0 }]],
);

/** Opaque refresh tokens: stored hashed, single use, with reuse detection per login family. */
export class SessionService {
  async issue(userId: string, familyId: string = randomUUID()): Promise<string> {
    const token = randomToken();
    await Sessions.create({ userId, familyId, tokenHash: sha256(token), expiresAt: new Date(Date.now() + REFRESH_TTL_SECONDS * 1000) });
    return token;
  }

  async rotate(token: string): Promise<{ userId: string; refreshToken: string }> {
    const tokenHash = sha256(token);
    const claimed = await Sessions.findOneAndUpdate(
      { tokenHash, revoked: false, rotatedAt: null, expiresAt: { $gt: new Date() } },
      { rotatedAt: new Date() },
    );
    if (claimed) return { userId: claimed.userId, refreshToken: await this.issue(claimed.userId, claimed.familyId) };

    const seen = await Sessions.findOne({ tokenHash });
    if (seen?.rotatedAt && Date.now() - seen.rotatedAt.getTime() > REUSE_GRACE_MS) {
      await Sessions.updateMany({ familyId: seen.familyId }, { revoked: true });
      logger.warn('refresh token reuse detected', { userId: seen.userId });
    }
    throw unauthorized('Session expired, please sign in again');
  }

  async revoke(token: string): Promise<void> {
    const session = await Sessions.findOne({ tokenHash: sha256(token) });
    if (session) await Sessions.updateMany({ familyId: session.familyId }, { revoked: true });
  }

  async revokeAll(userId: string): Promise<void> {
    await Sessions.updateMany({ userId }, { revoked: true });
  }
}

export const sessionService = new SessionService();
