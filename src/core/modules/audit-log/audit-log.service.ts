import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client.js';
import { PrismaService } from '../../database/prisma.service.js';
import type { QueryAuditLogsDto } from './dto/audit-log.dto.js';

export interface CreateAuditLogInput {
  actorId?: string | null;
  actorEmail?: string | null;
  action: string;
  entity: string;
  entityId?: string | null;
  method: string;
  path: string;
  oldData?: unknown;
  newData?: unknown;
  ipAddress?: string | null;
  userAgent?: string | null;
  statusCode: number;
}

const SENSITIVE_KEYS = new Set([
  'password',
  'currentpassword',
  'newpassword',
  'confirmpassword',
  'passwordhash',
  'token',
  'accesstoken',
  'refreshtoken',
  'refreshtokenhash',
  'resettoken',
  'resettokenhash',
  'secret',
  'apikey',
  'authorization',
  'cookie',
]);

const MAX_DEPTH = 6;
const MAX_STRING_LENGTH = 2000;

@Injectable()
export class AuditLogService {
  private readonly logger = new Logger(AuditLogService.name);

  constructor(private readonly prisma: PrismaService) {}

  async record(input: CreateAuditLogInput): Promise<void> {
    try {
      const sanitizedOld =
        input.oldData !== undefined
          ? this.sanitizePayload(input.oldData)
          : undefined;
      const sanitizedNew =
        input.newData !== undefined
          ? this.sanitizePayload(input.newData)
          : undefined;

      await this.prisma.auditLog.create({
        data: {
          actorId: input.actorId ?? null,
          actorEmail: input.actorEmail ?? null,
          action: input.action,
          entity: input.entity,
          entityId: input.entityId ?? null,
          method: input.method,
          path: input.path,
          ...(sanitizedOld !== undefined ? { oldData: sanitizedOld } : {}),
          ...(sanitizedNew !== undefined ? { newData: sanitizedNew } : {}),
          ipAddress: input.ipAddress ?? null,
          userAgent: input.userAgent ?? null,
          statusCode: input.statusCode,
        },
      });
    } catch (error) {
      this.logger.error(
        `Failed to write audit log for ${input.method} ${input.path}`,
        error instanceof Error ? error.stack : String(error),
      );
    }
  }

  async findAll(query: QueryAuditLogsDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;
    const search = query.searchTerm?.trim();
    const fromDate = query.from ?? query.startDate;
    const toDate = query.to ?? query.endDate;

    const where: Prisma.AuditLogWhereInput = {
      ...(query.actorId ? { actorId: query.actorId } : {}),
      ...(query.entity ? { entity: query.entity } : {}),
      ...(query.action ? { action: query.action } : {}),
      ...(fromDate || toDate
        ? {
            createdAt: {
              ...(fromDate ? { gte: new Date(fromDate) } : {}),
              ...(toDate ? { lte: new Date(toDate) } : {}),
            },
          }
        : {}),
      ...(search
        ? {
            OR: [
              { actorEmail: { contains: search, mode: 'insensitive' } },
              { entity: { contains: search, mode: 'insensitive' } },
              { action: { contains: search, mode: 'insensitive' } },
              { path: { contains: search, mode: 'insensitive' } },
              { entityId: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [logs, total] = await Promise.all([
      this.prisma.auditLog.findMany({
        where,
        include: {
          actor: {
            select: {
              id: true,
              name: true,
              email: true,
              role: true,
            },
          },
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      this.prisma.auditLog.count({ where }),
    ]);

    return {
      data: logs,
      meta: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  }

  async getEntities(): Promise<string[]> {
    const rows = await this.prisma.auditLog.findMany({
      distinct: ['entity'],
      select: { entity: true },
      orderBy: { entity: 'asc' },
    });

    return rows.map((row) => row.entity).sort((a, b) => a.localeCompare(b));
  }

  async findOne(id: string) {
    const log = await this.prisma.auditLog.findUnique({
      where: { id },
      include: {
        actor: {
          select: {
            id: true,
            name: true,
            email: true,
            role: true,
          },
        },
      },
    });

    if (!log) {
      throw new NotFoundException('Audit log entry not found');
    }

    return log;
  }

  sanitizePayload(
    value: unknown,
    depth = 0,
  ): Prisma.InputJsonValue | undefined {
    if (value === undefined || typeof value === 'function' || typeof value === 'symbol') {
      return undefined;
    }
    if (value === null) {
      return Prisma.JsonNull as unknown as Prisma.InputJsonValue;
    }
    if (typeof value === 'boolean' || typeof value === 'number') {
      return Number.isFinite(value) ? value : String(value);
    }
    if (typeof value === 'string') {
      return value.length > MAX_STRING_LENGTH
        ? `${value.slice(0, MAX_STRING_LENGTH)}...[TRUNCATED]`
        : value;
    }
    if (value instanceof Date) {
      return value.toISOString();
    }
    if (depth >= MAX_DEPTH) {
      return '[MAX_DEPTH]';
    }
    if (Array.isArray(value)) {
      return value
        .slice(0, 50)
        .map((item) => this.sanitizePayload(item, depth + 1))
        .filter((item): item is Prisma.InputJsonValue => item !== undefined);
    }
    if (typeof value === 'object') {
      const sanitized: Record<string, Prisma.InputJsonValue> = {};
      for (const [key, entryValue] of Object.entries(value)) {
        if (SENSITIVE_KEYS.has(key.toLowerCase())) {
          sanitized[key] = '[REDACTED]';
          continue;
        }
        const cleaned = this.sanitizePayload(entryValue, depth + 1);
        if (cleaned !== undefined) {
          sanitized[key] = cleaned;
        }
      }
      return sanitized;
    }
    return String(value);
  }
}
