import { BadRequestException, Inject, Injectable, Logger } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import nodemailer, { type Transporter } from 'nodemailer';
import { appConfig } from '../../../../config/app.config.js';
import { PrismaService } from '../../../database/prisma.service.js';
import { UpdateMailConfigDto } from '../dto/mail-config.dto.js';
import { decryptSecret, encryptSecret } from '../utils/encryption.util.js';

export interface MaskedMailConfig {
  id: string;
  host: string;
  port: number;
  secure: boolean;
  username: string;
  fromName: string;
  fromEmail: string;
  isEnabled: boolean;
  hasPassword: boolean;
  source: 'database' | 'env' | 'unconfigured';
  updatedAt: Date | null;
}

export type ResolvedSmtpConfig =
  | {
      enabled: true;
      host: string;
      port: number;
      secure: boolean;
      username: string;
      password: string;
      fromName: string;
      fromEmail: string;
    }
  | {
      enabled: false;
      reason: string;
    };

const DEFAULT_MAIL_CONFIG_ID = 'default';

@Injectable()
export class MailConfigService {
  private readonly logger = new Logger(MailConfigService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(appConfig.KEY)
    private readonly config: ConfigType<typeof appConfig>,
  ) {}

  async getMaskedConfig(): Promise<MaskedMailConfig> {
    const dbConfig = await this.prisma.mailConfig.findUnique({
      where: { id: DEFAULT_MAIL_CONFIG_ID },
    });

    if (dbConfig) {
      return {
        id: dbConfig.id,
        host: dbConfig.host,
        port: dbConfig.port,
        secure: dbConfig.secure,
        username: dbConfig.username,
        fromName: dbConfig.fromName,
        fromEmail: dbConfig.fromEmail,
        isEnabled: dbConfig.isEnabled,
        hasPassword: dbConfig.encryptedPass.length > 0,
        source: 'database',
        updatedAt: dbConfig.updatedAt,
      };
    }

    if (this.config.smtp.host) {
      return {
        id: DEFAULT_MAIL_CONFIG_ID,
        host: this.config.smtp.host,
        port: this.config.smtp.port,
        secure: this.config.smtp.secure,
        username: this.config.smtp.user,
        fromName: this.config.appName,
        fromEmail: this.config.smtp.from,
        isEnabled: true,
        hasPassword: this.config.smtp.pass.length > 0,
        source: 'env',
        updatedAt: null,
      };
    }

    return {
      id: DEFAULT_MAIL_CONFIG_ID,
      host: '',
      port: 587,
      secure: false,
      username: '',
      fromName: this.config.appName,
      fromEmail: this.config.smtp.from,
      isEnabled: false,
      hasPassword: false,
      source: 'unconfigured',
      updatedAt: null,
    };
  }

  async upsertConfig(dto: UpdateMailConfigDto): Promise<MaskedMailConfig> {
    const existing = await this.prisma.mailConfig.findUnique({
      where: { id: DEFAULT_MAIL_CONFIG_ID },
    });

    let encryptedPass = existing?.encryptedPass ?? '';
    if (dto.password !== undefined && dto.password !== '') {
      encryptedPass = encryptSecret(dto.password, this.config.encryptionKey);
    }

    const saved = await this.prisma.mailConfig.upsert({
      where: { id: DEFAULT_MAIL_CONFIG_ID },
      create: {
        id: DEFAULT_MAIL_CONFIG_ID,
        host: dto.host.trim(),
        port: dto.port,
        secure: dto.secure,
        username: dto.username.trim(),
        encryptedPass,
        fromName: dto.fromName.trim(),
        fromEmail: dto.fromEmail.trim(),
        isEnabled: dto.isEnabled ?? true,
      },
      update: {
        host: dto.host.trim(),
        port: dto.port,
        secure: dto.secure,
        username: dto.username.trim(),
        encryptedPass,
        fromName: dto.fromName.trim(),
        fromEmail: dto.fromEmail.trim(),
        ...(dto.isEnabled !== undefined ? { isEnabled: dto.isEnabled } : {}),
      },
    });

    this.logger.log(`Updated dashboard SMTP configuration (${saved.host}:${saved.port})`);

    return {
      id: saved.id,
      host: saved.host,
      port: saved.port,
      secure: saved.secure,
      username: saved.username,
      fromName: saved.fromName,
      fromEmail: saved.fromEmail,
      isEnabled: saved.isEnabled,
      hasPassword: saved.encryptedPass.length > 0,
      source: 'database',
      updatedAt: saved.updatedAt,
    };
  }

  async getResolvedSmtpConfig(): Promise<ResolvedSmtpConfig> {
    const dbConfig = await this.prisma.mailConfig.findUnique({
      where: { id: DEFAULT_MAIL_CONFIG_ID },
    });

    if (dbConfig) {
      if (!dbConfig.isEnabled) {
        return { enabled: false, reason: 'SMTP is disabled in dashboard settings' };
      }

      const password = dbConfig.encryptedPass
        ? decryptSecret(dbConfig.encryptedPass, this.config.encryptionKey)
        : '';

      return {
        enabled: true,
        host: dbConfig.host,
        port: dbConfig.port,
        secure: dbConfig.secure,
        username: dbConfig.username,
        password,
        fromName: dbConfig.fromName,
        fromEmail: dbConfig.fromEmail,
      };
    }

    if (this.config.smtp.host) {
      return {
        enabled: true,
        host: this.config.smtp.host,
        port: this.config.smtp.port,
        secure: this.config.smtp.secure,
        username: this.config.smtp.user,
        password: this.config.smtp.pass,
        fromName: this.config.appName,
        fromEmail: this.config.smtp.from,
      };
    }

    return { enabled: false, reason: 'SMTP is not configured' };
  }

  createTransporter(
    smtp: Extract<ResolvedSmtpConfig, { enabled: true }>,
  ): Transporter {
    return nodemailer.createTransport({
      host: smtp.host,
      port: smtp.port,
      secure: smtp.secure,
      ...(smtp.username
        ? {
            auth: {
              user: smtp.username,
              pass: smtp.password,
            },
          }
        : {}),
    });
  }

  async testConnection(
    toEmail?: string,
  ): Promise<{ success: boolean; message: string }> {
    const resolved = await this.getResolvedSmtpConfig();
    if (!resolved.enabled) {
      throw new BadRequestException(resolved.reason);
    }

    const transporter = this.createTransporter(resolved);
    try {
      await transporter.verify();

      if (toEmail) {
        await transporter.sendMail({
          from: `"${resolved.fromName}" <${resolved.fromEmail}>`,
          to: toEmail,
          subject: `[${this.config.appName}] SMTP Test Email`,
          html: `<p>Your SMTP configuration for <strong>${this.config.appName}</strong> is working properly.</p>`,
        });
        return {
          success: true,
          message: `SMTP connection verified and test email sent to ${toEmail}`,
        };
      }

      return {
        success: true,
        message: 'SMTP connection verified successfully',
      };
    } catch (error) {
      const detail = error instanceof Error ? error.message : 'Unknown SMTP error';
      this.logger.warn(`SMTP test failed: ${detail}`);
      throw new BadRequestException(`SMTP connection failed: ${detail}`);
    }
  }
}
