import { Inject, Injectable, Logger } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import nodemailer, { type Transporter } from 'nodemailer';
import { appConfig } from '../../config/app.config.js';

export interface InviteEmailPayload {
  to: string;
  name: string;
  temporaryPassword: string;
}

export interface PasswordResetEmailPayload {
  to: string;
  name: string;
  resetToken: string;
  expiresInMinutes: number;
}

@Injectable()
export class EmailService {
  private readonly logger = new Logger(EmailService.name);
  private readonly transporter: Transporter | null;

  constructor(
    @Inject(appConfig.KEY)
    private readonly config: ConfigType<typeof appConfig>,
  ) {
    if (this.config.smtp.host) {
      this.transporter = nodemailer.createTransport({
        host: this.config.smtp.host,
        port: this.config.smtp.port,
        secure: this.config.smtp.secure,
        ...(this.config.smtp.user
          ? {
              auth: {
                user: this.config.smtp.user,
                pass: this.config.smtp.pass,
              },
            }
          : {}),
      });
    } else {
      this.transporter = null;
      this.logger.warn(
        'SMTP_HOST is not configured; emails will be logged instead of sent.',
      );
    }
  }

  async sendInviteEmail(payload: InviteEmailPayload): Promise<void> {
    const loginUrl = `${this.config.frontendUrl}/login`;
    const subject = `You've been invited to ${this.config.appName}`;
    const html = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; color: #111827;">
        <h2 style="margin-bottom: 16px;">Welcome to ${this.escapeHtml(this.config.appName)}</h2>
        <p>Hi ${this.escapeHtml(payload.name)},</p>
        <p>An administrator has created your account. Use the temporary password below to sign in and set a new password:</p>
        <div style="background: #f3f4f6; padding: 12px 16px; border-radius: 6px; font-family: monospace; font-size: 16px; margin: 16px 0;">
          ${this.escapeHtml(payload.temporaryPassword)}
        </div>
        <p>
          <a href="${this.escapeHtml(loginUrl)}" style="display: inline-block; background: #111827; color: #ffffff; padding: 10px 18px; border-radius: 6px; text-decoration: none;">
            Sign in to ${this.escapeHtml(this.config.appName)}
          </a>
        </p>
        <p style="color: #6b7280; font-size: 12px; margin-top: 24px;">
          If you did not expect this invitation, please contact your administrator.
        </p>
      </div>
    `;

    await this.dispatchEmail(payload.to, subject, html);
  }

  async sendPasswordResetEmail(payload: PasswordResetEmailPayload): Promise<void> {
    const resetUrl = `${this.config.frontendUrl}/reset-password?token=${encodeURIComponent(payload.resetToken)}`;
    const subject = `Reset your ${this.config.appName} password`;
    const html = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; color: #111827;">
        <h2 style="margin-bottom: 16px;">Password Reset Request</h2>
        <p>Hi ${this.escapeHtml(payload.name)},</p>
        <p>We received a request to reset your password. Click the button below to choose a new password. This link expires in ${payload.expiresInMinutes} minutes.</p>
        <p style="margin: 20px 0;">
          <a href="${this.escapeHtml(resetUrl)}" style="display: inline-block; background: #111827; color: #ffffff; padding: 10px 18px; border-radius: 6px; text-decoration: none;">
            Reset Password
          </a>
        </p>
        <p style="color: #6b7280; font-size: 12px; margin-top: 24px;">
          If you did not request a password reset, you can safely ignore this email.
        </p>
      </div>
    `;

    await this.dispatchEmail(payload.to, subject, html);
  }

  private async dispatchEmail(
    to: string,
    subject: string,
    html: string,
  ): Promise<void> {
    if (!this.transporter) {
      this.logger.log(`[DEV EMAIL] To: ${to} | Subject: ${subject}`);
      return;
    }

    await this.transporter.sendMail({
      from: this.config.smtp.from,
      to,
      subject,
      html,
    });
  }

  private escapeHtml(value: string): string {
    return value
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }
}
