import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as webPush from 'web-push';
import type { AppConfig } from '../../../../config/app.config.js';
import { WebPushService } from './web-push.service.js';

vi.mock('web-push', () => ({
  setVapidDetails: vi.fn(),
  sendNotification: vi.fn(),
}));

describe('WebPushService', () => {
  const mockPrisma = {
    pushSubscription: {
      upsert: vi.fn(),
      deleteMany: vi.fn(),
      findMany: vi.fn(),
    },
  };

  const mockConfig = {
    vapid: {
      publicKey: 'test-public-key',
      privateKey: 'test-private-key',
      subject: 'mailto:admin@fde-core.local',
    },
  } as unknown as AppConfig;

  let service: WebPushService;

  beforeEach(() => {
    vi.clearAllMocks();
    service = new WebPushService(mockPrisma as never, mockConfig);
  });

  it('configures VAPID details on initialization', () => {
    expect(webPush.setVapidDetails).toHaveBeenCalledWith(
      'mailto:admin@fde-core.local',
      'test-public-key',
      'test-private-key',
    );
    expect(service.getVapidPublicKey()).toEqual({
      publicKey: 'test-public-key',
      isConfigured: true,
    });
  });

  it('sends push notifications and removes expired 410 subscriptions', async () => {
    mockPrisma.pushSubscription.findMany.mockResolvedValue([
      {
        id: 'sub-valid',
        endpoint: 'https://push.example/valid',
        p256dh: 'p1',
        auth: 'a1',
      },
      {
        id: 'sub-expired',
        endpoint: 'https://push.example/expired',
        p256dh: 'p2',
        auth: 'a2',
      },
    ]);

    vi.mocked(webPush.sendNotification)
      .mockResolvedValueOnce({} as never)
      .mockRejectedValueOnce({ statusCode: 410 });

    const result = await service.sendToUser('user-1', {
      title: 'Hello',
      body: 'World',
      url: '/dashboard',
    });

    expect(result).toEqual({ sent: 1, failed: 1, removedExpired: 1 });
    expect(mockPrisma.pushSubscription.deleteMany).toHaveBeenCalledWith({
      where: { id: { in: ['sub-expired'] } },
    });
  });
});
