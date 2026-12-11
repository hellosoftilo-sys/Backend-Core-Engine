import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { DiscoveryService, MetadataScanner, Reflector } from '@nestjs/core';
import { PERMISSIONS_KEY } from '../../common/decorators/index.js';
import { PrismaService } from '../../database/prisma.service.js';
import { parsePermissionKey } from './permissions.utils.js';

@Injectable()
export class PermissionDiscoveryService implements OnModuleInit {
  private readonly logger = new Logger(PermissionDiscoveryService.name);

  constructor(
    private readonly discoveryService: DiscoveryService,
    private readonly metadataScanner: MetadataScanner,
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.syncPermissions();
  }

  /**
   * Scans all registered NestJS controllers and their prototype methods for
   * `@RequirePermissions(...)` metadata and returns deduplicated permission keys.
   */
  collectDiscoveredKeys(): string[] {
    const keys = new Set<string>();
    const controllers = this.discoveryService.getControllers();

    for (const wrapper of controllers) {
      const instance = wrapper.instance as Record<string, unknown> | undefined;
      const metatype = wrapper.metatype;
      if (!instance || !metatype) {
        continue;
      }

      const classPermissions = this.reflector.get<string[] | undefined>(
        PERMISSIONS_KEY,
        metatype,
      );
      if (Array.isArray(classPermissions)) {
        for (const key of classPermissions) {
          const trimmed = key.trim();
          if (trimmed) keys.add(trimmed);
        }
      }

      const prototype = Object.getPrototypeOf(instance) as Record<
        string,
        unknown
      > | null;
      if (!prototype) {
        continue;
      }

      const methodNames = this.metadataScanner.getAllMethodNames(prototype);
      for (const methodName of methodNames) {
        const methodRef = prototype[methodName];
        if (typeof methodRef !== 'function') {
          continue;
        }

        const methodPermissions = this.reflector.get<string[] | undefined>(
          PERMISSIONS_KEY,
          methodRef,
        );
        if (Array.isArray(methodPermissions)) {
          for (const key of methodPermissions) {
            const trimmed = key.trim();
            if (trimmed) keys.add(trimmed);
          }
        }
      }
    }

    return [...keys].sort((a, b) => a.localeCompare(b));
  }

  /**
   * Discovers all permission keys from controllers and upserts them into PostgreSQL.
   * Existing permissions retain any customized label/description.
   */
  async syncPermissions(): Promise<{ discovered: number; keys: string[] }> {
    const keys = this.collectDiscoveredKeys();

    if (keys.length === 0) {
      this.logger.log('No @RequirePermissions metadata discovered on controllers');
      return { discovered: 0, keys: [] };
    }

    const upserts = keys.map((key) => {
      const parsed = parsePermissionKey(key);
      return this.prisma.permission.upsert({
        where: { key: parsed.key },
        create: {
          key: parsed.key,
          module: parsed.module,
          label: parsed.label,
        },
        update: {},
      });
    });

    await this.prisma.$transaction(upserts);
    this.logger.log(`Synced ${keys.length} permission(s) into registry`);

    return { discovered: keys.length, keys };
  }
}
