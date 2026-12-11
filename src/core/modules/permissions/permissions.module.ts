import { Global, Module } from '@nestjs/common';
import { DiscoveryModule } from '@nestjs/core';
import { PermissionDiscoveryService } from './permission-discovery.service.js';
import { PermissionsController } from './permissions.controller.js';
import { PermissionsGuard } from './permissions.guard.js';
import { PermissionsService } from './permissions.service.js';
import { RolesController } from './roles.controller.js';

@Global()
@Module({
  imports: [DiscoveryModule],
  controllers: [PermissionsController, RolesController],
  providers: [
    PermissionsService,
    PermissionDiscoveryService,
    PermissionsGuard,
  ],
  exports: [PermissionsService, PermissionDiscoveryService, PermissionsGuard],
})
export class PermissionsModule {}
