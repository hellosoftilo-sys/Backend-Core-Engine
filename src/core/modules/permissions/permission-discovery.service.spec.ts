import { Controller, Get } from '@nestjs/common';
import { DiscoveryService, MetadataScanner, Reflector } from '@nestjs/core';
import { describe, expect, it, vi } from 'vitest';
import { RequirePermissions } from '../../common/decorators/index.js';
import type { PrismaService } from '../../database/prisma.service.js';
import { PermissionDiscoveryService } from './permission-discovery.service.js';
import { parsePermissionKey, slugifyRoleName } from './permissions.utils.js';

@Controller('sample-orders')
@RequirePermissions('orders.access')
class SampleOrdersController {
  @Get()
  @RequirePermissions('orders.view', 'orders.list')
  findAll() {
    return [];
  }

  @Get('export')
  @RequirePermissions('orders.export', 'orders.view')
  exportOrders() {
    return [];
  }
}

@Controller('health-check')
class PlainController {
  @Get()
  ping() {
    return 'ok';
  }
}

describe('permissions.utils', () => {
  it('parses module.action keys into module and label', () => {
    expect(parsePermissionKey('users.view')).toEqual({
      key: 'users.view',
      module: 'Users',
      label: 'View Users',
    });

    expect(parsePermissionKey('sales.create')).toEqual({
      key: 'sales.create',
      module: 'Sales',
      label: 'Create Sales',
    });

    expect(parsePermissionKey('audit_logs.bulk-delete')).toEqual({
      key: 'audit_logs.bulk-delete',
      module: 'Audit Logs',
      label: 'Bulk Delete Audit Logs',
    });

    expect(parsePermissionKey('dashboard')).toEqual({
      key: 'dashboard',
      module: 'General',
      label: 'Dashboard',
    });
  });

  it('slugifies role names cleanly', () => {
    expect(slugifyRoleName('Sales Manager')).toBe('sales-manager');
    expect(slugifyRoleName('  QA & Support Lead!  ')).toBe('qa-support-lead');
  });
});

describe('PermissionDiscoveryService', () => {
  it('discovers and deduplicates class and method @RequirePermissions keys and upserts them', async () => {
    const ordersInstance = new SampleOrdersController();
    const plainInstance = new PlainController();

    const discoveryService = {
      getControllers: () => [
        { instance: ordersInstance, metatype: SampleOrdersController },
        { instance: plainInstance, metatype: PlainController },
        { instance: undefined, metatype: undefined },
      ],
    } as unknown as DiscoveryService;

    const upsert = vi.fn((args: unknown) => args);
    const $transaction = vi.fn(async (ops: unknown[]) => ops);
    const prisma = {
      permission: { upsert },
      $transaction,
    } as unknown as PrismaService;

    const service = new PermissionDiscoveryService(
      discoveryService,
      new MetadataScanner(),
      new Reflector(),
      prisma,
    );

    const result = await service.syncPermissions();

    expect(result.discovered).toBe(4);
    expect(result.keys).toEqual([
      'orders.access',
      'orders.export',
      'orders.list',
      'orders.view',
    ]);
    expect(upsert).toHaveBeenCalledTimes(4);
    expect($transaction).toHaveBeenCalledTimes(1);
    expect(upsert).toHaveBeenCalledWith({
      where: { key: 'orders.export' },
      create: {
        key: 'orders.export',
        module: 'Orders',
        label: 'Export Orders',
      },
      update: {},
    });
  });

  it('skips database transaction when no permissions are discovered', async () => {
    const discoveryService = {
      getControllers: () => [
        { instance: new PlainController(), metatype: PlainController },
      ],
    } as unknown as DiscoveryService;

    const $transaction = vi.fn();
    const prisma = {
      permission: { upsert: vi.fn() },
      $transaction,
    } as unknown as PrismaService;

    const service = new PermissionDiscoveryService(
      discoveryService,
      new MetadataScanner(),
      new Reflector(),
      prisma,
    );

    const result = await service.syncPermissions();

    expect(result).toEqual({ discovered: 0, keys: [] });
    expect($transaction).not.toHaveBeenCalled();
  });
});
