import { ForbiddenException, Injectable } from '@nestjs/common';
import { Role, UserStatus } from '../../../generated/prisma/client.js';
import type { AuthenticatedUser } from '../../common/decorators/index.js';
import { PrismaService } from '../../database/prisma.service.js';

export type DashboardScope = 'admin' | 'user';

export interface IDashboardStat {
  id: string;
  label: string;
  value: number | string;
  change?: number;
  trend?: 'up' | 'down' | 'neutral';
  icon?: string;
}

@Injectable()
export class DashboardService {
  constructor(private readonly prisma: PrismaService) {}

  async getStats(
    user: AuthenticatedUser,
    requestedScope?: DashboardScope,
  ): Promise<IDashboardStat[]> {
    const isAdmin =
      user.role === Role.SUPER_ADMIN || user.role === Role.ADMIN;
    const scope: DashboardScope = requestedScope ?? (isAdmin ? 'admin' : 'user');

    if (scope === 'admin') {
      if (!isAdmin) {
        throw new ForbiddenException(
          'Admin scope requires ADMIN or SUPER_ADMIN role',
        );
      }
      return this.getAdminStats();
    }

    return this.getUserStats(user.id);
  }

  private async getAdminStats(): Promise<IDashboardStat[]> {
    const [totalUsers, activeUsers, inactiveUsers, blockedUsers] =
      await Promise.all([
        this.prisma.user.count(),
        this.prisma.user.count({ where: { status: UserStatus.ACTIVE } }),
        this.prisma.user.count({ where: { status: UserStatus.INACTIVE } }),
        this.prisma.user.count({ where: { status: UserStatus.BLOCKED } }),
      ]);

    return [
      {
        id: 'total-users',
        label: 'Total Users',
        value: totalUsers,
        trend: 'neutral',
        icon: 'users',
      },
      {
        id: 'active-users',
        label: 'Active Users',
        value: activeUsers,
        trend: activeUsers > 0 ? 'up' : 'neutral',
        icon: 'user-check',
      },
      {
        id: 'inactive-users',
        label: 'Inactive Users',
        value: inactiveUsers,
        trend: 'neutral',
        icon: 'user-minus',
      },
      {
        id: 'blocked-users',
        label: 'Blocked Users',
        value: blockedUsers,
        trend: blockedUsers > 0 ? 'down' : 'neutral',
        icon: 'shield-alert',
      },
    ];
  }

  private async getUserStats(userId: string): Promise<IDashboardStat[]> {
    const profile = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        role: true,
        status: true,
        createdAt: true,
        lastLoginAt: true,
      },
    });

    return [
      {
        id: 'account-status',
        label: 'Account Status',
        value: profile?.status ?? UserStatus.ACTIVE,
        trend: 'neutral',
        icon: 'activity',
      },
      {
        id: 'account-role',
        label: 'Role',
        value: profile?.role ?? Role.USER,
        trend: 'neutral',
        icon: 'shield',
      },
      {
        id: 'member-since',
        label: 'Member Since',
        value: profile?.createdAt.toISOString().slice(0, 10) ?? 'N/A',
        trend: 'neutral',
        icon: 'calendar',
      },
      {
        id: 'last-login',
        label: 'Last Sign In',
        value: profile?.lastLoginAt
          ? profile.lastLoginAt.toISOString().slice(0, 10)
          : 'Just now',
        trend: 'neutral',
        icon: 'clock',
      },
    ];
  }
}
