import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import { RESPONSE_MESSAGE_KEY } from '../decorators/response-message.decorator.js';

export interface ApiResponse<T = unknown> {
  success: true;
  message: string;
  data: T;
  meta?: Record<string, unknown>;
}

interface PaginatedOrWrappedPayload {
  data?: unknown;
  meta?: Record<string, unknown>;
  message?: string;
}

@Injectable()
export class TransformInterceptor<T>
  implements NestInterceptor<T, ApiResponse<T> | T>
{
  constructor(private readonly reflector: Reflector) {}

  intercept(
    context: ExecutionContext,
    next: CallHandler<T>,
  ): Observable<ApiResponse<T> | T> {
    const defaultMessage =
      this.reflector.getAllAndOverride<string>(RESPONSE_MESSAGE_KEY, [
        context.getHandler(),
        context.getClass(),
      ]) ?? 'Request successful';

    return next.handle().pipe(
      map((payload) => {
        if (payload instanceof Buffer || payload instanceof Response) {
          return payload;
        }

        if (
          payload !== null &&
          typeof payload === 'object' &&
          'success' in payload &&
          typeof (payload as Record<string, unknown>).success === 'boolean'
        ) {
          return payload;
        }

        if (
          payload !== null &&
          typeof payload === 'object' &&
          'data' in payload &&
          'meta' in payload
        ) {
          const wrapped = payload as PaginatedOrWrappedPayload;
          return {
            success: true,
            message: wrapped.message ?? defaultMessage,
            data: (wrapped.data ?? null) as T,
            ...(wrapped.meta ? { meta: wrapped.meta } : {}),
          };
        }

        return {
          success: true,
          message: defaultMessage,
          data: (payload ?? null) as T,
        };
      }),
    );
  }
}
