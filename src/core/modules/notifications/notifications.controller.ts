import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  type AuthenticatedUser,
  CurrentUser,
  ResponseMessage,
} from '../../common/decorators/index.js';
import {
  QueryNotificationsDto,
  SubscribePushDto,
  UnsubscribePushDto,
} from './dto/notifications.dto.js';
import { NotificationService } from './services/notification.service.js';
import { WebPushService } from './services/web-push.service.js';

@Controller('notifications')
export class NotificationsController {
  constructor(
    private readonly notificationService: NotificationService,
    private readonly webPushService: WebPushService,
  ) {}

  @Get()
  @ResponseMessage('Notifications fetched successfully')
  async findAll(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: QueryNotificationsDto,
  ) {
    return this.notificationService.findUserNotifications(user.id, query);
  }

  @Get('unread-count')
  @ResponseMessage('Unread notification count fetched successfully')
  async getUnreadCount(@CurrentUser() user: AuthenticatedUser) {
    return this.notificationService.getUnreadCount(user.id);
  }

  @Patch('read-all')
  @ResponseMessage('All notifications marked as read')
  async markAllAsRead(@CurrentUser() user: AuthenticatedUser) {
    return this.notificationService.markAllAsRead(user.id);
  }

  @Get('push/vapid-public-key')
  @ResponseMessage('VAPID public key fetched successfully')
  getVapidPublicKey() {
    return this.webPushService.getVapidPublicKey();
  }

  @Post('push/subscribe')
  @HttpCode(HttpStatus.CREATED)
  @ResponseMessage('Push subscription saved successfully')
  async subscribePush(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: SubscribePushDto,
    @Headers('user-agent') userAgent?: string,
  ) {
    return this.webPushService.subscribe(user.id, dto, userAgent);
  }

  @Delete('push/unsubscribe')
  @ResponseMessage('Push subscription removed successfully')
  async unsubscribePush(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UnsubscribePushDto,
  ) {
    return this.webPushService.unsubscribe(user.id, dto.endpoint);
  }

  @Patch(':id/read')
  @ResponseMessage('Notification marked as read')
  async markAsRead(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.notificationService.markAsRead(user.id, id);
  }

  @Delete(':id')
  @ResponseMessage('Notification deleted successfully')
  async deleteNotification(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.notificationService.deleteNotification(user.id, id);
  }
}
