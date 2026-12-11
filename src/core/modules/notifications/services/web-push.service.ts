import { Inject, Injectable, Logger } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import * as webPush from 'web-push';
import { appConfig } from '../../../../config/app.config.js';
import { PrismaService } from '../../../database/prisma.service.js';
import { SubscribePushDto } from '../dto/notifications.dto.js';

export interface WebPushPayload {
  title: string;
  body: string;
  type?: string;
  url?: string;
  data?: Record<string, unknown>;
}

export interface WebPushSendResult {
  sent: number;
  failed: number;
  removedExpired: number;
}

@Injectable()
export class WebPushService {
  private readonly logger = new Logger(WebPushService.name);
  private readonly isConfigured: boolean;

  constructor(
    private readonly prisma: PrismaService,
    @Inject(appConfig.KEY)
    private readonly config: ConfigType<typeof appConfig>,
  ) {
    const { publicKey, privateKey, subject } = this.config.vapid;
    if (publicKey && privateKey) {
      webPush.setVapidDetails(subject, publicKey, privateKey);
      this.isConfigured = true;
    } else {
      this.isConfigured = false;
      this.logger.warn(
        'VAPID_PUBLIC_KEY or VAPID_PRIVATE_KEY is not configured; Web Push delivery is disabled.',
      );
    }
  }

  getVapidPublicKey(): { publicKey: string; isConfigured: boolean } {
    return {
      publicKey: this.config.vapid.publicKey,
      isConfigured: this.isConfigured,
    };
  }

  async subscribe(
    userId: string,
    dto: SubscribePushDto,
    userAgent?: string,
  ) {
    return this.prisma.pushSubscription.upsert({
      where: { endpoint: dto.endpoint },
      create: {
        userId,
        endpoint: dto.endpoint,
        p256dh: dto.keys.p256dh,
        auth: dto.keys.auth,
        userAgent: userAgent ?? null,
      },
      update: {
        userId,
        p256dh: dto.keys.p256dh,
        auth: dto.keys.auth,
        userAgent: userAgent ?? null,
      },
    });
  }

  async unsubscribe(
    userId: string,
    endpoint: string,
  ): Promise<{ removed: number }> {
    const result = await this.prisma.pushSubscription.deleteMany({
      where: { userId, endpoint },
    });
    return { removed: result.count };
  }

  async sendToUser(
    userId: string,
    payload: WebPushPayload,
  ): Promise<WebPushSendResult> {
    if (!this.isConfigured) {
      return { sent: 0, failed: 0, removedExpired: 0 };
    }

    const subscriptions = await this.prisma.pushSubscription.findMany({
      where: { userId },
    });

    if (subscriptions.length === 0) {
      return { sent: 0, failed: 0, removedExpired: 0 };
    }

    const serializedPayload = JSON.stringify({
      title: payload.title,
      body: payload.body,
      type: payload.type ?? 'INFO',
      url: payload.url ?? '/',
      data: payload.data ?? {},
    });

    let sent = 0;
    let failed = 0;
    const expiredIds: string[] = [];

    const results = await Promise.allSettled(
      subscriptions.map(async (sub) => {
        try {
          await webPush.sendNotification(
            {
              endpoint: sub.endpoint,
              keys: {
                p256dh: sub.p256dh,
                auth: sub.auth,
              },
            },
            serializedPayload,
          );
          sent += 1;
        } catch (error: unknown) {
          failed += 1;
          const statusCode =
            typeof error === 'object' && error !== null && 'statusCode' in error
              ? Number((error as { statusCode?: unknown }).statusCode)
              : undefined;

          if (statusCode === 404 || statusCode === 410) {
            expiredIds.push(sub.id);
          } else {
            const detail =
              error instanceof Error ? error.message : 'Unknown push error';
            this.logger.warn(
              `Web Push failed for subscription ${sub.id}: ${detail}`,
            );
          }
        }
      }),
    );

    void results;

    if (expiredIds.length > 0) {
      await this.prisma.pushSubscription.deleteMany({
        where: { id: { in: expiredIds } },
      });
      this.logger.log(
        `Removed ${expiredIds.length} expired push subscription(s) for user ${userId}`,
      );
    }

    return {
      sent,
      failed,
      removedExpired: expiredIds.length,
    };
  }
}
