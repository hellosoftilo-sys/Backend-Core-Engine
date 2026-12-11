import { type CallHandler, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { firstValueFrom, of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { AuditLogInterceptor } from './audit-log.interceptor.js';
import type { AuditLogService } from './audit-log.service.js';

describe('AuditLogInterceptor', () => {
  const createContext = (
    method: string,
    originalUrl: string,
    body?: Record<string, unknown>,
    params?: Record<string, string>,
  ): ExecutionContext =>
    ({
      getType: () => 'http',
      getHandler: () => ({}),
      getClass: () => ({}),
      switchToHttp: () => ({
        getRequest: () => ({
          method,
          originalUrl,
          url: originalUrl,
          body: body ?? {},
          params: params ?? {},
          headers: { 'user-agent': 'vitest' },
          ip: '127.0.0.1',
          user: {
            id: 'actor-1',
            email: 'admin@fde-core.local',
          },
        }),
        getResponse: () => ({
          statusCode: 201,
        }),
      }),
    }) as unknown as ExecutionContext;

  it('skips non-mutating GET requests', async () => {
    const reflector = {
      getAllAndOverride: vi.fn().mockReturnValue(undefined),
    } as unknown as Reflector;
    const auditService = {
      record: vi.fn().mockResolvedValue(undefined),
    } as unknown as AuditLogService;

    const interceptor = new AuditLogInterceptor(reflector, auditService);
    const next: CallHandler = { handle: () => of({ ok: true }) };

    await firstValueFrom(
      interceptor.intercept(createContext('GET', '/api/v1/users'), next),
    );

    expect(auditService.record).not.toHaveBeenCalled();
  });

  it('records mutating POST requests with inferred entity and entityId', async () => {
    const reflector = {
      getAllAndOverride: vi.fn().mockReturnValue(undefined),
    } as unknown as Reflector;
    const auditService = {
      record: vi.fn().mockResolvedValue(undefined),
    } as unknown as AuditLogService;

    const interceptor = new AuditLogInterceptor(reflector, auditService);
    const next: CallHandler = {
      handle: () => of({ id: 'user-99', name: 'Alice' }),
    };

    await firstValueFrom(
      interceptor.intercept(
        createContext('POST', '/api/v1/users/invite', {
          name: 'Alice',
          email: 'alice@example.com',
        }),
        next,
      ),
    );

    expect(auditService.record).toHaveBeenCalledWith(
      expect.objectContaining({
        actorId: 'actor-1',
        actorEmail: 'admin@fde-core.local',
        action: 'POST',
        entity: 'users',
        entityId: 'user-99',
        method: 'POST',
        path: '/api/v1/users/invite',
        statusCode: 201,
      }),
    );
  });

  it('skips routes decorated with @SkipAudit()', async () => {
    const reflector = {
      getAllAndOverride: vi.fn().mockReturnValueOnce(true),
    } as unknown as Reflector;
    const auditService = {
      record: vi.fn().mockResolvedValue(undefined),
    } as unknown as AuditLogService;

    const interceptor = new AuditLogInterceptor(reflector, auditService);
    const next: CallHandler = { handle: () => of({ ok: true }) };

    await firstValueFrom(
      interceptor.intercept(createContext('POST', '/api/v1/auth/refresh-token'), next),
    );

    expect(auditService.record).not.toHaveBeenCalled();
  });
});
