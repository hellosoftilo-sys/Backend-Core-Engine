import { ForbiddenException, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { describe, expect, it } from 'vitest';
import { Role, UserStatus } from '../../../generated/prisma/client.js';
import { RolesGuard } from './roles.guard.js';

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
              name: 'Test',
              role: userRole,
              status: UserStatus.ACTIVE,
              mustChangePassword: false,
            }
          : undefined,
      }),
    }),
  } as unknown as ExecutionContext;
}

describe('RolesGuard', () => {
  it('allows access when no roles metadata is defined', () => {
    const reflector = {
      getAllAndOverride: () => undefined,
    } as unknown as Reflector;
    const guard = new RolesGuard(reflector);
    expect(guard.canActivate(createContext(Role.USER))).toBe(true);
  });

  it('allows access when user has a required role', () => {
    const reflector = {
      getAllAndOverride: (key: string) =>
        key === 'roles' ? [Role.SUPER_ADMIN, Role.ADMIN] : false,
    } as unknown as Reflector;
    const guard = new RolesGuard(reflector);
    expect(guard.canActivate(createContext(Role.ADMIN))).toBe(true);
  });

  it('throws ForbiddenException when user lacks required role', () => {
    const reflector = {
      getAllAndOverride: (key: string) =>
        key === 'roles' ? [Role.SUPER_ADMIN] : false,
    } as unknown as Reflector;
    const guard = new RolesGuard(reflector);
    expect(() => guard.canActivate(createContext(Role.USER))).toThrow(
      ForbiddenException,
    );
  });
});
