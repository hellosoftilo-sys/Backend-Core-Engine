import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppConfig } from '../../../../config/app.config.js';
import { NotificationChannel } from '../../../../generated/prisma/client.js';
import { EmailTemplateService } from './email-template.service.js';
import { NotificationService } from './notification.service.js';

describe('NotificationService', () => {
  const mockPrisma = {
    notification: {
      createMany: vi.fn(),
      findMany: vi.fn(),
      count: vi.fn(),
      findFirst: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
      delete: vi.fn(),
    },
    user: {
      findMany: vi.fn(),
    },
    emailTemplate: {
      findUnique: vi.fn(),
    },
  };

  const mockSendMail = vi.fn();
  const mockMailConfigService = {
    getResolvedSmtpConfig: vi.fn(),
    createTransporter: vi.fn(() => ({ sendMail: mockSendMail })),
  };

  const mockWebPushService = {
    sendToUser: vi.fn(),
  };

  const mockConfig = {
    appName: 'FDE Core Engine',
    frontendUrl: 'http://localhost:3001',
  } as unknown as AppConfig;

  let emailTemplateService: EmailTemplateService;
  let service: NotificationService;

  beforeEach(() => {
    vi.clearAllMocks();
    emailTemplateService = new EmailTemplateService(
      mockPrisma as never,
      mockConfig,
    );
    service = new NotificationService(
      mockPrisma as never,
      mockMailConfigService as never,
      emailTemplateService,
      mockWebPushService as never,
      mockConfig,
    );
  });

  it('dispatches IN_APP, PUSH, and templated EMAIL with multi-recipient routing', async () => {
    mockPrisma.notification.createMany.mockResolvedValue({ count: 1 });
    mockWebPushService.sendToUser.mockResolvedValue({
      sent: 2,
      failed: 0,
      removedExpired: 0,
    });
    mockMailConfigService.getResolvedSmtpConfig.mockResolvedValue({
      enabled: true,
      host: 'smtp.example.com',
      port: 587,
      secure: false,
      username: 'apikey',
      password: 'secret',
      fromName: 'FDE Core',
      fromEmail: 'noreply@example.com',
    });
    mockPrisma.user.findMany.mockResolvedValue([
      { email: 'user@example.com' },
    ]);
    mockPrisma.emailTemplate.findUnique.mockResolvedValue({
      id: 'tpl-1',
      eventKey: 'ORDER_CREATED',
      name: 'Order Created',
      subject: 'Order #{{orderId}} for {{appName}}',
      bodyHtml: '<p>Hi {{userName}}, order {{orderId}} is ready.</p>',
      variables: ['orderId', 'userName'],
      isActive: true,
      recipientEmails: ['ops@example.com'],
      ccEmails: ['manager@example.com'],
      bccEmails: ['audit@example.com'],
      updatedAt: new Date(),
    });
    mockSendMail.mockResolvedValue({ messageId: 'msg-1' });

    const result = await service.dispatch({
      userId: 'user-1',
      title: 'Order Created',
      message: 'Your order is confirmed',
      type: 'SUCCESS',
      link: '/orders/42',
      eventKey: 'ORDER_CREATED',
      variables: { orderId: '42', userName: 'Alice' },
      cc: ['extra-cc@example.com'],
    });

    expect(result).toEqual({
      inAppCreated: 1,
      pushSent: 2,
      emailSent: true,
    });

    expect(mockPrisma.notification.createMany).toHaveBeenCalledTimes(1);
    expect(mockWebPushService.sendToUser).toHaveBeenCalledWith('user-1', {
      title: 'Order Created',
      body: 'Your order is confirmed',
      type: 'SUCCESS',
      url: '/orders/42',
      data: undefined,
    });
    expect(mockSendMail).toHaveBeenCalledWith({
      from: '"FDE Core" <noreply@example.com>',
      to: ['user@example.com', 'ops@example.com'],
      cc: ['extra-cc@example.com', 'manager@example.com'],
      bcc: ['audit@example.com'],
      subject: 'Order #42 for FDE Core Engine',
      html: '<p>Hi Alice, order 42 is ready.</p>',
    });
  });

  it('continues IN_APP and PUSH even if EMAIL channel fails', async () => {
    mockPrisma.notification.createMany.mockResolvedValue({ count: 1 });
    mockWebPushService.sendToUser.mockResolvedValue({
      sent: 1,
      failed: 0,
      removedExpired: 0,
    });
    mockMailConfigService.getResolvedSmtpConfig.mockRejectedValue(
      new Error('SMTP decrypt failure'),
    );

    const result = await service.dispatch({
      userId: 'user-1',
      title: 'Alert',
      message: 'Check system',
    });

    expect(result).toEqual({
      inAppCreated: 1,
      pushSent: 1,
      emailSent: false,
    });
  });

  it('respects explicit channel selection', async () => {
    mockPrisma.notification.createMany.mockResolvedValue({ count: 1 });

    const result = await service.dispatch({
      userId: 'user-1',
      title: 'In-App Only',
      message: 'Hello',
      channels: [NotificationChannel.IN_APP],
    });

    expect(result).toEqual({
      inAppCreated: 1,
      pushSent: 0,
      emailSent: false,
    });
    expect(mockWebPushService.sendToUser).not.toHaveBeenCalled();
    expect(mockMailConfigService.getResolvedSmtpConfig).not.toHaveBeenCalled();
  });
});
