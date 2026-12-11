import {
  CallHandler,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import { Observable } from 'rxjs';
import { tap } from 'rxjs/operators';
import type { AuthenticatedUser } from '../../common/decorators/index.js';
import {
  AUDIT_ACTION_KEY,
  type AuditActionMetadata,
  SKIP_AUDIT_KEY,
} from './audit-log.decorator.js';
import { AuditLogService } from './audit-log.service.js';

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

@Injectable()
export class AuditLogInterceptor implements NestInterceptor {
  constructor(
    private readonly reflector: Reflector,
    private readonly auditLogService: AuditLogService,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') {
      return next.handle();
    }

    const http = context.switchToHttp();
    const request = http.getRequest<
      Request & { user?: AuthenticatedUser; __auditOldData?: unknown }
    >();
    const response = http.getResponse<Response>();

    const method = request.method.toUpperCase();
    if (!MUTATING_METHODS.has(method)) {
      return next.handle();
    }

    const skipAudit = this.reflector.getAllAndOverride<boolean>(SKIP_AUDIT_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (skipAudit) {
      return next.handle();
    }

    const actionMeta = this.reflector.getAllAndOverride<
      AuditActionMetadata | undefined
    >(AUDIT_ACTION_KEY, [context.getHandler(), context.getClass()]);

    const path = (request.originalUrl ?? request.url ?? '').split('?')[0];
    const entity = actionMeta?.entity ?? this.extractEntity(path);
    const action = actionMeta?.action ?? method;
    const ipAddress = this.extractIp(request);
    const userAgent = request.headers['user-agent'] ?? null;

    return next.handle().pipe(
      tap({
        next: (responseData) => {
          const statusCode = response.statusCode || HttpStatus.OK;
          const entityId = this.extractEntityId(request, responseData);
          const actor = request.user;
          const newData = this.buildNewData(request.body, responseData);

          void this.auditLogService.record({
            actorId: actor?.id ?? null,
            actorEmail: actor?.email ?? this.extractEmailFromBody(request.body),
            action,
            entity,
            entityId,
            method,
            path,
            oldData: request.__auditOldData,
            newData,
            ipAddress,
            userAgent,
            statusCode,
          });
        },
        error: (error: unknown) => {
          const statusCode =
            error instanceof HttpException
              ? error.getStatus()
              : HttpStatus.INTERNAL_SERVER_ERROR;
          const actor = request.user;

          void this.auditLogService.record({
            actorId: actor?.id ?? null,
            actorEmail: actor?.email ?? this.extractEmailFromBody(request.body),
            action,
            entity,
            entityId: this.extractEntityId(request, undefined),
            method,
            path,
            oldData: request.__auditOldData,
            newData: this.buildNewData(request.body, undefined),
            ipAddress,
            userAgent,
            statusCode,
          });
        },
      }),
    );
  }

  private extractEntity(path: string): string {
    const cleaned = path.replace(/^\/api\/v\d+\//, '').replace(/^\/+/, '');
    const firstSegment = cleaned.split('/')[0];
    return firstSegment || 'unknown';
  }

  private extractEntityId(request: Request, responseData: unknown): string | null {
    const params = request.params as Record<string, string | undefined> | undefined;
    if (params?.id) return params.id;
    if (params?.key) return params.key;

    if (responseData && typeof responseData === 'object') {
      const record = responseData as Record<string, unknown>;
      if (typeof record.id === 'string') return record.id;
      if (
        record.data &&
        typeof record.data === 'object' &&
        typeof (record.data as Record<string, unknown>).id === 'string'
      ) {
        return (record.data as Record<string, unknown>).id as string;
      }
      if (
        record.user &&
        typeof record.user === 'object' &&
        typeof (record.user as Record<string, unknown>).id === 'string'
      ) {
        return (record.user as Record<string, unknown>).id as string;
      }
    }

    return null;
  }

  private buildNewData(body: unknown, responseData: unknown): unknown {
    if (body && typeof body === 'object' && Object.keys(body).length > 0) {
      return body;
    }
    if (responseData !== undefined && responseData !== null) {
      return responseData;
    }
    return undefined;
  }

  private extractEmailFromBody(body: unknown): string | null {
    if (
      body &&
      typeof body === 'object' &&
      typeof (body as Record<string, unknown>).email === 'string'
    ) {
      return ((body as Record<string, unknown>).email as string).toLowerCase().trim();
    }
    return null;
  }

  private extractIp(request: Request): string | null {
    const forwarded = request.headers['x-forwarded-for'];
    if (typeof forwarded === 'string' && forwarded.length > 0) {
      return forwarded.split(',')[0].trim();
    }
    return request.ip ?? null;
  }
}
