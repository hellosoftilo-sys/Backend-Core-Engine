import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { Role } from '../../../generated/prisma/client.js';
import { ResponseMessage, Roles } from '../../common/decorators/index.js';
import { AuditLogService } from './audit-log.service.js';
import { QueryAuditLogsDto } from './dto/audit-log.dto.js';

@Controller('audit-logs')
@Roles(Role.SUPER_ADMIN, Role.ADMIN)
export class AuditLogController {
  constructor(private readonly auditLogService: AuditLogService) {}

  @Get()
  @ResponseMessage('Audit logs fetched successfully')
  async findAll(@Query() query: QueryAuditLogsDto) {
    return this.auditLogService.findAll(query);
  }

  @Get('entities')
  @ResponseMessage('Audit log entities fetched successfully')
  async getEntities() {
    return this.auditLogService.getEntities();
  }

  @Get(':id')
  @ResponseMessage('Audit log fetched successfully')
  async findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.auditLogService.findOne(id);
  }
}
