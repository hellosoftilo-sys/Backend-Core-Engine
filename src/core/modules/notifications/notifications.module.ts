import { Global, Module } from '@nestjs/common';
import { NotificationsAdminController } from './notifications-admin.controller.js';
import { NotificationsController } from './notifications.controller.js';
import { EmailTemplateService } from './services/email-template.service.js';
import { MailConfigService } from './services/mail-config.service.js';
import { NotificationService } from './services/notification.service.js';
import { WebPushService } from './services/web-push.service.js';

@Global()
@Module({
  controllers: [NotificationsController, NotificationsAdminController],
  providers: [
    MailConfigService,
    EmailTemplateService,
    WebPushService,
    NotificationService,
  ],
  exports: [
    NotificationService,
    MailConfigService,
    EmailTemplateService,
    WebPushService,
  ],
})
export class NotificationsModule {}
