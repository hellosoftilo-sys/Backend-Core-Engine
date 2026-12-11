import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Request, Response } from 'express';

export interface ApiErrorResponse {
  success: false;
  message: string;
  error?: unknown;
}

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let message = 'Internal server error';
    let errorDetail: unknown;

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const exceptionResponse = exception.getResponse();

      if (typeof exceptionResponse === 'string') {
        message = exceptionResponse;
      } else if (
        typeof exceptionResponse === 'object' &&
        exceptionResponse !== null
      ) {
        const body = exceptionResponse as Record<string, unknown>;
        if (Array.isArray(body.message)) {
          message = body.message[0] ? String(body.message[0]) : 'Validation failed';
          errorDetail = body.message;
        } else if (typeof body.message === 'string') {
          message = body.message;
          if (body.error && body.error !== body.message) {
            errorDetail = body.error;
          }
        } else if (typeof body.error === 'string') {
          message = body.error;
        }
      }
    } else if (exception instanceof Error) {
      this.logger.error(
        `Unhandled error on ${request.method} ${request.url}: ${exception.message}`,
        exception.stack,
      );
    } else {
      this.logger.error(
        `Unknown error on ${request.method} ${request.url}`,
        String(exception),
      );
    }

    const payload: ApiErrorResponse = {
      success: false,
      message,
      ...(errorDetail !== undefined ? { error: errorDetail } : {}),
    };

    response.status(status).json(payload);
  }
}
