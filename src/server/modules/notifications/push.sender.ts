import { importPKCS8, SignJWT } from 'jose';
import { env } from '@/server/core/env';
import { ProviderError, providerFetch } from '@/server/modules/providers/provider.errors';

export interface PushMessage { title: string; body: string; channel: string; data: Record<string, string>; imageUrl?: string | null }
export type PushResult = 'sent' | 'invalid_token';

export interface PushSender {
  isConfigured(): boolean;
  send(token: string, message: PushMessage): Promise<PushResult>;
}

interface ServiceAccount { project_id: string; client_email: string; private_key: string }
const TIMEOUT_MS = 8000;

/** Firebase Cloud Messaging HTTP v1, authenticated with the service account from the environment. */
export class FcmSender implements PushSender {
  private access?: { token: string; expiresAt: number };

  isConfigured(): boolean {
    return Boolean(env().FIREBASE_SERVICE_ACCOUNT_BASE64);
  }

  async send(token: string, message: PushMessage): Promise<PushResult> {
    const account = this.account();
    try {
      await providerFetch(`https://fcm.googleapis.com/v1/projects/${account.project_id}/messages:send`, {
        method: 'POST',
        headers: { authorization: `Bearer ${await this.accessToken(account)}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          message: {
            token,
            notification: { title: message.title, body: message.body, ...(message.imageUrl && { image: message.imageUrl }) },
            data: { ...message.data, channel: message.channel },
            android: { priority: 'HIGH', notification: { channel_id: message.channel } },
          },
        }),
      }, TIMEOUT_MS, 'FCM');
      return 'sent';
    } catch (error) {
      if (error instanceof ProviderError && (error.status === 404 || /UNREGISTERED|registration token/i.test(error.message))) return 'invalid_token';
      throw error;
    }
  }

  private account(): ServiceAccount {
    return JSON.parse(Buffer.from(env().FIREBASE_SERVICE_ACCOUNT_BASE64!, 'base64').toString('utf8')) as ServiceAccount;
  }

  private async accessToken(account: ServiceAccount): Promise<string> {
    if (this.access && Date.now() < this.access.expiresAt) return this.access.token;
    const assertion = await new SignJWT({ scope: 'https://www.googleapis.com/auth/firebase.messaging' })
      .setProtectedHeader({ alg: 'RS256' }).setIssuer(account.client_email).setAudience('https://oauth2.googleapis.com/token')
      .setIssuedAt().setExpirationTime('1h').sign(await importPKCS8(account.private_key, 'RS256'));
    const response = await providerFetch('https://oauth2.googleapis.com/token', {
      method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
    }, TIMEOUT_MS, 'Google OAuth');
    const json = (await response.json()) as { access_token: string; expires_in: number };
    this.access = { token: json.access_token, expiresAt: Date.now() + (json.expires_in - 60) * 1000 };
    return this.access.token;
  }
}
