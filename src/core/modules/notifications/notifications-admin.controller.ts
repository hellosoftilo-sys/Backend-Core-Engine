import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
} from '@nestjs/common';
import { Role } from '../../../generated/prisma/client.js';
import { ResponseMessage, Roles } from '../../common/decorators/index.js';
import {
  CreateEmailTemplateDto,
  UpdateEmailTemplateDto,
} from './dto/email-template.dto.js';
import {
  TestMailConnectionDto,
  UpdateMailConfigDto,
} from './dto/mail-config.dto.js';
import { AdminDispatchNotificationDto } from './dto/notifications.dto.js';
import { EmailTemplateService } from './services/email-template.service.js';
import { MailConfigService } from './services/mail-config.service.js';
import { NotificationService } from './services/notification.service.js';

@Controller('admin/notifications')
@Roles(Role.SUPER_ADMIN, Role.ADMIN)
export class NotificationsAdminController {
  constructor(
    private readonly mailConfigService: MailConfigService,
    private readonly emailTemplateService: EmailTemplateService,
    private readonly notificationService: NotificationService,
  ) {}

  @Get('mail-config')
  @ResponseMessage('Mail configuration fetched successfully')
  async getMailConfig() {
    return this.mailConfigService.getMaskedConfig();
  }

  @Put('mail-config')
  @ResponseMessage('Mail configuration saved successfully')
  async updateMailConfig(@Body() dto: UpdateMailConfigDto) {
    return this.mailConfigService.upsertConfig(dto);
  }

  @Post('mail-config/test')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage('SMTP connection test completed')
  async testMailConnection(@Body() dto: TestMailConnectionDto) {
    return this.mailConfigService.testConnection(dto.toEmail);
  }

  @Get('templates')
  @ResponseMessage('Email templates fetched successfully')
  async listTemplates() {
    return this.emailTemplateService.findAll();
  }

  @Get('templates/:id')
  @ResponseMessage('Email template fetched successfully')
  async getTemplate(@Param('id', ParseUUIDPipe) id: string) {
    return this.emailTemplateService.findById(id);
  }

  @Post('templates')
  @HttpCode(HttpStatus.CREATED)
  @ResponseMessage('Email template created successfully')
  async createTemplate(@Body() dto: CreateEmailTemplateDto) {
    return this.emailTemplateService.create(dto);
  }

  @Patch('templates/:id')
  @ResponseMessage('Email template updated successfully')
  async updateTemplate(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateEmailTemplateDto,
  ) {
    return this.emailTemplateService.update(id, dto);
  }

  @Delete('templates/:id')
  @ResponseMessage('Email template deleted successfully')
  async deleteTemplate(@Param('id', ParseUUIDPipe) id: string) {
    return this.emailTemplateService.remove(id);
  }

  @Post('dispatch')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage('Notification dispatched successfully')
  async dispatchNotification(@Body() dto: AdminDispatchNotificationDto) {
    return this.notificationService.dispatch(dto);
  }
}
