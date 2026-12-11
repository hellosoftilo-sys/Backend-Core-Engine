import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../../database/prisma.service.js';
import { AuditLogService } from './audit-log.service.js';

describe('AuditLogService', () => {
  const createMockPrisma = () =>
    ({
      auditLog: {
        create: vi.fn().mockResolvedValue({ id: 'log-1' }),
        findMany: vi.fn().mockResolvedValue([]),
        count: vi.fn().mockResolvedValue(0),
        findUnique: vi.fn(),
      },
    }) as unknown as PrismaService;

  it('redacts sensitive fields recursively when recording audit logs', async () => {
    const prisma = createMockPrisma();
    const service = new AuditLogService(prisma);

    await service.record({
      actorId: 'user-1',
      actorEmail: 'admin@fde-core.local',
      action: 'POST',
      entity: 'auth',
      method: 'POST',
      path: '/api/v1/auth/login',
      newData: {
        email: 'admin@fde-core.local',
        password: 'SuperSecretPassword!',
        nested: {
          accessToken: 'jwt-token',
          safeField: 'visible',
        },
      },
      statusCode: 200,
    });

    expect(prisma.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        actorId: 'user-1',
        entity: 'auth',
        newData: {
          email: 'admin@fde-core.local',
          password: '[REDACTED]',
          nested: {
            accessToken: '[REDACTED]',
            safeField: 'visible',
          },
        },
      }),
    });
  });

  it('does not throw when database write fails', async () => {
    const prisma = createMockPrisma();
    (prisma.auditLog.create as ReturnType<typeof vi.fn>).mockRejectedValue(
      new Error('DB connection lost'),
    );
    const service = new AuditLogService(prisma);

    await expect(
      service.record({
        action: 'DELETE',
        entity: 'users',
        entityId: 'u-1',
        method: 'DELETE',
        path: '/api/v1/users/u-1',
        statusCode: 200,
      }),
    ).resolves.toBeUndefined();
  });

  it('returns distinct sorted entity names from getEntities()', async () => {
    const prisma = createMockPrisma();
    (prisma.auditLog.findMany as ReturnType<typeof vi.fn>).mockResolvedValue([
      { entity: 'users' },
      { entity: 'auth' },
      { entity: 'media' },
    ]);
    const service = new AuditLogService(prisma);

    const entities = await service.getEntities();

    expect(prisma.auditLog.findMany).toHaveBeenCalledWith({
      distinct: ['entity'],
      select: { entity: true },
      orderBy: { entity: 'asc' },
    });
    expect(entities).toEqual(['auth', 'media', 'users']);
  });

  it('supports startDate and endDate aliases in findAll()', async () => {
    const prisma = createMockPrisma();
    const service = new AuditLogService(prisma);

    await service.findAll({
      startDate: '2026-01-01T00:00:00.000Z',
      endDate: '2026-01-31T23:59:59.999Z',
    });

    expect(prisma.auditLog.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          createdAt: {
            gte: new Date('2026-01-01T00:00:00.000Z'),
            lte: new Date('2026-01-31T23:59:59.999Z'),
          },
        }),
      }),
    );
  });
});
