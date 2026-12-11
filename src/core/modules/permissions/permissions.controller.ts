import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Put,
  Query,
} from '@nestjs/common';
import { Role } from '../../../generated/prisma/client.js';
import {
  type AuthenticatedUser,
  CurrentUser,
  ResponseMessage,
  Roles,
} from '../../common/decorators/index.js';
import {
  AssignUserRoleDto,
  QueryPermissionsDto,
  SetUserOverridesDto,
} from './dto/permissions.dto.js';
import { PermissionsService } from './permissions.service.js';

@Controller('permissions')
export class PermissionsController {
  constructor(private readonly permissionsService: PermissionsService) {}

  @Get('me')
  @ResponseMessage('Effective permissions fetched successfully')
  async getMyPermissions(@CurrentUser() user: AuthenticatedUser) {
    return this.permissionsService.getEffectivePermissions(user.id);
  }

  @Get()
  @Roles(Role.SUPER_ADMIN, Role.ADMIN)
  @ResponseMessage('Permissions fetched successfully')
  async listPermissions(@Query() query: QueryPermissionsDto) {
    return this.permissionsService.listPermissions(query);
  }

  @Get('users/:userId')
  @Roles(Role.SUPER_ADMIN, Role.ADMIN)
  @ResponseMessage('User permissions fetched successfully')
  async getUserPermissions(@Param('userId', ParseUUIDPipe) userId: string) {
    return this.permissionsService.getEffectivePermissions(userId);
  }

  @Put('users/:userId/role')
  @Roles(Role.SUPER_ADMIN, Role.ADMIN)
  @ResponseMessage('User custom role updated successfully')
  async assignUserRole(
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body() dto: AssignUserRoleDto,
  ) {
    return this.permissionsService.assignUserRole(userId, dto.customRoleId);
  }

  @Put('users/:userId/overrides')
  @Roles(Role.SUPER_ADMIN, Role.ADMIN)
  @ResponseMessage('User permission overrides updated successfully')
  async setUserOverrides(
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body() dto: SetUserOverridesDto,
  ) {
    return this.permissionsService.setUserOverrides(userId, dto);
  }

  @Delete('users/:userId/overrides/:permissionId')
  @Roles(Role.SUPER_ADMIN, Role.ADMIN)
  @HttpCode(HttpStatus.OK)
  @ResponseMessage('User permission override removed successfully')
  async removeUserOverride(
    @Param('userId', ParseUUIDPipe) userId: string,
    @Param('permissionId', ParseUUIDPipe) permissionId: string,
  ) {
    return this.permissionsService.removeUserOverride(userId, permissionId);
  }
}
