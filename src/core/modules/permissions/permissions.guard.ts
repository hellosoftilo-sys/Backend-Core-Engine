import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Role } from '../../../generated/prisma/client.js';
import {
  type AuthenticatedUser,
  IS_PUBLIC_KEY,
  PERMISSIONS_KEY,
} from '../../common/decorators/index.js';
import { PermissionsService } from './permissions.service.js';

@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly permissionsService: PermissionsService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (isPublic) {
      return true;
    }

    const requiredPermissions = this.reflector.getAllAndOverride<
      string[] | undefined
    >(PERMISSIONS_KEY, [context.getHandler(), context.getClass()]);

    if (!requiredPermissions || requiredPermissions.length === 0) {
      return true;
    }

    const request = context
      .switchToHttp()
      .getRequest<{ user?: AuthenticatedUser }>();
    const user = request.user;

    if (!user) {
      throw new ForbiddenException('Insufficient permissions for this resource');
    }

    if (user.role === Role.SUPER_ADMIN) {
      return true;
    }

    const allowed = await this.permissionsService.hasAllPermissions(
      user.id,
      requiredPermissions,
    );

    if (!allowed) {
      throw new ForbiddenException('Insufficient permissions for this resource');
    }

    return true;
  }
}
