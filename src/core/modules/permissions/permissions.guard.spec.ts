import { ForbiddenException, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { describe, expect, it, vi } from 'vitest';
import { Role, UserStatus } from '../../../generated/prisma/client.js';
import { IS_PUBLIC_KEY, PERMISSIONS_KEY } from '../../common/decorators/index.js';
import { PermissionsGuard } from './permissions.guard.js';
import type { PermissionsService } from './permissions.service.js';

function createContext(userRole?: Role): ExecutionContext {
  return {
    getHandler: () => ({}),
    getClass: () => ({}),
    switchToHttp: () => ({
      getRequest: () => ({
        user: userRole
          ? {
              id: 'user-1',
              email: 'test@example.com',
              name: 'Test User',
              role: userRole,
              customRoleId: null,
              status: UserStatus.ACTIVE,
              mustChangePassword: false,
            }
          : undefined,
      }),
    }),
  } as unknown as ExecutionContext;
}

describe('PermissionsGuard', () => {
  it('allows access on @Public() routes without checking permissions', async () => {
    const reflector = {
      getAllAndOverride: (key: string) =>
        key === IS_PUBLIC_KEY ? true : ['users.view'],
    } as unknown as Reflector;
    const permissionsService = {
      hasAllPermissions: vi.fn(),
    } as unknown as PermissionsService;

    const guard = new PermissionsGuard(reflector, permissionsService);

    await expect(guard.canActivate(createContext())).resolves.toBe(true);
    expect(permissionsService.hasAllPermissions).not.toHaveBeenCalled();
  });

  it('allows access when no @RequirePermissions metadata is present', async () => {
    const reflector = {
      getAllAndOverride: () => undefined,
    } as unknown as Reflector;
    const permissionsService = {
      hasAllPermissions: vi.fn(),
    } as unknown as PermissionsService;

    const guard = new PermissionsGuard(reflector, permissionsService);

    await expect(guard.canActivate(createContext(Role.USER))).resolves.toBe(true);
    expect(permissionsService.hasAllPermissions).not.toHaveBeenCalled();
  });

  it('bypasses permission lookup for SUPER_ADMIN', async () => {
    const reflector = {
      getAllAndOverride: (key: string) =>
        key === PERMISSIONS_KEY ? ['users.delete'] : false,
    } as unknown as Reflector;
    const permissionsService = {
      hasAllPermissions: vi.fn(),
    } as unknown as PermissionsService;

    const guard = new PermissionsGuard(reflector, permissionsService);

    await expect(
      guard.canActivate(createContext(Role.SUPER_ADMIN)),
    ).resolves.toBe(true);
    expect(permissionsService.hasAllPermissions).not.toHaveBeenCalled();
  });

  it('allows access when PermissionsService confirms all required permissions', async () => {
    const reflector = {
      getAllAndOverride: (key: string) =>
        key === PERMISSIONS_KEY ? ['sales.create'] : false,
    } as unknown as Reflector;
    const permissionsService = {
      hasAllPermissions: vi.fn().mockResolvedValue(true),
    } as unknown as PermissionsService;

    const guard = new PermissionsGuard(reflector, permissionsService);

    await expect(guard.canActivate(createContext(Role.USER))).resolves.toBe(true);
    expect(permissionsService.hasAllPermissions).toHaveBeenCalledWith('user-1', [
      'sales.create',
    ]);
  });

  it('throws ForbiddenException when user lacks required permissions or is missing', async () => {
    const reflector = {
      getAllAndOverride: (key: string) =>
        key === PERMISSIONS_KEY ? ['sales.delete'] : false,
    } as unknown as Reflector;
    const permissionsService = {
      hasAllPermissions: vi.fn().mockResolvedValue(false),
    } as unknown as PermissionsService;

    const guard = new PermissionsGuard(reflector, permissionsService);

    await expect(guard.canActivate(createContext(Role.USER))).rejects.toThrow(
      ForbiddenException,
    );
    await expect(guard.canActivate(createContext())).rejects.toThrow(
      ForbiddenException,
    );
  });
});
