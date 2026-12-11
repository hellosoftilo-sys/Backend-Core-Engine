import {
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import { appConfig } from '../../../../config/app.config.js';
import {
  NotificationChannel,
  type Prisma,
} from '../../../../generated/prisma/client.js';
import { PrismaService } from '../../../database/prisma.service.js';
import { QueryNotificationsDto } from '../dto/notifications.dto.js';
import { EmailTemplateService } from './email-template.service.js';
import { MailConfigService } from './mail-config.service.js';
import { WebPushService } from './web-push.service.js';

export type NotificationType = 'INFO' | 'SUCCESS' | 'WARNING' | 'ERROR';

export interface DispatchNotificationOptions {
  userId?: string;
  userIds?: string[];
  toEmail?: string;
  title: string;
  message: string;
  type?: NotificationType;
  link?: string;
  metadata?: Record<string, unknown>;
  channels?: NotificationChannel[];
  eventKey?: string;
  variables?: Record<string, string | number | boolean>;
  cc?: string[];
  bcc?: string[];
}

export interface DispatchResult {
  inAppCreated: number;
  pushSent: number;
  emailSent: boolean;
}

@Injectable()
export class NotificationService {
  private readonly logger = new Logger(NotificationService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly mailConfigService: MailConfigService,
    private readonly emailTemplateService: EmailTemplateService,
    private readonly webPushService: WebPushService,
    @Inject(appConfig.KEY)
    private readonly config: ConfigType<typeof appConfig>,
  ) {}

  /**
   * Unified notification dispatcher for any core/ or custom/ service.
   * Simultaneously fans out to In-App (PostgreSQL), Web Push (VAPID), and
   * Dashboard-configured SMTP Email with event-based multi-recipient routing.
   */
  async dispatch(options: DispatchNotificationOptions): Promise<DispatchResult> {
    const targetUserIds = this.resolveTargetUserIds(
      options.userId,
      options.userIds,
    );
    const channels =
      options.channels && options.channels.length > 0
        ? new Set(options.channels)
        : new Set<NotificationChannel>([
            NotificationChannel.IN_APP,
            NotificationChannel.EMAIL,
            NotificationChannel.PUSH,
          ]);

    const type: NotificationType = options.type ?? 'INFO';
    const result: DispatchResult = {
      inAppCreated: 0,
      pushSent: 0,
      emailSent: false,
    };

    const tasks: Promise<void>[] = [];

    if (channels.has(NotificationChannel.IN_APP) && targetUserIds.length > 0) {
      tasks.push(
        this.dispatchInApp(targetUserIds, {
          title: options.title,
          message: options.message,
          type,
          link: options.link,
          metadata: options.metadata,
        })
          .then((count) => {
            result.inAppCreated = count;
          })
          .catch((error: unknown) => {
            this.logger.error(
              `In-App notification dispatch failed: ${this.formatError(error)}`,
            );
          }),
      );
    }

    if (channels.has(NotificationChannel.PUSH) && targetUserIds.length > 0) {
      tasks.push(
        this.dispatchPush(targetUserIds, {
          title: options.title,
          body: options.message,
          type,
          url: options.link,
          data: options.metadata,
        })
          .then((sent) => {
            result.pushSent = sent;
          })
          .catch((error: unknown) => {
            this.logger.error(
              `Web Push dispatch failed: ${this.formatError(error)}`,
            );
          }),
      );
    }

    if (channels.has(NotificationChannel.EMAIL)) {
      tasks.push(
        this.dispatchEmail(targetUserIds, options)
          .then((sent) => {
            result.emailSent = sent;
          })
          .catch((error: unknown) => {
            this.logger.error(
              `Email notification dispatch failed: ${this.formatError(error)}`,
            );
          }),
      );
    }

    await Promise.allSettled(tasks);
    return result;
  }

  async findUserNotifications(userId: string, query: QueryNotificationsDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;

    const where: Prisma.NotificationWhereInput = {
      userId,
      ...(query.isRead !== undefined ? { isRead: query.isRead } : {}),
    };

    const [items, total, unreadCount] = await Promise.all([
      this.prisma.notification.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      this.prisma.notification.count({ where }),
      this.prisma.notification.count({
        where: { userId, isRead: false },
      }),
    ]);

    return {
      items,
      unreadCount,
      meta: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async getUnreadCount(userId: string): Promise<{ unreadCount: number }> {
    const unreadCount = await this.prisma.notification.count({
      where: { userId, isRead: false },
    });
    return { unreadCount };
  }

  async markAsRead(userId: string, notificationId: string) {
    const existing = await this.prisma.notification.findFirst({
      where: { id: notificationId, userId },
    });
    if (!existing) {
      throw new NotFoundException('Notification not found');
    }

    return this.prisma.notification.update({
      where: { id: notificationId },
      data: { isRead: true },
    });
  }

  async markAllAsRead(userId: string): Promise<{ updated: number }> {
    const result = await this.prisma.notification.updateMany({
      where: { userId, isRead: false },
      data: { isRead: true },
    });
    return { updated: result.count };
  }

  async deleteNotification(
    userId: string,
    notificationId: string,
  ): Promise<{ deleted: true; id: string }> {
    const existing = await this.prisma.notification.findFirst({
      where: { id: notificationId, userId },
    });
    if (!existing) {
      throw new NotFoundException('Notification not found');
    }

    await this.prisma.notification.delete({
      where: { id: notificationId },
    });
    return { deleted: true, id: notificationId };
  }

  private async dispatchInApp(
    userIds: string[],
    data: {
      title: string;
      message: string;
      type: NotificationType;
      link?: string;
      metadata?: Record<string, unknown>;
    },
  ): Promise<number> {
    const created = await this.prisma.notification.createMany({
      data: userIds.map((userId) => ({
        userId,
        title: data.title,
        message: data.message,
        type: data.type,
        link: data.link ?? null,
        metadata: (data.metadata ?? undefined) as
          | Prisma.InputJsonValue
          | undefined,
      })),
    });

    return created.count;
  }

  private async dispatchPush(
    userIds: string[],
    payload: {
      title: string;
      body: string;
      type: NotificationType;
      url?: string;
      data?: Record<string, unknown>;
    },
  ): Promise<number> {
    const results = await Promise.all(
      userIds.map((userId) => this.webPushService.sendToUser(userId, payload)),
    );
    return results.reduce((sum, item) => sum + item.sent, 0);
  }

  private async dispatchEmail(
    targetUserIds: string[],
    options: DispatchNotificationOptions,
  ): Promise<boolean> {
    const resolvedSmtp = await this.mailConfigService.getResolvedSmtpConfig();
    if (!resolvedSmtp.enabled) {
      this.logger.debug(`Skipping email dispatch: ${resolvedSmtp.reason}`);
      return false;
    }

    const userEmails =
      targetUserIds.length > 0
        ? (
            await this.prisma.user.findMany({
              where: { id: { in: targetUserIds } },
              select: { email: true },
            })
          ).map((u) => u.email)
        : [];

    const toSet = new Set<string>();
    if (options.toEmail) {
      toSet.add(options.toEmail.trim().toLowerCase());
    }
    for (const email of userEmails) {
      if (email) toSet.add(email.trim().toLowerCase());
    }

    const ccSet = new Set<string>(
      (options.cc ?? []).map((e) => e.trim().toLowerCase()).filter(Boolean),
    );
    const bccSet = new Set<string>(
      (options.bcc ?? []).map((e) => e.trim().toLowerCase()).filter(Boolean),
    );

    let subject = options.title;
    let html = this.buildFallbackHtml(options);

    if (options.eventKey) {
      const template = await this.emailTemplateService.findByEventKey(
        options.eventKey,
      );

      if (template) {
        if (!template.isActive) {
          this.logger.debug(
            `Email template "${options.eventKey}" is inactive; skipping email dispatch.`,
          );
          return false;
        }

        const rendered = this.emailTemplateService.renderTemplate(template, {
          title: options.title,
          message: options.message,
          link: options.link ?? this.config.frontendUrl,
          ...options.variables,
        });

        subject = rendered.subject;
        html = rendered.bodyHtml;

        for (const email of rendered.recipientEmails) toSet.add(email);
        for (const email of rendered.ccEmails) ccSet.add(email);
        for (const email of rendered.bccEmails) bccSet.add(email);
      }
    }

    const to = Array.from(toSet);
    const cc = Array.from(ccSet);
    const bcc = Array.from(bccSet);

    if (to.length === 0 && cc.length === 0 && bcc.length === 0) {
      this.logger.debug('No email recipients resolved; skipping email dispatch.');
      return false;
    }

    const transporter = this.mailConfigService.createTransporter(resolvedSmtp);
    await transporter.sendMail({
      from: `"${resolvedSmtp.fromName}" <${resolvedSmtp.fromEmail}>`,
      to: to.length > 0 ? to : undefined,
      cc: cc.length > 0 ? cc : undefined,
      bcc: bcc.length > 0 ? bcc : undefined,
      subject,
      html,
    });

    return true;
  }

  private buildFallbackHtml(options: DispatchNotificationOptions): string {
    const linkHtml = options.link
      ? `<p style="margin-top: 20px;"><a href="${this.escapeHtml(options.link)}" style="display:inline-block;background:#111827;color:#ffffff;padding:10px 18px;border-radius:6px;text-decoration:none;">View Details</a></p>`
      : '';

    return `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; color: #111827;">
        <h2 style="margin-bottom: 12px;">${this.escapeHtml(options.title)}</h2>
        <p style="line-height: 1.5;">${this.escapeHtml(options.message)}</p>
        ${linkHtml}
        <p style="color: #6b7280; font-size: 12px; margin-top: 24px;">
          Sent by ${this.escapeHtml(this.config.appName)}
        </p>
      </div>
    `;
  }

  private resolveTargetUserIds(userId?: string, userIds?: string[]): string[] {
    const set = new Set<string>();
    if (userId) set.add(userId);
    if (userIds) {
      for (const id of userIds) {
        if (id) set.add(id);
      }
    }
    return Array.from(set);
  }

  private escapeHtml(value: string): string {
    return value
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  private formatError(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
  }
}
