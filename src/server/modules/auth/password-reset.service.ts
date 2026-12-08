import { randomInt } from 'node:crypto';
import { hashPassword, safeEqual, sha256 } from '@/server/core/crypto';
import { badRequest } from '@/server/core/errors';
import { defineModel } from '@/server/core/model';
import { logger } from '@/server/core/logger';
import { rateLimiter } from '@/server/core/rate-limit';
import { track } from '@/server/core/telemetry';
import { Users } from '@/server/modules/users/user.model';
import { SmtpMailer, type Mailer } from './mailer';
import { sessionService, type SessionService } from './session.service';

const CODE_TTL_MS = 10 * 60_000;
const MAX_GUESSES = 5;
const RESEND_SECONDS = 60;
const PER_HOUR = 5;

interface ResetDoc { userId: string; email: string; codeHash: string; attempts: number; expiresAt: Date }
const Resets = defineModel<ResetDoc>(
  'PasswordReset',
  { userId: { type: String, required: true }, email: { type: String, required: true, unique: true }, codeHash: { type: String, required: true }, attempts: { type: Number, default: 0 }, expiresAt: { type: Date, required: true } },
  [[{ expiresAt: 1 }, { expireAfterSeconds: 0 }]],
);

/** One-time email codes. Unknown and disabled accounts get the same response, so addresses cannot be probed. */
export class PasswordResetService {
  constructor(private readonly mailer: Mailer = new SmtpMailer(), private readonly sessions: SessionService = sessionService) {}

  async request(email: string): Promise<void> {
    await rateLimiter.consume(`reset-hour:${email}`, PER_HOUR, 3600);
    if ((await rateLimiter.increment(`reset-gap:${email}`, RESEND_SECONDS)).count > 1) return;
    const user = await Users.findOne({ email, status: 'active' }).lean();
    if (!user) return;
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    await Resets.updateOne(
      { email },
      { userId: String(user._id), codeHash: sha256(`${email}:${code}`), attempts: 0, expiresAt: new Date(Date.now() + CODE_TTL_MS) },
      { upsert: true },
    );
    try {
      await this.mailer.send(email, 'Your AutoMate AI password reset code',
        `Your password reset code is ${code}.\n\nIt expires in 10 minutes. If you did not ask for it, ignore this email: your password has not changed.`);
    } catch (error) {
      // Not revealed to the caller; the operator sees it in the logs.
      logger.error('password reset email failed', { message: (error as Error).message });
      await Resets.deleteOne({ email });
    }
  }

  async confirm(email: string, code: string, newPassword: string): Promise<void> {
    await rateLimiter.consume(`reset-confirm:${email}`, 20, 3600);
    const invalid = () => badRequest('The code is wrong or has expired');
    const reset = await Resets.findOneAndUpdate({ email, expiresAt: { $gt: new Date() }, attempts: { $lt: MAX_GUESSES } }, { $inc: { attempts: 1 } }, { returnDocument: 'after' });
    if (!reset || !safeEqual(reset.codeHash, sha256(`${email}:${code}`))) throw invalid();
    const done = await Resets.deleteOne({ _id: (reset as unknown as { _id: unknown })._id });
    if (!done.deletedCount) throw invalid();
    await Users.updateOne({ _id: reset.userId }, { passwordHash: await hashPassword(newPassword) });
    await this.sessions.revokeAll(reset.userId);
    await track(reset.userId, 'auth.password_reset');
  }
}

export const passwordResetService = new PasswordResetService();
