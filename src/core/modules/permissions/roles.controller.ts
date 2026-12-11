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
  CreateCustomRoleDto,
  SetRolePermissionsDto,
  UpdateCustomRoleDto,
} from './dto/permissions.dto.js';
import { PermissionsService } from './permissions.service.js';

@Controller('roles')
@Roles(Role.SUPER_ADMIN, Role.ADMIN)
export class RolesController {
  constructor(private readonly permissionsService: PermissionsService) {}

  @Get()
  @ResponseMessage('Custom roles fetched successfully')
  async listRoles() {
    return this.permissionsService.listRoles();
  }

  @Get(':id')
  @ResponseMessage('Custom role fetched successfully')
  async getRole(@Param('id', ParseUUIDPipe) id: string) {
    return this.permissionsService.getRole(id);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ResponseMessage('Custom role created successfully')
  async createRole(@Body() dto: CreateCustomRoleDto) {
    return this.permissionsService.createRole(dto);
  }

  @Patch(':id')
  @ResponseMessage('Custom role updated successfully')
  async updateRole(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCustomRoleDto,
  ) {
    return this.permissionsService.updateRole(id, dto);
  }

  @Put(':id/permissions')
  @ResponseMessage('Role permissions updated successfully')
  async setRolePermissions(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SetRolePermissionsDto,
  ) {
    return this.permissionsService.setRolePermissions(id, dto);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage('Custom role deleted successfully')
  async deleteRole(@Param('id', ParseUUIDPipe) id: string) {
    await this.permissionsService.deleteRole(id);
    return null;
  }
}
