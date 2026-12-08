import type { AuthSession, LoginInput, RegisterInput } from '@/contracts/auth';
import { hashPassword, verifyPassword } from '@/server/core/crypto';
import { env } from '@/server/core/env';
import { conflict, forbidden, unauthorized } from '@/server/core/errors';
import { rateLimiter } from '@/server/core/rate-limit';
import { track } from '@/server/core/telemetry';
import { ACCESS_TTL_SECONDS, signAccessToken } from '@/server/core/tokens';
import { userService, type UserService } from '@/server/modules/users/user.service';
import { Users, type UserDoc } from '@/server/modules/users/user.model';
import { sessionService, type SessionService } from './session.service';

const LOGIN_ATTEMPTS = 8;
const LOGIN_WINDOW_SECONDS = 15 * 60;
// Compared against when the email is unknown, so response time does not reveal registered addresses.
const DECOY_HASH = `scrypt$${Buffer.alloc(16).toString('base64')}$${Buffer.alloc(64).toString('base64')}`;

export class AuthService {
  constructor(private readonly users: UserService, private readonly sessions: SessionService) {}

  async register(input: RegisterInput): Promise<AuthSession> {
    if (await Users.exists({ email: input.email })) throw conflict('An account with this email already exists');
    const { password, ...profile } = input;
    const user = await Users.create({ ...profile, passwordHash: await hashPassword(password) });
    await track(String(user._id), 'auth.register');
    return this.openSession(String(user._id));
  }

  async login(input: LoginInput): Promise<AuthSession> {
    await rateLimiter.consume(`login:${input.email}`, LOGIN_ATTEMPTS, LOGIN_WINDOW_SECONDS);
    await this.bootstrapAdmin(input);
    const user = await Users.findOne({ email: input.email }).select('+passwordHash').lean<UserDoc>();
    const valid = await verifyPassword(input.password, user?.passwordHash ?? DECOY_HASH);
    if (!user || !valid) throw unauthorized('Email or password is incorrect');
    if (user.status !== 'active') throw forbidden('This account has been disabled');
    await Users.updateOne({ _id: user._id }, { lastLoginAt: new Date() });
    await track(String(user._id), 'auth.login');
    return this.openSession(String(user._id));
  }

  async refresh(token: string): Promise<AuthSession> {
    const { userId, refreshToken } = await this.sessions.rotate(token);
    await this.users.resolvePrincipal(userId);
    return this.buildSession(userId, refreshToken);
  }

  logout(token: string): Promise<void> {
    return this.sessions.revoke(token);
  }

  async changePassword(userId: string, currentPassword: string, newPassword: string): Promise<AuthSession> {
    await this.assertPassword(userId, currentPassword);
    await Users.updateOne({ _id: userId }, { passwordHash: await hashPassword(newPassword) });
    await this.sessions.revokeAll(userId);
    return this.openSession(userId);
  }

  async assertPassword(userId: string, password: string): Promise<void> {
    await rateLimiter.consume(`password:${userId}`, LOGIN_ATTEMPTS, LOGIN_WINDOW_SECONDS);
    const user = await Users.findById(userId).select('+passwordHash').lean<UserDoc>();
    if (!user || !(await verifyPassword(password, user.passwordHash))) throw forbidden('Password is incorrect');
  }

  /** Creates the first super admin from environment variables, only while no administrator exists. */
  private async bootstrapAdmin(input: LoginInput): Promise<void> {
    const { ADMIN_BOOTSTRAP_EMAIL: email, ADMIN_BOOTSTRAP_PASSWORD: password } = env();
    if (!email || !password || password.length < 12) return;
    if (input.email !== email.toLowerCase() || input.password !== password) return;
    if (await Users.exists({ role: 'super_admin' })) return;
    await Users.updateOne(
      { email: input.email },
      { $set: { role: 'super_admin', passwordHash: await hashPassword(password) }, $setOnInsert: { name: 'Administrator' } },
      { upsert: true },
    );
  }

  private async openSession(userId: string): Promise<AuthSession> {
    return this.buildSession(userId, await this.sessions.issue(userId));
  }

  private async buildSession(userId: string, refreshToken: string): Promise<AuthSession> {
    return { user: await this.users.get(userId), accessToken: await signAccessToken(userId), refreshToken, expiresIn: ACCESS_TTL_SECONDS };
  }
}

export const authService = new AuthService(userService, sessionService);
