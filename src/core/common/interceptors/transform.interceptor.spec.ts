import { type CallHandler, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { firstValueFrom, of } from 'rxjs';
import { describe, expect, it } from 'vitest';
import { TransformInterceptor } from './transform.interceptor.js';

describe('TransformInterceptor', () => {
  const reflector = {
    getAllAndOverride: () => 'Custom success',
  } as unknown as Reflector;

  const ctx = {
    getHandler: () => ({}),
    getClass: () => ({}),
  } as unknown as ExecutionContext;

  it('wraps plain objects into standard API response envelope', async () => {
    const interceptor = new TransformInterceptor(reflector);
    const next: CallHandler = { handle: () => of({ id: '123' }) };

    const result = await firstValueFrom(interceptor.intercept(ctx, next));
    expect(result).toEqual({
      success: true,
      message: 'Custom success',
      data: { id: '123' },
    });
  });

  it('preserves meta on paginated payloads', async () => {
    const interceptor = new TransformInterceptor(reflector);
    const next: CallHandler = {
      handle: () =>
        of({
          data: [{ id: '1' }],
          meta: { total: 1, page: 1, limit: 20, totalPages: 1 },
        }),
    };

    const result = await firstValueFrom(interceptor.intercept(ctx, next));
    expect(result).toEqual({
      success: true,
      message: 'Custom success',
      data: [{ id: '1' }],
      meta: { total: 1, page: 1, limit: 20, totalPages: 1 },
    });
  });
});
