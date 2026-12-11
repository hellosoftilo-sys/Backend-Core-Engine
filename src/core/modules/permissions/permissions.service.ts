import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PermissionEffect, Role } from '../../../generated/prisma/client.js';
import { PrismaService } from '../../database/prisma.service.js';
import type {
  CreateCustomRoleDto,
  QueryPermissionsDto,
  SetRolePermissionsDto,
  SetUserOverridesDto,
  UpdateCustomRoleDto,
} from './dto/permissions.dto.js';
import { slugifyRoleName } from './permissions.utils.js';

export interface EffectivePermissionsResult {
  userId: string;
  role: Role;
  isSuperAdmin: boolean;
  customRole: {
    id: string;
    name: string;
    slug: string;
  } | null;
  rolePermissions: string[];
  overrides: Array<{
    permissionId: string;
    key: string;
    module: string;
    label: string;
    effect: PermissionEffect;
  }>;
  effectivePermissions: string[];
}

@Injectable()
export class PermissionsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Resolves whether a user has all `requiredKeys`.
   * Evaluation precedence:
   * 1. `SUPER_ADMIN` always passes.
   * 2. Explicit `UserPermission` with `DENY` blocks access (even if role grants it).
   * 3. Explicit `UserPermission` with `ALLOW` or membership in `CustomRole` grants access.
   */
  async hasAllPermissions(
    userId: string,
    requiredKeys: string[],
  ): Promise<boolean> {
    if (requiredKeys.length === 0) {
      return true;
    }

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        role: true,
        customRole: {
          select: {
            permissions: {
              where: {
                permission: { key: { in: requiredKeys } },
              },
              select: {
                permission: { select: { key: true } },
              },
            },
          },
        },
        userPermissions: {
          where: {
            permission: { key: { in: requiredKeys } },
          },
          select: {
            effect: true,
            permission: { select: { key: true } },
          },
        },
      },
    });

    if (!user) {
      return false;
    }

    if (user.role === Role.SUPER_ADMIN) {
      return true;
    }

    const roleKeys = new Set(
      user.customRole?.permissions.map((rp) => rp.permission.key) ?? [],
    );
    const allowKeys = new Set<string>();
    const denyKeys = new Set<string>();

    for (const override of user.userPermissions) {
      if (override.effect === PermissionEffect.DENY) {
        denyKeys.add(override.permission.key);
      } else {
        allowKeys.add(override.permission.key);
      }
    }

    return requiredKeys.every(
      (key) => !denyKeys.has(key) && (allowKeys.has(key) || roleKeys.has(key)),
    );
  }

  /**
   * Returns a user's assigned custom role, explicit overrides, and final effective permissions.
   */
  async getEffectivePermissions(
    userId: string,
  ): Promise<EffectivePermissionsResult> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        role: true,
        customRole: {
          select: {
            id: true,
            name: true,
            slug: true,
            permissions: {
              select: {
                permission: {
                  select: { key: true },
                },
              },
            },
          },
        },
        userPermissions: {
          select: {
            effect: true,
            permission: {
              select: {
                id: true,
                key: true,
                module: true,
                label: true,
              },
            },
          },
        },
      },
    });

    if (!user) {
      throw new NotFoundException(`User "${userId}" not found`);
    }

    const rolePermissionSet = new Set(
      user.customRole?.permissions.map((rp) => rp.permission.key) ?? [],
    );
    const effectiveSet = new Set(rolePermissionSet);

    const overrides = user.userPermissions.map((up) => {
      if (up.effect === PermissionEffect.ALLOW) {
        effectiveSet.add(up.permission.key);
      } else {
        effectiveSet.delete(up.permission.key);
      }

      return {
        permissionId: up.permission.id,
        key: up.permission.key,
        module: up.permission.module,
        label: up.permission.label,
        effect: up.effect,
      };
    });

    return {
      userId: user.id,
      role: user.role,
      isSuperAdmin: user.role === Role.SUPER_ADMIN,
      customRole: user.customRole
        ? {
            id: user.customRole.id,
            name: user.customRole.name,
            slug: user.customRole.slug,
          }
        : null,
      rolePermissions: [...rolePermissionSet].sort((a, b) => a.localeCompare(b)),
      overrides: overrides.sort((a, b) => a.key.localeCompare(b.key)),
      effectivePermissions: [...effectiveSet].sort((a, b) =>
        a.localeCompare(b),
      ),
    };
  }

  async listPermissions(query: QueryPermissionsDto) {
    const moduleFilter = query.module?.trim();
    const search = query.search?.trim();

    const items = await this.prisma.permission.findMany({
      where: {
        ...(moduleFilter
          ? { module: { equals: moduleFilter, mode: 'insensitive' } }
          : {}),
        ...(search
          ? {
              OR: [
                { key: { contains: search, mode: 'insensitive' } },
                { label: { contains: search, mode: 'insensitive' } },
                { module: { contains: search, mode: 'insensitive' } },
                { description: { contains: search, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      orderBy: [{ module: 'asc' }, { key: 'asc' }],
    });

    const modules = [...new Set(items.map((item) => item.module))].sort(
      (a, b) => a.localeCompare(b),
    );

    return {
      items,
      modules,
      total: items.length,
    };
  }

  async listRoles() {
    const roles = await this.prisma.customRole.findMany({
      orderBy: [{ isSystem: 'desc' }, { name: 'asc' }],
      include: {
        permissions: {
          select: {
            permission: {
              select: {
                id: true,
                key: true,
                module: true,
                label: true,
              },
            },
          },
        },
        _count: {
          select: { users: true },
        },
      },
    });

    return roles.map((role) => ({
      id: role.id,
      name: role.name,
      slug: role.slug,
      description: role.description,
      isSystem: role.isSystem,
      userCount: role._count.users,
      permissions: role.permissions.map((rp) => rp.permission),
      createdAt: role.createdAt,
      updatedAt: role.updatedAt,
    }));
  }

  async getRole(id: string) {
    const role = await this.prisma.customRole.findUnique({
      where: { id },
      include: {
        permissions: {
          select: {
            permission: {
              select: {
                id: true,
                key: true,
                module: true,
                label: true,
                description: true,
              },
            },
          },
        },
        _count: {
          select: { users: true },
        },
      },
    });

    if (!role) {
      throw new NotFoundException(`Custom role "${id}" not found`);
    }

    return {
      id: role.id,
      name: role.name,
      slug: role.slug,
      description: role.description,
      isSystem: role.isSystem,
      userCount: role._count.users,
      permissions: role.permissions.map((rp) => rp.permission),
      createdAt: role.createdAt,
      updatedAt: role.updatedAt,
    };
  }

  async createRole(dto: CreateCustomRoleDto) {
    const name = dto.name.trim();
    const slug = (dto.slug ?? slugifyRoleName(name)).trim();

    if (!slug) {
      throw new BadRequestException('Unable to derive a valid role slug');
    }

    const conflict = await this.prisma.customRole.findFirst({
      where: { OR: [{ name }, { slug }] },
      select: { id: true, name: true, slug: true },
    });

    if (conflict) {
      throw new ConflictException(
        conflict.name === name
          ? `Role with name "${name}" already exists`
          : `Role with slug "${slug}" already exists`,
      );
    }

    const permissionRecords = dto.permissionKeys?.length
      ? await this.resolvePermissionsByKeys(dto.permissionKeys)
      : [];

    const created = await this.prisma.customRole.create({
      data: {
        name,
        slug,
        description: dto.description ?? null,
        permissions: permissionRecords.length
          ? {
              createMany: {
                data: permissionRecords.map((p) => ({ permissionId: p.id })),
              },
            }
          : undefined,
      },
      select: { id: true },
    });

    return this.getRole(created.id);
  }

  async updateRole(id: string, dto: UpdateCustomRoleDto) {
    const existing = await this.prisma.customRole.findUnique({
      where: { id },
    });

    if (!existing) {
      throw new NotFoundException(`Custom role "${id}" not found`);
    }

    const nextName = dto.name?.trim();
    const nextSlug = dto.slug?.trim();

    if (existing.isSystem && nextSlug && nextSlug !== existing.slug) {
      throw new ForbiddenException('System role slug cannot be modified');
    }

    if (nextName || nextSlug) {
      const conflict = await this.prisma.customRole.findFirst({
        where: {
          id: { not: id },
          OR: [
            ...(nextName ? [{ name: nextName }] : []),
            ...(nextSlug ? [{ slug: nextSlug }] : []),
          ],
        },
        select: { name: true, slug: true },
      });

      if (conflict) {
        throw new ConflictException(
          conflict.name === nextName
            ? `Role with name "${nextName}" already exists`
            : `Role with slug "${nextSlug}" already exists`,
        );
      }
    }

    await this.prisma.customRole.update({
      where: { id },
      data: {
        ...(nextName !== undefined ? { name: nextName } : {}),
        ...(nextSlug !== undefined ? { slug: nextSlug } : {}),
        ...(dto.description !== undefined
          ? { description: dto.description }
          : {}),
      },
    });

    return this.getRole(id);
  }

  async setRolePermissions(id: string, dto: SetRolePermissionsDto) {
    const existing = await this.prisma.customRole.findUnique({
      where: { id },
      select: { id: true },
    });

    if (!existing) {
      throw new NotFoundException(`Custom role "${id}" not found`);
    }

    const permissionRecords = await this.resolvePermissionsByKeys(
      dto.permissionKeys,
    );

    await this.prisma.$transaction(async (tx) => {
      await tx.rolePermission.deleteMany({ where: { roleId: id } });
      if (permissionRecords.length > 0) {
        await tx.rolePermission.createMany({
          data: permissionRecords.map((p) => ({
            roleId: id,
            permissionId: p.id,
          })),
        });
      }
    });

    return this.getRole(id);
  }

  async deleteRole(id: string): Promise<void> {
    const existing = await this.prisma.customRole.findUnique({
      where: { id },
      select: { id: true, isSystem: true },
    });

    if (!existing) {
      throw new NotFoundException(`Custom role "${id}" not found`);
    }

    if (existing.isSystem) {
      throw new ForbiddenException('System roles cannot be deleted');
    }

    await this.prisma.customRole.delete({ where: { id } });
  }

  async assignUserRole(userId: string, customRoleId: string | null) {
    await this.ensureUserExists(userId);

    if (customRoleId !== null) {
      const role = await this.prisma.customRole.findUnique({
        where: { id: customRoleId },
        select: { id: true },
      });
      if (!role) {
        throw new NotFoundException(`Custom role "${customRoleId}" not found`);
      }
    }

    await this.prisma.user.update({
      where: { id: userId },
      data: { customRoleId },
    });

    return this.getEffectivePermissions(userId);
  }

  async setUserOverrides(userId: string, dto: SetUserOverridesDto) {
    await this.ensureUserExists(userId);

    if (dto.overrides.length === 0) {
      return this.getEffectivePermissions(userId);
    }

    const keys = dto.overrides.map((item) => item.permissionKey);
    const permissionRecords = await this.resolvePermissionsByKeys(keys);
    const idByKey = new Map(permissionRecords.map((p) => [p.key, p.id]));

    // Deduplicate by permissionId (last entry wins if caller repeats a key)
    const deduped = new Map<string, PermissionEffect>();
    for (const item of dto.overrides) {
      const permissionId = idByKey.get(item.permissionKey.trim());
      if (permissionId) {
        deduped.set(permissionId, item.effect);
      }
    }

    await this.prisma.$transaction(
      [...deduped.entries()].map(([permissionId, effect]) =>
        this.prisma.userPermission.upsert({
          where: {
            userId_permissionId: { userId, permissionId },
          },
          create: { userId, permissionId, effect },
          update: { effect },
        }),
      ),
    );

    return this.getEffectivePermissions(userId);
  }

  async removeUserOverride(userId: string, permissionId: string) {
    await this.ensureUserExists(userId);

    const existing = await this.prisma.userPermission.findUnique({
      where: {
        userId_permissionId: { userId, permissionId },
      },
      select: { userId: true },
    });

    if (!existing) {
      throw new NotFoundException(
        `Permission override "${permissionId}" not found for user "${userId}"`,
      );
    }

    await this.prisma.userPermission.delete({
      where: {
        userId_permissionId: { userId, permissionId },
      },
    });

    return this.getEffectivePermissions(userId);
  }

  private async ensureUserExists(userId: string): Promise<void> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true },
    });
    if (!user) {
      throw new NotFoundException(`User "${userId}" not found`);
    }
  }

  private async resolvePermissionsByKeys(rawKeys: string[]) {
    const uniqueKeys = [...new Set(rawKeys.map((k) => k.trim()).filter(Boolean))];
    if (uniqueKeys.length === 0) {
      return [];
    }

    const records = await this.prisma.permission.findMany({
      where: { key: { in: uniqueKeys } },
      select: { id: true, key: true },
    });

    if (records.length !== uniqueKeys.length) {
      const found = new Set(records.map((r) => r.key));
      const missing = uniqueKeys.filter((k) => !found.has(k));
      throw new BadRequestException(
        `Unknown permission key(s): ${missing.join(', ')}`,
      );
    }

    return records;
  }
}
