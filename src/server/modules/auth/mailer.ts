import nodemailer from 'nodemailer';
import { env } from '@/server/core/env';
import { unavailable } from '@/server/core/errors';

export interface Mailer {
  send(to: string, subject: string, text: string): Promise<void>;
}

/** Sends through any SMTP server (for Gmail, use an app password). */
export class SmtpMailer implements Mailer {
  async send(to: string, subject: string, text: string): Promise<void> {
    const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM } = env();
    if (!SMTP_HOST || !SMTP_USER || !SMTP_PASS) throw unavailable('EMAIL_NOT_CONFIGURED', 'Email delivery is not configured');
    const transport = nodemailer.createTransport({
      host: SMTP_HOST, port: SMTP_PORT, secure: SMTP_PORT === 465, auth: { user: SMTP_USER, pass: SMTP_PASS },
      connectionTimeout: 10_000, socketTimeout: 15_000,
    });
    await transport.sendMail({ from: SMTP_FROM || `AutoMate AI <${SMTP_USER}>`, to, subject, text });
  }
}
