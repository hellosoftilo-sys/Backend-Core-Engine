import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import { randomBytes } from 'node:crypto';
import { Prisma, Role, UserStatus } from '../../../generated/prisma/client.js';
import type { AuthenticatedUser } from '../../common/decorators/index.js';
import { PrismaService } from '../../database/prisma.service.js';
import { EmailService } from '../../utils/email.utils.js';
import type { SafeUser } from '../auth/auth.service.js';
import type {
  InviteUserDto,
  QueryUsersDto,
  UpdateMeDto,
  UpdateUserDto,
  UpdateUserRoleDto,
  UpdateUserStatusDto,
} from './dto/users.dto.js';

const BCRYPT_ROUNDS = 12;

const SAFE_USER_SELECT = {
  id: true,
  email: true,
  name: true,
  phone: true,
  avatar: true,
  role: true,
  status: true,
  mustChangePassword: true,
  lastLoginAt: true,
  createdAt: true,
} as const;

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly emailService: EmailService,
  ) {}

  async findAll(query: QueryUsersDto): Promise<{
    data: SafeUser[];
    meta: { page: number; limit: number; total: number; totalPages: number };
  }> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;
    const search = (query.searchTerm ?? query.search)?.trim();

    const where: Prisma.UserWhereInput = {
      ...(query.role ? { role: query.role } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: 'insensitive' } },
              { email: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [users, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        select: SAFE_USER_SELECT,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      this.prisma.user.count({ where }),
    ]);

    return {
      data: users,
      meta: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  }

  async findOne(id: string): Promise<SafeUser> {
    const user = await this.prisma.user.findUnique({
      where: { id },
      select: SAFE_USER_SELECT,
    });
    if (!user) {
      throw new NotFoundException('User not found');
    }
    return user;
  }

  async updateMe(userId: string, dto: UpdateMeDto): Promise<SafeUser> {
    return this.prisma.user.update({
      where: { id: userId },
      data: {
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
        ...(dto.phone !== undefined ? { phone: dto.phone } : {}),
        ...(dto.avatar !== undefined ? { avatar: dto.avatar } : {}),
      },
      select: SAFE_USER_SELECT,
    });
  }

  async invite(dto: InviteUserDto, actor: AuthenticatedUser): Promise<SafeUser> {
    const targetRole = dto.role ?? Role.USER;
    if (targetRole === Role.SUPER_ADMIN && actor.role !== Role.SUPER_ADMIN) {
      throw new ForbiddenException('Only SUPER_ADMIN can create SUPER_ADMIN accounts');
    }

    const email = dto.email.toLowerCase().trim();
    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing) {
      throw new ConflictException('A user with this email already exists');
    }

    const temporaryPassword = this.generateTempPassword();
    const passwordHash = await bcrypt.hash(temporaryPassword, BCRYPT_ROUNDS);

    const user = await this.prisma.user.create({
      data: {
        email,
        name: dto.name.trim(),
        passwordHash,
        role: targetRole,
        status: UserStatus.ACTIVE,
        mustChangePassword: true,
      },
      select: SAFE_USER_SELECT,
    });

    await this.emailService.sendInviteEmail({
      to: user.email,
      name: user.name,
      temporaryPassword,
    });

    return user;
  }

  async updateRole(
    id: string,
    dto: UpdateUserRoleDto,
    actor: AuthenticatedUser,
  ): Promise<SafeUser> {
    return this.update(id, { role: dto.role }, actor);
  }

  async updateStatus(
    id: string,
    dto: UpdateUserStatusDto,
    actor: AuthenticatedUser,
  ): Promise<SafeUser> {
    return this.update(id, { status: dto.status }, actor);
  }

  async update(
    id: string,
    dto: UpdateUserDto,
    actor: AuthenticatedUser,
  ): Promise<SafeUser> {
    const existing = await this.prisma.user.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException('User not found');
    }

    if (
      (existing.role === Role.SUPER_ADMIN || dto.role === Role.SUPER_ADMIN) &&
      actor.role !== Role.SUPER_ADMIN
    ) {
      throw new ForbiddenException('Only SUPER_ADMIN can modify SUPER_ADMIN accounts');
    }

    if (
      id === actor.id &&
      (dto.status === UserStatus.BLOCKED || dto.status === UserStatus.INACTIVE)
    ) {
      throw new BadRequestException(
        'You cannot deactivate or block your own account',
      );
    }

    return this.prisma.user.update({
      where: { id },
      data: {
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
        ...(dto.phone !== undefined ? { phone: dto.phone } : {}),
        ...(dto.avatar !== undefined ? { avatar: dto.avatar } : {}),
        ...(dto.role !== undefined ? { role: dto.role } : {}),
        ...(dto.status !== undefined
          ? {
              status: dto.status,
              ...(dto.status !== UserStatus.ACTIVE
                ? { refreshTokenHash: null }
                : {}),
            }
          : {}),
      },
      select: SAFE_USER_SELECT,
    });
  }

  async remove(id: string, actor: AuthenticatedUser): Promise<void> {
    if (id === actor.id) {
      throw new BadRequestException('You cannot delete your own account');
    }

    const existing = await this.prisma.user.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException('User not found');
    }

    if (existing.role === Role.SUPER_ADMIN && actor.role !== Role.SUPER_ADMIN) {
      throw new ForbiddenException('Only SUPER_ADMIN can delete SUPER_ADMIN accounts');
    }

    await this.prisma.user.delete({ where: { id } });
  }

  private generateTempPassword(): string {
    return randomBytes(9).toString('base64url');
  }
}
