import { BadRequestException, Controller, Get, Query } from '@nestjs/common';
import {
  type AuthenticatedUser,
  CurrentUser,
  ResponseMessage,
} from '../../common/decorators/index.js';
import {
  type DashboardScope,
  DashboardService,
} from './dashboard.service.js';

@Controller('dashboard')
export class DashboardController {
  constructor(private readonly dashboardService: DashboardService) {}

  @Get('stats')
  @ResponseMessage('Dashboard statistics fetched successfully')
  async getStats(
    @CurrentUser() user: AuthenticatedUser,
    @Query('scope') scope?: string,
  ) {
    if (scope !== undefined && scope !== 'admin' && scope !== 'user') {
      throw new BadRequestException('scope must be either "admin" or "user"');
    }
    return this.dashboardService.getStats(
      user,
      scope as DashboardScope | undefined,
    );
  }
}
